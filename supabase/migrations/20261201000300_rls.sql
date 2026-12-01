-- =====================================================================
-- Migration 3 of 5: Row Level Security
-- Model: browsers (anon/authenticated) get READ access scoped by RLS.
-- Writes to workflow/history tables happen only through SECURITY DEFINER
-- functions (Phase 3+) or server code using the service role.
-- =====================================================================

-- Enable RLS everywhere
alter table public.profiles                  enable row level security;
alter table public.roles                     enable row level security;
alter table public.permissions               enable row level security;
alter table public.role_permissions          enable row level security;
alter table public.user_permission_overrides enable row level security;
alter table public.departments               enable row level security;
alter table public.user_departments          enable row level security;
alter table public.system_settings           enable row level security;
alter table public.tracking_counters         enable row level security;
alter table public.document_types            enable row level security;
alter table public.aging_threshold_settings  enable row level security;
alter table public.documents                 enable row level security;
alter table public.document_attachments      enable row level security;
alter table public.document_assignments      enable row level security;
alter table public.document_transactions     enable row level security;
alter table public.document_approvals        enable row level security;
alter table public.document_qr_codes         enable row level security;
alter table public.document_scan_logs        enable row level security;
alter table public.document_aging_history    enable row level security;
alter table public.notifications             enable row level security;
alter table public.notification_preferences  enable row level security;
alter table public.aging_notification_logs   enable row level security;
alter table public.audit_logs                enable row level security;

-- ---------- table privileges (defense in depth, on top of RLS) --------
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- history / counters: browsers can never write
revoke insert, update, delete, truncate on
  public.audit_logs, public.document_transactions, public.document_scan_logs,
  public.aging_notification_logs, public.tracking_counters, public.document_aging_history
from authenticated;

-- document workflow tables: writes only via functions / service role
revoke insert, update, delete, truncate on
  public.documents, public.document_attachments, public.document_assignments,
  public.document_approvals, public.document_qr_codes
from authenticated;

-- profiles: signed-in users may only edit a few harmless columns directly.
-- Role, status, email, username, employee id change only via server code.
revoke insert, delete, truncate on public.profiles from authenticated;
revoke update on public.profiles from authenticated;
grant  update (full_name, contact_number, avatar_path) on public.profiles to authenticated;

-- notifications: users may only flip read state
revoke insert, delete, truncate on public.notifications from authenticated;
revoke update on public.notifications from authenticated;
grant  update (is_read, read_at) on public.notifications to authenticated;

-- ---------- profiles --------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or public.has_permission(auth.uid(), 'users.view_all')
  or (public.has_permission(auth.uid(), 'users.view') and public.shares_department(auth.uid(), id))
);
create policy profiles_update on public.profiles for update to authenticated
  using      (id = auth.uid() or public.has_permission(auth.uid(), 'users.manage'))
  with check (id = auth.uid() or public.has_permission(auth.uid(), 'users.manage'));

-- ---------- roles & permissions --------------------------------------
create policy roles_select on public.roles for select to authenticated using (public.is_active_user(auth.uid()));
create policy roles_write  on public.roles for all    to authenticated
  using (public.has_permission(auth.uid(), 'roles.manage') and not is_system)
  with check (public.has_permission(auth.uid(), 'roles.manage') and not is_system);

create policy permissions_select on public.permissions for select to authenticated using (public.is_active_user(auth.uid()));
revoke insert, update, delete, truncate on public.permissions from authenticated;  -- catalog is migration-managed

create policy role_permissions_select on public.role_permissions for select to authenticated using (public.is_active_user(auth.uid()));
create policy role_permissions_write  on public.role_permissions for all to authenticated
  using      (public.has_permission(auth.uid(), 'permissions.manage'))
  with check (public.has_permission(auth.uid(), 'permissions.manage'));

create policy overrides_select on public.user_permission_overrides for select to authenticated
  using (user_id = auth.uid() or public.has_permission(auth.uid(), 'permissions.manage'));
create policy overrides_write on public.user_permission_overrides for all to authenticated
  using      (public.has_permission(auth.uid(), 'permissions.manage'))
  with check (public.has_permission(auth.uid(), 'permissions.manage'));

