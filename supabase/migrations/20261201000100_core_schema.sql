-- =====================================================================
-- BPMC Paper Trail Management System
-- Migration 1 of 5: core schema (tables, constraints, indexes)
-- Design rules:
--   * History tables (audit_logs, document_transactions, document_scan_logs,
--     aging_notification_logs) have NO cascading/SET NULL foreign keys,
--     because those would try to UPDATE append-only rows. Users are
--     deactivated, never deleted.
--   * Statuses / priorities / confidentiality are CHECK-constrained because
--     the workflow logic depends on them. Labels/defaults live in settings.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm  with schema extensions;

-- ---------------------------------------------------------------------
-- profiles (1:1 with auth.users). Role FK is added after roles exist.
-- ---------------------------------------------------------------------
create table public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  full_name      text not null default '',
  username       text,
  email          text not null,
  employee_id    text,
  position_title text,
  role_id        uuid,
  contact_number text,
  avatar_path    text,
  is_active      boolean not null default false,
  last_login_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid references public.profiles(id) on delete set null,
  updated_by     uuid references public.profiles(id) on delete set null,
  constraint profiles_username_format check (username is null or username ~ '^[A-Za-z0-9._-]{3,32}$')
);
create unique index profiles_username_key    on public.profiles (lower(username)) where username is not null;
create unique index profiles_employee_id_key on public.profiles (employee_id)     where employee_id is not null;
create unique index profiles_email_key       on public.profiles (lower(email));
create index profiles_role_idx   on public.profiles (role_id);
create index profiles_active_idx on public.profiles (is_active);

-- ---------------------------------------------------------------------
-- roles / permissions
-- ---------------------------------------------------------------------
create table public.roles (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique check (key ~ '^[a-z][a-z0-9_]*$'),
  name        text not null,
  description text,
  is_system   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_by  uuid references public.profiles(id) on delete set null
);

alter table public.profiles
  add constraint profiles_role_id_fkey foreign key (role_id) references public.roles(id) on delete restrict;

create table public.permissions (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module      text not null,
  description text not null,
  created_at  timestamptz not null default now()
);

create table public.role_permissions (
  role_id       uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  primary key (role_id, permission_id)
);
create index role_permissions_permission_idx on public.role_permissions (permission_id);

-- per-user exceptions to the role's permissions (granted=false revokes)
create table public.user_permission_overrides (
  user_id       uuid not null references public.profiles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  granted       boolean not null,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  primary key (user_id, permission_id)
);

-- ---------------------------------------------------------------------
-- departments
-- ---------------------------------------------------------------------
create table public.departments (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  code           text not null check (code ~ '^[A-Z0-9_-]{2,12}$'),
  description    text,
  head_id        uuid references public.profiles(id) on delete set null,
  contact_email  text,
  contact_number text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid references public.profiles(id) on delete set null,
  updated_by     uuid references public.profiles(id) on delete set null
);
create unique index departments_name_key on public.departments (lower(name));
create unique index departments_code_key on public.departments (upper(code));
create index departments_head_idx on public.departments (head_id);

create table public.user_departments (
  user_id       uuid not null references public.profiles(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete restrict,
  is_primary    boolean not null default false,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  primary key (user_id, department_id)
);
create unique index user_departments_one_primary on public.user_departments (user_id) where is_primary;
create index user_departments_department_idx on public.user_departments (department_id);

-- ---------------------------------------------------------------------
-- configuration
-- ---------------------------------------------------------------------
create table public.system_settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null
);
comment on table public.system_settings is 'Readable by all active users. NEVER store secrets here.';

create table public.tracking_counters (
  year       integer primary key,
  last_value integer not null default 0 check (last_value >= 0)
);

create table public.document_types (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text,
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete set null,
  updated_by  uuid references public.profiles(id) on delete set null
);
create unique index document_types_name_key on public.document_types (lower(name));

create table public.aging_threshold_settings (
  id         uuid primary key default gen_random_uuid(),
  key        text not null unique check (key ~ '^[a-z_]+$'),
  label      text not null,
  min_days   integer not null check (min_days >= 0),
  max_days   integer check (max_days is null or max_days >= min_days),
  color      text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  -- ranges may not overlap; deferred so several rows can be edited in one transaction
  constraint aging_thresholds_no_overlap
    exclude using gist ((int4range(min_days, coalesce(max_days, 100000), '[]')) with &&)
    deferrable initially deferred
);

