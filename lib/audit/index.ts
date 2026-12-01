import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

export type AuditEntry = {
  userId: string | null;
  action: string;
  module: string;
  recordId?: string | null;
  previous?: unknown;
  next?: unknown;
  details?: Record<string, unknown>;
  departmentId?: string | null;
};

export async function getClientIp(): Promise<string | null> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || h.get("x-real-ip");
  return ip || null;
}

/**
 * Append an audit record. Always server-side, via the service role, through
 * the write_audit() SQL function (the only write path into audit_logs).
 * Never throws: a logging fault must not break the user's action, but it is
 * reported to the server log so it can be noticed.
 */
export async function writeAudit(entry: AuditEntry): Promise<void> {
  try {
    const ip = await getClientIp();
    const admin = createAdminClient();
    const { error } = await admin.rpc("write_audit", {
      p_user_id: entry.userId,
      p_action: entry.action,
      p_module: entry.module,
      p_record_id: entry.recordId ?? null,
      p_previous: entry.previous ?? null,
      p_new: entry.next ?? null,
      p_details: entry.details ?? null,
      p_ip: ip,
      p_department_id: entry.departmentId ?? null,
    });
    if (error) console.error("[audit] write failed:", error.message);
  } catch (e) {
    console.error("[audit] write threw:", e instanceof Error ? e.message : e);
  }
}
