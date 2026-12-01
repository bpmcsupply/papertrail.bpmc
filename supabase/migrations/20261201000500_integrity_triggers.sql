
-- =====================================================================
-- Migration 5 of 5: integrity triggers
-- SAFE VERSION: skips triggers that already exist.
-- =====================================================================

-- ---------- updated_at -------------------------------------------------
DO $$
DECLARE
  t text;
  trigger_name text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles',
    'roles',
    'departments',
    'document_types',
    'documents',
    'system_settings',
    'aging_threshold_settings',
    'notification_preferences'
  ]
  LOOP
    trigger_name := t || '_set_updated_at';

    IF NOT EXISTS (
      SELECT 1
      FROM pg_trigger
      WHERE tgrelid = to_regclass(format('public.%I', t))
        AND tgname = trigger_name
        AND NOT tgisinternal
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER %I
         BEFORE UPDATE ON public.%I
         FOR EACH ROW
         EXECUTE FUNCTION public.set_updated_at()',
        trigger_name, t
      );
    END IF;
  END LOOP;
END $$;


-- ---------- append-only tables -----------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_modification()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION
    '% on % is not allowed: this table is append-only',
    TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;


DO $$
DECLARE
  t text;
  trigger_name text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'audit_logs',
    'document_transactions',
    'document_scan_logs',
    'aging_notification_logs'
  ]
  LOOP
    trigger_name := t || '_append_only';

    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = to_regclass(format('public.%I', t))
        AND tgname = trigger_name
        AND NOT tgisinternal
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER %I
         BEFORE UPDATE OR DELETE ON public.%I
         FOR EACH ROW
         EXECUTE FUNCTION public.prevent_modification()',
        trigger_name, t
      );
    END IF;

    trigger_name := t || '_no_truncate';

    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = to_regclass(format('public.%I', t))
        AND tgname = trigger_name
        AND NOT tgisinternal
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER %I
         BEFORE TRUNCATE ON public.%I
         FOR EACH STATEMENT
         EXECUTE FUNCTION public.prevent_modification()',
        trigger_name, t
      );
    END IF;
  END LOOP;
END $$;


-- ---------- aging history ----------------------------------------------

CREATE OR REPLACE FUNCTION public.guard_aging_history()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.left_at IS NULL
     AND NEW.left_at IS NOT NULL
     AND (to_jsonb(NEW) - 'left_at') =
         (to_jsonb(OLD) - 'left_at') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION
    '% on % is not allowed: rows may only be closed, never edited or removed',
    TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;


DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.document_aging_history'::regclass
      AND tgname = 'document_aging_history_guard'
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER document_aging_history_guard
    BEFORE UPDATE OR DELETE ON public.document_aging_history
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_aging_history();
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.document_aging_history'::regclass
      AND tgname = 'document_aging_history_no_truncate'
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER document_aging_history_no_truncate
    BEFORE TRUNCATE ON public.document_aging_history
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.prevent_modification();
  END IF;
END $$;


-- ---------- documents: protect age anchors -----------------------------

CREATE OR REPLACE FUNCTION public.guard_document_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.date_received IS DISTINCT FROM OLD.date_received THEN
    RAISE EXCEPTION 'documents.date_received is immutable'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.tracking_number IS DISTINCT FROM OLD.tracking_number THEN
    RAISE EXCEPTION 'documents.tracking_number is immutable'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;


DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.documents'::regclass
      AND tgname = 'documents_guard'
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER documents_guard
    BEFORE UPDATE ON public.documents
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_document_update();
  END IF;
END $$;


-- ---------- profiles: privilege-escalation guard -----------------------

