// Pure role helpers (no I/O) so the rule is defined once and unit-tested.

/** Only these roles may delete, view deleted, or restore a paper. Enforced again inside the database. */
export const DOCUMENT_ADMIN_ROLES = ["super_admin", "admin"] as const;

export function isDocumentAdmin(roleKey: string | null | undefined): boolean {
  return !!roleKey && (DOCUMENT_ADMIN_ROLES as readonly string[]).includes(roleKey);
}