-- ---------------------------------------------------------------------
-- documents
-- ---------------------------------------------------------------------
create table public.documents (
  id                           uuid primary key default gen_random_uuid(),
  tracking_number              text not null unique,
  title                        text not null check (length(btrim(title)) > 0),
  subject                      text,
  document_type_id             uuid references public.document_types(id) on delete restrict,
  reference_number             text,
  direction                    text not null default 'incoming' check (direction in ('incoming','outgoing','internal')),
  sender                       text,
  recipient                    text,
  originating_department_id    uuid references public.departments(id) on delete restrict,
  current_department_id        uuid references public.departments(id) on delete restrict,
  in_transit_to_department_id  uuid references public.departments(id) on delete restrict,
  current_assignee_id          uuid references public.profiles(id) on delete restrict,
  date_received                timestamptz not null default now(),
  priority                     text not null default 'Normal' check (priority in ('Low','Normal','High','Urgent')),
  confidentiality              text not null default 'Internal' check (confidentiality in ('Public','Internal','Confidential','Restricted')),
  description                  text,
  status                       text not null default 'Registered' check (status in
    ('Received','Registered','Pending','Under Review','Forwarded','For Approval','Approved','Rejected','Returned','Released','Completed','Archived')),
  remarks                      text,
  -- custody / aging anchors (never reset total age: date_received is immutable, see integrity triggers)
  custody_started_at           timestamptz not null default now(),
  assigned_at                  timestamptz,
  stage_started_at             timestamptz not null default now(),
  last_action                  text,
  last_action_at               timestamptz not null default now(),
  completed_at                 timestamptz,
  public_tracking_enabled      boolean not null default false,
  is_active                    boolean generated always as
    (status not in ('Completed','Released','Rejected','Archived')) stored,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),
  created_by                   uuid references public.profiles(id) on delete restrict,
  updated_by                   uuid references public.profiles(id) on delete restrict
);
create index documents_dept_status_idx   on public.documents (current_department_id, status);
create index documents_assignee_idx      on public.documents (current_assignee_id) where is_active;
create index documents_active_received   on public.documents (date_received) where is_active;
create index documents_origin_idx        on public.documents (originating_department_id);
create index documents_creator_idx       on public.documents (created_by);
create index documents_type_idx          on public.documents (document_type_id);
create index documents_received_desc_idx on public.documents (date_received desc);
create index documents_title_trgm   on public.documents using gin (title            extensions.gin_trgm_ops);
create index documents_subject_trgm on public.documents using gin (subject          extensions.gin_trgm_ops);
create index documents_ref_trgm     on public.documents using gin (reference_number extensions.gin_trgm_ops);
create index documents_sender_trgm  on public.documents using gin (sender           extensions.gin_trgm_ops);
create index documents_recip_trgm   on public.documents using gin (recipient        extensions.gin_trgm_ops);

create table public.document_attachments (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null references public.documents(id) on delete restrict,
  transaction_id uuid,
  storage_path  text not null unique,
  file_name     text not null,
  mime_type     text not null,
  size_bytes    bigint not null check (size_bytes >= 0),
  uploaded_by   uuid not null references public.profiles(id) on delete restrict,
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  deleted_by    uuid references public.profiles(id) on delete restrict
);
create index document_attachments_doc_idx on public.document_attachments (document_id);

