// Shared by the Audit Trail screen and its CSV export, so both always apply identical filters.
import { endOfDayUtc, isDateStr, isUuid, startOfDayUtc } from "@/lib/reports/time";

export type AuditFilters = { from?: string; to?: string; module?: string; action?: string; user?: string; record?: string; department?: string };

const clean = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Strip characters that have meaning inside LIKE patterns, so user text is only ever a plain substring. */
export const likeSafe = (s: string) => s.replace(/[%_\\,()*]/g, " ").replace(/\s+/g, " ").trim();

export function parseAuditFilters(sp: Record<string, string | undefined>): AuditFilters {
  const f: AuditFilters = {};
  if (isDateStr(sp.from)) f.from = sp.from;
  if (isDateStr(sp.to)) f.to = sp.to;
  const mod = clean(sp.module, 60); if (/^[a-z0-9_.\-/]+$/i.test(mod)) f.module = mod;
  const action = likeSafe(clean(sp.action, 80)); if (action) f.action = action;
  const user = likeSafe(clean(sp.user, 80)); if (user) f.user = user;
  const record = clean(sp.record, 80); if (/^[A-Za-z0-9_.\-]+$/.test(record)) f.record = record;
  if (isUuid(sp.department)) f.department = sp.department;
  return f;
}

type Q<T> = { gte: (c: string, v: string) => T; lt: (c: string, v: string) => T; eq: (c: string, v: string) => T; ilike: (c: string, v: string) => T };
export function applyAuditFilters<T extends Q<T>>(q: T, f: AuditFilters, tz: string): T {
  if (f.from) q = q.gte("created_at", startOfDayUtc(f.from, tz));
  if (f.to) q = q.lt("created_at", endOfDayUtc(f.to, tz));
  if (f.module) q = q.eq("module", f.module);
  if (f.action) q = q.ilike("action", `%${f.action}%`);
  if (f.user) q = q.ilike("user_name", `%${f.user}%`);
  if (f.record) q = q.eq("record_id", f.record);
  if (f.department) q = q.eq("department_id", f.department);
  return q;
}

const SECRET = /pass(word)?|token|secret|api[_-]?key|authorization|cookie|service[_-]?role/i;
/** Audit details are shown to people, so anything that looks like a credential is masked before display or export. */
export function redact(v: unknown, depth = 0): unknown {
  if (v === null || typeof v !== "object") return v;
  if (depth > 6) return "…";
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, SECRET.test(k) ? "[hidden]" : redact(x, depth + 1)]));
}
export function jsonText(v: unknown, max = 4000): string {
  if (v === null || v === undefined) return "";
  const s = JSON.stringify(redact(v), null, 2);
  return s.length > max ? s.slice(0, max) + "\n… (shortened)" : s;
}