-- ---------- departments ----------------------------------------------
-- Names/codes are non-sensitive and needed for routing pickers.
create policy departments_select on public.departments for select to authenticated using (public.is_active_user(auth.uid()));
create policy departments_write  on public.departments for all    to authenticated
  using      (public.has_permission(auth.uid(), 'departments.manage'))
  with check (public.has_permission(auth.uid(), 'departments.manage'));

create policy user_departments_select on public.user_departments for select to authenticated using (
  user_id = auth.uid()
  or public.has_permission(auth.uid(), 'users.view_all')
  or public.manages_department(auth.uid(), department_id)
  or (public.has_permission(auth.uid(), 'users.view') and public.in_department(auth.uid(), department_id))
);
create policy user_departments_write on public.user_departments for all to authenticated
  using      (public.has_permission(auth.uid(), 'users.manage') and public.manages_department(auth.uid(), department_id))
  with check (public.has_permission(auth.uid(), 'users.manage') and public.manages_department(auth.uid(), department_id));

-- ---------- configuration --------------------------------------------
create policy system_settings_select on public.system_settings for select to authenticated using (public.is_active_user(auth.uid()));
create policy system_settings_insert on public.system_settings for insert to authenticated with check (public.has_permission(auth.uid(), 'settings.manage'));
create policy system_settings_update on public.system_settings for update to authenticated
  using (public.has_permission(auth.uid(), 'settings.manage')) with check (public.has_permission(auth.uid(), 'settings.manage'));

create policy document_types_select on public.document_types for select to authenticated using (public.is_active_user(auth.uid()));
create policy document_types_write  on public.document_types for all    to authenticated
  using      (public.has_permission(auth.uid(), 'categories.manage'))
  with check (public.has_permission(auth.uid(), 'categories.manage'));

create policy aging_thresholds_select on public.aging_threshold_settings for select to authenticated using (public.is_active_user(auth.uid()));
create policy aging_thresholds_write  on public.aging_threshold_settings for all    to authenticated
  using      (public.has_permission(auth.uid(), 'aging.configure'))
  with check (public.has_permission(auth.uid(), 'aging.configure'));

-- tracking_counters: RLS on, no policies => unreachable from browsers

-- ---------- documents & children --------------------------------------
create policy documents_select on public.documents for select to authenticated
  using (public.can_access_document(auth.uid(), id));

create policy attachments_select  on public.document_attachments  for select to authenticated using (public.can_access_document(auth.uid(), document_id));
create policy assignments_select  on public.document_assignments  for select to authenticated using (public.can_access_document(auth.uid(), document_id));
create policy transactions_select on public.document_transactions  for select to authenticated using (public.can_access_document(auth.uid(), document_id));
create policy approvals_select    on public.document_approvals     for select to authenticated using (public.can_access_document(auth.uid(), document_id));
create policy aging_hist_select   on public.document_aging_history for select to authenticated using (public.can_access_document(auth.uid(), document_id));
create policy qr_select           on public.document_qr_codes      for select to authenticated using (public.can_access_document(auth.uid(), document_id));

create policy scan_logs_select on public.document_scan_logs for select to authenticated using (
  user_id = auth.uid()
  or (public.has_permission(auth.uid(), 'qr.view_logs') and public.can_access_document(auth.uid(), document_id))
);

-- ---------- notifications --------------------------------------------
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy notif_prefs_select on public.notification_preferences for select to authenticated using (user_id = auth.uid());
create policy notif_prefs_insert on public.notification_preferences for insert to authenticated with check (user_id = auth.uid());
create policy notif_prefs_update on public.notification_preferences for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy aging_notif_logs_select on public.aging_notification_logs for select to authenticated
  using (recipient_id = auth.uid() or public.has_permission(auth.uid(), 'aging.view_all'));

-- ---------- audit logs ------------------------------------------------
create policy audit_select on public.audit_logs for select to authenticated using (
  public.has_permission(auth.uid(), 'audit.view_all')
  or (public.has_permission(auth.uid(), 'audit.view_department')
      and department_id is not null
      and public.manages_department(auth.uid(), department_id))
);
-- no insert/update/delete policies: writes only via write_audit()