create table public.document_assignments (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null references public.documents(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  assigned_to   uuid not null references public.profiles(id) on delete restrict,
  assigned_by   uuid references public.profiles(id) on delete restrict,
  assigned_at   timestamptz not null default now(),
  unassigned_at timestamptz,
  note          text
);
create index document_assignments_doc_idx  on public.document_assignments (document_id);
create index document_assignments_user_idx on public.document_assignments (assigned_to);

-- append-only movement history
create table public.document_transactions (
  id                   uuid primary key default gen_random_uuid(),
  document_id          uuid not null references public.documents(id) on delete restrict,
  action               text not null check (action in
    ('registered','received','forwarded','assigned','reassigned','status_changed','approval_requested',
     'approved','rejected','returned','released','completed','archived','edited','remarks_added',
     'attachment_added','attachment_removed','transfer_accepted','transfer_rejected','qr_generated')),
  from_department_id   uuid references public.departments(id) on delete restrict,
  to_department_id     uuid references public.departments(id) on delete restrict,
  previous_assignee_id uuid references public.profiles(id) on delete restrict,
  new_assignee_id      uuid references public.profiles(id) on delete restrict,
  from_status          text,
  to_status            text,
  performed_by         uuid references public.profiles(id) on delete restrict,
  remarks              text,
  created_at           timestamptz not null default now()
);
create index document_transactions_doc_idx on public.document_transactions (document_id, created_at);
create index document_transactions_by_idx  on public.document_transactions (performed_by);

alter table public.document_attachments
  add constraint document_attachments_tx_fkey foreign key (transaction_id)
  references public.document_transactions(id) on delete restrict;

create table public.document_approvals (
  id             uuid primary key default gen_random_uuid(),
  document_id    uuid not null references public.documents(id) on delete restrict,
  transaction_id uuid references public.document_transactions(id) on delete restrict,
  requested_by   uuid references public.profiles(id) on delete restrict,
  approver_id    uuid references public.profiles(id) on delete restrict,
  department_id  uuid references public.departments(id) on delete restrict,
  decision       text not null default 'pending' check (decision in ('pending','approved','rejected','returned')),
  remarks        text,
  requested_at   timestamptz not null default now(),
  decided_at     timestamptz
);
create index document_approvals_doc_idx      on public.document_approvals (document_id);
create index document_approvals_approver_idx on public.document_approvals (approver_id) where decision = 'pending';

-- one QR record per document: never duplicates the document itself
create table public.document_qr_codes (
  id          uuid primary key default gen_random_uuid(),
  document_id uuid not null unique references public.documents(id) on delete restrict,
  token       text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) on delete restrict
);

create table public.document_scan_logs (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references public.documents(id) on delete restrict,
  tracking_number text not null,
  user_id         uuid,   -- deliberately no FK: log rows must never be touched by cascades
  department_id   uuid,
  source          text not null default 'unknown' check (source in ('camera','link','manual','unknown')),
  scanned_at      timestamptz not null default now()
);
create index document_scan_logs_doc_idx  on public.document_scan_logs (document_id, scanned_at desc);
create index document_scan_logs_user_idx on public.document_scan_logs (user_id);

-- one row per department stay; closed (left_at set) when custody moves on
create table public.document_aging_history (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null references public.documents(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  stage         text not null,
  assigned_to   uuid references public.profiles(id) on delete restrict,
  entered_at    timestamptz not null default now(),
  left_at       timestamptz,
  entered_by    uuid references public.profiles(id) on delete restrict,
  created_at    timestamptz not null default now(),
  constraint aging_history_left_after_entered check (left_at is null or left_at >= entered_at)
);
create index document_aging_history_doc_idx  on public.document_aging_history (document_id, entered_at);
create unique index document_aging_history_one_open on public.document_aging_history (document_id) where left_at is null;

-- ---------------------------------------------------------------------
-- notifications
-- ---------------------------------------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  type        text not null,
  title       text not null,
  body        text,
  document_id uuid references public.documents(id) on delete set null,
  link        text,
  is_read     boolean not null default false,
  read_at     timestamptz,
  dedupe_key  text,
  created_at  timestamptz not null default now(),
  constraint notifications_dedupe unique (user_id, dedupe_key)
);
create index notifications_inbox_idx on public.notifications (user_id, is_read, created_at desc);

create table public.notification_preferences (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  in_app     boolean not null default true,
  email      boolean not null default false,
  muted_types text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.aging_notification_logs (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references public.documents(id) on delete restrict,
  threshold_key   text not null,
  recipient_id    uuid not null references public.profiles(id) on delete restrict,
  channel         text not null default 'in_app' check (channel in ('in_app','email')),
  notification_id uuid,   -- plain uuid, no FK (append-only table)
  created_at      timestamptz not null default now(),
  -- the duplicate-notification guard
  constraint aging_notification_once unique (document_id, threshold_key, recipient_id, channel)
);

-- ---------------------------------------------------------------------
-- audit log (append-only; see integrity triggers). No FKs on purpose.
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id              uuid primary key default gen_random_uuid(),
  seq             bigint generated always as identity,
  user_id         uuid,
  user_name       text,
  user_role       text,
  department_id   uuid,
  department_name text,
  action          text not null,
  module          text not null,
  record_id       text,
  previous_values jsonb,
  new_values      jsonb,
  details         jsonb,
  ip_address      text,
  created_at      timestamptz not null default now()
);
create index audit_logs_created_idx  on public.audit_logs (created_at desc, seq desc);
create index audit_logs_user_idx     on public.audit_logs (user_id);
create index audit_logs_module_idx   on public.audit_logs (module, action);
create index audit_logs_dept_idx     on public.audit_logs (department_id);
create index audit_logs_record_idx   on public.audit_logs (record_id);