CREATE OR REPLACE FUNCTION public.guard_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_role text;
  v_new_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.role_id IS DISTINCT FROM OLD.role_id
     OR NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
     OR NEW.username IS DISTINCT FROM OLD.username THEN

    IF public.is_super_admin(auth.uid()) THEN
      RETURN NEW;
    END IF;

    IF NEW.id = auth.uid() THEN
      RAISE EXCEPTION
        'You cannot change your own role, status or identity fields'
        USING ERRCODE = '42501';
    END IF;

    IF NOT public.has_permission(auth.uid(), 'users.manage') THEN
      RAISE EXCEPTION
        'Not permitted to change user role or status'
        USING ERRCODE = '42501';
    END IF;

    SELECT key INTO v_old_role
    FROM public.roles
    WHERE id = OLD.role_id;

    SELECT key INTO v_new_role
    FROM public.roles
    WHERE id = NEW.role_id;

    IF v_old_role = 'super_admin'
       OR v_new_role = 'super_admin' THEN
      RAISE EXCEPTION
        'Only a Super Administrator may grant, remove or modify that role'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;


DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.profiles'::regclass
      AND tgname = 'profiles_guard'
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER profiles_guard
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_profile_update();
  END IF;
END $$;


-- ---------- auth.users -> profiles --------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    is_active
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(
      NULLIF(NEW.raw_user_meta_data ->> 'full_name', ''),
      SPLIT_PART(COALESCE(NEW.email, ''), '@', 1)
    ),
    FALSE
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;


DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'auth.users'::regclass
      AND tgname = 'on_auth_user_created'
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();
  END IF;
END $$;


-- ---------- automatic audit of administrative tables -------------------

CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old jsonb;
  v_new jsonb;
  v_src jsonb;
  v_record text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_new := to_jsonb(NEW);
    v_src := v_new;

  ELSIF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    v_src := v_new;

    IF (v_old - 'updated_at' - 'updated_by' - 'last_login_at') =
       (v_new - 'updated_at' - 'updated_by' - 'last_login_at') THEN
      RETURN NULL;
    END IF;

  ELSE
    v_old := to_jsonb(OLD);
    v_src := v_old;
  END IF;

  v_record := COALESCE(
    v_src ->> 'id',
    v_src ->> 'key',
    CONCAT_WS(
      ':',
      v_src ->> 'user_id',
      v_src ->> 'role_id',
      v_src ->> 'department_id',
      v_src ->> 'permission_id'
    )
  );

  PERFORM public.write_audit(
    v_uid,
    TG_TABLE_NAME || '.' || LOWER(TG_OP),
    TG_TABLE_NAME,
    v_record,
    v_old,
    v_new,
    jsonb_build_object(
      'source',
      CASE WHEN v_uid IS NULL THEN 'service' ELSE 'user' END
    ),
    NULL,
    NULL
  );

  IF TG_TABLE_NAME = 'profiles'
     AND TG_OP = 'UPDATE'
     AND OLD.role_id IS DISTINCT FROM NEW.role_id THEN

    PERFORM public.write_audit(
      v_uid,
      'user.role_changed',
      'profiles',
      v_record,
      jsonb_build_object('role_id', OLD.role_id),
      jsonb_build_object('role_id', NEW.role_id),
      jsonb_build_object('target_user', NEW.id),
      NULL,
      NULL
    );
  END IF;

  RETURN NULL;
END;
$$;


DO $$
DECLARE
  t text;
  trigger_name text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles',
    'departments',
    'roles',
    'role_permissions',
    'user_departments',
    'user_permission_overrides',
    'document_types',
    'system_settings',
    'aging_threshold_settings'
  ]
  LOOP
    trigger_name := t || '_audit';

    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = to_regclass(format('public.%I', t))
        AND tgname = trigger_name
        AND NOT tgisinternal
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER %I
         AFTER INSERT OR UPDATE OR DELETE ON public.%I
         FOR EACH ROW
         EXECUTE FUNCTION public.audit_row_change()',
        trigger_name, t
      );
    END IF;
  END LOOP;
END $$;


-- =====================================================================
-- END OF MIGRATION 5
-- =====================================================================
