-- =====================================================================
-- Migration 4 of 5: reference data (roles, permission catalog, defaults)
-- Runs BEFORE the audit triggers (migration 5) so seeding is not logged.
-- =====================================================================

insert into public.roles (key, name, description, is_system) values
  ('super_admin',     'Super Administrator', 'Full system access', true),
  ('admin',           'Administrator',       'Manages assigned departments and their users', true),
  ('department_head', 'Department Head',     'Receives, assigns, forwards and approves department documents', true),
  ('staff',           'Department Staff',    'Registers and processes assigned documents', true),
  ('records_officer', 'Records Officer',     'Maintains the document registry, tracking numbers and QR codes', true)
on conflict (key) do nothing;

insert into public.permissions (key, module, description) values
  ('dashboard.view',            'dashboard',      'View the dashboard'),
  ('departments.view',          'departments',    'View departments'),
  ('departments.manage',        'departments',    'Create, edit and deactivate departments'),
  ('users.view',                'users',          'View users in own departments'),
  ('users.view_all',            'users',          'View all users'),
  ('users.manage',              'users',          'Create and edit users in managed departments'),
  ('users.reset_password',      'users',          'Trigger password resets for users'),
  ('roles.manage',              'roles',          'Manage roles'),
  ('permissions.manage',        'roles',          'Change role permissions and per-user overrides'),
  ('documents.view',            'documents',      'View documents of own departments'),
  ('documents.view_all',        'documents',      'View every document'),
  ('documents.view_registry',   'documents',      'View the organization-wide registry (except restricted)'),
  ('documents.view_restricted', 'documents',      'View restricted documents of own departments'),
  ('documents.register',        'documents',      'Register incoming/outgoing documents'),
  ('documents.edit',            'documents',      'Edit document details'),
  ('documents.forward',         'documents',      'Forward documents between departments'),
  ('documents.assign',          'documents',      'Assign documents to employees'),
  ('documents.receive',         'documents',      'Receive transferred documents'),
  ('documents.update_status',   'documents',      'Update document status'),
  ('documents.approve',         'documents',      'Approve or reject documents'),
  ('documents.return',          'documents',      'Return documents for correction'),
  ('documents.release',         'documents',      'Release documents'),
  ('documents.complete',        'documents',      'Mark documents completed'),
  ('documents.archive',         'documents',      'Archive documents'),
  ('attachments.upload',        'attachments',    'Upload attachments'),
  ('attachments.download',      'attachments',    'Download attachments'),
  ('attachments.delete',        'attachments',    'Delete or replace attachments'),
  ('qr.generate',               'qr',             'Generate and print QR codes and labels'),
  ('qr.scan',                   'qr',             'Use the QR scanner'),
  ('qr.view_logs',              'qr',             'View QR scan history'),
  ('aging.view',                'aging',          'View aging for accessible documents'),
  ('aging.view_all',            'aging',          'View organization-wide aging and notification logs'),
  ('aging.configure',           'aging',          'Configure aging thresholds and schedules'),
  ('accountability.view',       'accountability', 'View accountability for accessible documents'),
  ('accountability.view_all',   'accountability', 'View organization-wide accountability reports'),
  ('audit.view_department',     'audit',          'View audit entries of managed departments'),
  ('audit.view_all',            'audit',          'View the complete audit trail'),
  ('audit.export',              'audit',          'Export audit logs'),
  ('reports.view',              'reports',        'View reports in own scope'),
  ('reports.view_all',          'reports',        'View system-wide reports'),
  ('reports.export',            'reports',        'Export reports to PDF/CSV'),
  ('categories.manage',         'settings',       'Manage document categories'),
  ('settings.manage',           'settings',       'Manage system settings')
on conflict (key) do nothing;

-- Role matrix. Super Administrator needs no rows: has_permission() grants everything.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.key = any(array[
  'dashboard.view','departments.view','users.view','users.manage','users.reset_password',
  'documents.view','attachments.download','qr.scan','qr.view_logs','aging.view','accountability.view',
  'audit.view_department','reports.view','reports.export','categories.manage'
]) where r.key = 'admin' on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.key = any(array[
  'dashboard.view','departments.view','users.view',
  'documents.view','documents.view_restricted','documents.register','documents.edit','documents.forward',
  'documents.assign','documents.receive','documents.update_status','documents.approve','documents.return',
  'documents.complete','attachments.upload','attachments.download','qr.scan',
  'aging.view','accountability.view','audit.view_department','reports.view','reports.export'
]) where r.key = 'department_head' on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.key = any(array[
  'dashboard.view','documents.register','documents.update_status',
  'attachments.upload','attachments.download','qr.scan','aging.view'
]) where r.key = 'staff' on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.key = any(array[
  'dashboard.view','departments.view','documents.view_registry','documents.register','documents.edit',
  'documents.forward','documents.assign','documents.receive','documents.release','documents.archive',
  'attachments.upload','attachments.download','qr.generate','qr.scan','qr.view_logs',
  'aging.view','reports.view','reports.export'
]) where r.key = 'records_officer' on conflict do nothing;

insert into public.document_types (name, sort_order) values
  ('Memorandum',1),('Letter',2),('Request',3),('Endorsement',4),('Resolution',5),
  ('Report',6),('Communication',7),('Purchase Request',8),('Other',9)
on conflict do nothing;

insert into public.aging_threshold_settings (key, label, min_days, max_days, color, sort_order) values
  ('newly_received',   'Newly Received',   0,  2,    '#16a34a', 1),
  ('approaching_delay','Approaching Delay',3,  5,    '#eab308', 2),
  ('delayed',          'Delayed',          6,  7,    '#f97316', 3),
  ('overdue',          'Overdue',          8,  14,   '#dc2626', 4),
  ('critical',         'Critical',         15, null, '#7f1d1d', 5)
on conflict (key) do nothing;

insert into public.system_settings (key, value, description) values
  ('org.name',        '"BPMC"'::jsonb,                      'Organization name'),
  ('org.address',     '""'::jsonb,                          'Organization address'),
  ('org.contact',     '{"email":"","phone":""}'::jsonb,     'Organization contact information'),
  ('org.timezone',    '"Asia/Manila"'::jsonb,               'IANA timezone used for dates and aging'),
  ('tracking.format', '{"prefix":"BPMC","padding":6}'::jsonb,'Tracking number: PREFIX-YEAR-000001'),
  ('documents.default_priority', '"Normal"'::jsonb,         'Default priority for new documents'),
  ('documents.confidentiality_levels', '["Public","Internal","Confidential","Restricted"]'::jsonb, 'Available confidentiality levels'),
  ('transfers.require_acceptance', 'false'::jsonb,          'Receiving department must accept transfers'),
  ('aging.working_days', '{"enabled":false,"days":[1,2,3,4,5]}'::jsonb, 'Count only working days (ISO weekdays) when enabled'),
  ('aging.notification_schedule',
   '[{"key":"day_3","day":3,"notify":["assignee"]},
     {"key":"day_5","day":5,"notify":["assignee","department_head"]},
     {"key":"day_7","day":7,"notify":["department_head"],"escalate":true},
     {"key":"day_8_overdue","day":8,"notify":["admins"],"mark":"overdue"},
     {"key":"day_15_critical","day":15,"notify":["admins","department_head"],"mark":"critical"}]'::jsonb,
   'Automatic aging notification schedule'),
  ('public_tracking.enabled', 'false'::jsonb,               'Allow public basic-status tracking for flagged documents'),
  ('notifications.email_enabled', 'false'::jsonb,           'Send aging/assignment emails')
on conflict (key) do nothing;
