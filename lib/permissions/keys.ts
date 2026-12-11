/** Must stay in sync with the permission catalog seeded in migration 4. */
export const PERMISSIONS = [
  "dashboard.view",
  "departments.view", "departments.manage",
  "provincial_departments.view", "provincial_departments.manage",
  "users.view", "users.view_all", "users.manage", "users.reset_password",
  "roles.manage", "permissions.manage",
  "documents.view", "documents.view_all", "documents.view_registry", "documents.view_restricted",
  "documents.register", "documents.edit", "documents.forward", "documents.assign", "documents.receive",
  "documents.update_status", "documents.approve", "documents.return", "documents.release",
  "documents.complete", "documents.archive", "documents.mark_done",
  "attachments.upload", "attachments.download", "attachments.delete",
  "qr.generate", "qr.scan", "qr.view_logs",
  "aging.view", "aging.view_all", "aging.configure",
  "accountability.view", "accountability.view_all",
  "audit.view_department", "audit.view_all", "audit.export",
  "reports.view", "reports.view_all", "reports.export",
  "categories.manage", "settings.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
