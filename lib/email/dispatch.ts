import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAppUrl } from "@/lib/env";
import { buildEmail } from "./template";
import { emailConfigured, sendEmail } from "./index";

const MAX_ATTEMPTS = 3;
type Pending = { id: string; user_id: string; title: string; body: string | null; link: string | null; document_id: string | null; email_attempts: number };

export type DispatchResult = { configured: boolean; pending: number; sent: number; failed: number; skipped: number };

/**
 * Sends queued emails (notifications.email_status = 'pending'). Rows are only queued when the
 * organization enabled email AND the recipient opted in. Each row is retried up to 3 times.
 * If email is not configured the rows simply stay queued, so nothing is lost.
 */
export async function dispatchPendingEmails(limit = 50): Promise<DispatchResult> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("notifications")
    .select("id, user_id, title, body, link, document_id, email_attempts")
    .eq("email_status", "pending").lt("email_attempts", MAX_ATTEMPTS).order("created_at").limit(limit);
  if (error) { console.error("[email] queue read failed:", error.message); return { configured: emailConfigured(), pending: 0, sent: 0, failed: 0, skipped: 0 }; }
  const rows = (data ?? []) as Pending[];
  const result: DispatchResult = { configured: emailConfigured(), pending: rows.length, sent: 0, failed: 0, skipped: 0 };
  if (!result.configured || rows.length === 0) return result;

  const [people, docs, org] = await Promise.all([
    admin.from("profiles").select("id, email, is_active").in("id", [...new Set(rows.map((r) => r.user_id))]),
    admin.from("documents").select("id, confidentiality").in("id", [...new Set(rows.map((r) => r.document_id).filter((x): x is string => !!x))]),
    admin.from("system_settings").select("value").eq("key", "org.name").maybeSingle(),
  ]);
  const email = new Map(((people.data ?? []) as { id: string; email: string; is_active: boolean }[]).map((p) => [p.id, p]));
  const conf = new Map(((docs.data ?? []) as { id: string; confidentiality: string }[]).map((d) => [d.id, d.confidentiality]));
  const orgName = typeof (org.data as { value: unknown } | null)?.value === "string" ? ((org.data as { value: string }).value) : "BPMC";
  const appUrl = getAppUrl();

  for (const n of rows) {
    const person = email.get(n.user_id);
    if (!person || !person.is_active || !person.email) {
      await admin.from("notifications").update({ email_status: "skipped", email_error: "recipient inactive or has no email" }).eq("id", n.id);
      result.skipped++; continue;
    }
    const masked = n.document_id ? ["Confidential", "Restricted"].includes(conf.get(n.document_id) ?? "") : false;
    const mail = buildEmail({ title: n.title, body: n.body, link: n.link, maskBody: masked }, appUrl, orgName);
    const sent = await sendEmail({ to: person.email, ...mail });
    if (sent.ok) {
      await admin.from("notifications").update({ email_status: "sent", email_sent_at: new Date().toISOString(), email_attempts: n.email_attempts + 1, email_error: null }).eq("id", n.id);
      result.sent++;
    } else {
      const attempts = n.email_attempts + 1;
      await admin.from("notifications").update({ email_status: attempts >= MAX_ATTEMPTS ? "failed" : "pending", email_attempts: attempts, email_error: sent.error.slice(0, 300) }).eq("id", n.id);
      result.failed++;
    }
  }
  return result;
}
