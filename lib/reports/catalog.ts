// Report catalog and data loading. Every query uses the signed-in user's own Supabase client, so Row Level Security
// decides which rows a person can ever see in a report; the permission checks here only decide which reports are offered.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Permission } from "@/lib/permissions/keys";
import type { PdfColumn } from "./pdf";
import { bucketEvents, monthsOfYear, yearsBetween, type ReportEvent } from "./summaries";
import { dateKeyIn, endOfDayUtc, startOfDayUtc } from "./time";
import { formatDateTimeExact } from "@/lib/settings";
import { trailLabel, normalizeOffice } from "@/lib/documents/trail";
import { ACTION_LABELS } from "@/lib/documents/constants";

export const ROW_CAP = 10000;
const PAGE = 1000; // Supabase's API returns at most 1000 rows per request by default, so we page.

export type ReportFilters = { from?: string; to?: string; department?: string; employee?: string; year?: number };
export type ReportCtx = { sb: SupabaseClient; tz: string; filters: ReportFilters };
export type ReportResult = { columns: PdfColumn[]; rows: Record<string, unknown>[]; summary: [string, string | number][]; truncated: boolean };

export type ReportDef = {
  key: string; title: string; description: string;
  /** any of these permissions lets the user open the report */
  anyOf: readonly Permission[];
  filters: { dates?: boolean; department?: boolean; employee?: boolean; year?: boolean };
  dateNote?: string;
  load: (ctx: ReportCtx) => Promise<ReportResult>;
};

type Row = Record<string, unknown>;
type Fetcher = (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { code?: string; message: string } | null }>;

/** Pages through a query 1000 rows at a time up to ROW_CAP. `truncated` says there were more. */
export async function fetchAll<T = Row>(make: Fetcher): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  for (let from = 0; from < ROW_CAP; from += PAGE) {
    const { data, error } = await make(from, from + PAGE - 1);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

async function lookups(sb: SupabaseClient) {
  const [d, u] = await Promise.all([
    sb.from("departments").select("id, name"),
    sb.from("user_directory").select("id, full_name"),
  ]);
  if (d.error) throw Object.assign(new Error(d.error.message), { code: d.error.code });
  const dept = new Map<string, string>((d.data ?? []).map((x: { id: string; name: string }) => [x.id, x.name]));
  const user = new Map<string, string>((u.data ?? []).map((x: { id: string; full_name: string }) => [x.id, x.full_name]));
  return { dept, user };
}
const nm = (m: Map<string, string>, id: unknown) => (typeof id === "string" ? m.get(id) ?? "(not visible)" : "");
const day = (v: unknown, tz: string) => (v ? dateKeyIn(String(v), tz) : "");

// date-range helpers: a timestamptz column is bounded in the organization's timezone; a plain date column is compared as a date
function rangeTs(q: any, col: string, f: ReportFilters, tz: string): any {
  if (f.from) q = q.gte(col, startOfDayUtc(f.from, tz));
  if (f.to) q = q.lt(col, endOfDayUtc(f.to, tz));
  return q;
}
function rangeDate(q: any, col: string, f: ReportFilters): any {
  if (f.from) q = q.gte(col, f.from);
  if (f.to) q = q.lte(col, f.to);
  return q;
}

// ---------------- document list reports ----------------
const DOC_COLUMNS: PdfColumn[] = [
  { key: "tracking_number", label: "Tracking no." }, { key: "title", label: "Title" }, { key: "reference_number", label: "Reference" },
  { key: "status", label: "Status" }, { key: "priority", label: "Priority" }, { key: "date_received", label: "Received" },
  { key: "party", label: "From / To" }, { key: "department", label: "Current department" }, { key: "recorded_by", label: "Recorded by" },
];
const DOC_SELECT = "id, tracking_number, title, reference_number, direction, sender, recipient, originating_department_id, current_department_id, status, priority, date_received, date_forwarded, date_returned, completed_at, created_by";

async function documentList(ctx: ReportCtx, shape: (q: any) => any, keep?: (r: Row) => boolean, extra?: (rows: Row[]) => [string, string | number][]): Promise<ReportResult> {
  const { sb, tz, filters: f } = ctx;
  const L = await lookups(sb);
  const { rows: raw, truncated } = await fetchAll((a, b) => {
    let q: any = sb.from("documents").select(DOC_SELECT);
    q = shape(q); q = rangeTs(q, "date_received", f, tz);
    if (f.employee) q = q.eq("created_by", f.employee);
    return q.order("date_received", { ascending: false }).order("id").range(a, b);
  });
  let rows = raw;
  if (f.department) rows = rows.filter((r) => r.originating_department_id === f.department || r.current_department_id === f.department);
  if (keep) rows = rows.filter(keep);
  const out = rows.map((r) => ({
    tracking_number: r.tracking_number, title: r.title, reference_number: r.reference_number ?? "",
    status: trailLabel(String(r.status)), priority: r.priority, date_received: day(r.date_received, tz),
    party: r.direction === "incoming" ? (r.sender ?? "") : (r.recipient ?? ""), department: nm(L.dept, r.current_department_id), recorded_by: nm(L.user, r.created_by),
  }));
  return { columns: DOC_COLUMNS, rows: out, truncated, summary: [["Documents", out.length], ...(extra ? extra(rows) : [])] };
}

// ---------------- the reports ----------------
const VIEW_ALL: readonly Permission[] = ["reports.view", "reports.view_all"];
const DOCS_DATE = "The date range applies to the date the document was received.";

export const REPORTS: ReportDef[] = [
  { key: "incoming", title: "Incoming Documents Report", description: "Documents received by the hospital.", anyOf: VIEW_ALL, filters: { dates: true, department: true, employee: true }, dateNote: DOCS_DATE,
    load: (c) => documentList(c, (q) => q.eq("direction", "incoming")) },
  { key: "outgoing", title: "Outgoing Documents Report", description: "Documents sent out, including everything forwarded to the Provincial Government.", anyOf: VIEW_ALL, filters: { dates: true, department: true, employee: true }, dateNote: DOCS_DATE,
    load: (c) => documentList(c, (q) => q.or("direction.eq.outgoing,date_forwarded.not.is.null")) },
  { key: "pending", title: "Pending Documents Report", description: "Documents that are still open (not completed, not DONE, not archived).", anyOf: VIEW_ALL, filters: { dates: true, department: true, employee: true }, dateNote: DOCS_DATE,
    load: (c) => documentList(c, (q) => q.eq("is_active", true).neq("status", "DONE"), undefined, (rows) => [["Urgent", rows.filter((r) => r.priority === "Urgent").length]]) },
  { key: "completed", title: "Completed Documents Report", description: "Documents that are finished: Completed, Released or marked DONE.", anyOf: VIEW_ALL, filters: { dates: true, department: true, employee: true }, dateNote: DOCS_DATE,
    load: (c) => documentList(c, (q) => q.in("status", ["Completed", "Released", "DONE"]), undefined, (rows) => [["Marked DONE", rows.filter((r) => r.status === "DONE").length]]) },
  {
    key: "department", title: "Department Document Report", description: "How many documents each department holds, and in what state.", anyOf: VIEW_ALL, filters: { dates: true, department: true }, dateNote: DOCS_DATE,
    async load({ sb, tz, filters: f }) {
      const L = await lookups(sb);
      const { rows, truncated } = await fetchAll((a, b) => {
        let q: any = sb.from("documents").select("id, current_department_id, originating_department_id, status, priority, is_active");
        q = rangeTs(q, "date_received", f, tz); return q.order("id").range(a, b);
      });
      const m = new Map<string, { name: string; total: number; open: number; done: number; urgent: number }>();
      for (const r of rows) {
        const id = String(r.current_department_id ?? "none");
        if (f.department && id !== f.department) continue;
        const e = m.get(id) ?? { name: id === "none" ? "No department" : nm(L.dept, id), total: 0, open: 0, done: 0, urgent: 0 };
        e.total++; if (r.is_active && r.status !== "DONE") e.open++; if (["Completed", "Released", "DONE"].includes(String(r.status))) e.done++; if (r.priority === "Urgent" && r.is_active && r.status !== "DONE") e.urgent++;
        m.set(id, e);
      }
      const out = [...m.values()].sort((x, y) => y.total - x.total || x.name.localeCompare(y.name)).map((e) => ({ department: e.name, total: e.total, open: e.open, done: e.done, urgent: e.urgent }));
      return { columns: [{ key: "department", label: "Department" }, { key: "total", label: "Documents", align: "right" }, { key: "open", label: "Open", align: "right" }, { key: "done", label: "Completed / DONE", align: "right" }, { key: "urgent", label: "Open and urgent", align: "right" }],
        rows: out, truncated, summary: [["Departments", out.length], ["Documents", out.reduce((s, r) => s + r.total, 0)]] };
    },
  },
  ...(["overdue", "critical"] as const).map((band): ReportDef => ({
    key: band, title: band === "overdue" ? "Overdue Documents Report" : "Critical Documents Report",
    description: band === "overdue" ? "Documents waiting at the Provincial Government longer than the overdue threshold." : "Documents waiting at the Provincial Government longer than the critical threshold.",
    anyOf: VIEW_ALL, filters: { dates: true, department: true, employee: true }, dateNote: "The date range applies to the date the document was forwarded. Thresholds come from the Aging settings.",
    async load({ sb, tz, filters: f }) {
      const L = await lookups(sb);
      const { rows: raw, truncated } = await fetchAll((a, b) => {
        let q: any = sb.from("document_aging_v").select("id, tracking_number, title, province_office, status, priority, date_forwarded, outstanding_days, category_label, originating_department_id, forwarded_by, open_issues").eq("awaiting", true).eq("category_key", band);
        q = rangeDate(q, "date_forwarded", f);
        if (f.employee) q = q.eq("forwarded_by", f.employee);
        return q.order("outstanding_days", { ascending: false }).order("id").range(a, b);
      });
      const rows = f.department ? raw.filter((r) => r.originating_department_id === f.department) : raw;
      const out = rows.map((r) => ({ tracking_number: r.tracking_number, title: r.title, province_office: r.province_office ?? "", date_forwarded: day(r.date_forwarded, tz), outstanding_days: r.outstanding_days ?? "", category: r.category_label ?? "", department: nm(L.dept, r.originating_department_id), forwarded_by: nm(L.user, r.forwarded_by), open_problems: r.open_issues ?? 0 }));
      return { columns: [{ key: "tracking_number", label: "Tracking no." }, { key: "title", label: "Title" }, { key: "province_office", label: "Provincial office" }, { key: "date_forwarded", label: "Forwarded" }, { key: "outstanding_days", label: "Days waiting", align: "right" }, { key: "category", label: "Category" }, { key: "department", label: "Hospital department" }, { key: "forwarded_by", label: "Forwarded by" }, { key: "open_problems", label: "Open problems", align: "right" }],
        rows: out, truncated, summary: [["Documents", out.length], ["Longest wait (days)", out.reduce((m, r) => Math.max(m, Number(r.outstanding_days) || 0), 0)]] };
    },
  })),
  {
    key: "user-activity", title: "User Activity Report", description: "What each person did in the system, from the audit trail.", anyOf: ["audit.view_department", "audit.view_all"], filters: { dates: true, department: true, employee: true }, dateNote: "The date range applies to when the action happened. You see only the activity your audit permission allows.",
    async load({ sb, tz, filters: f }) {
      const { rows, truncated } = await fetchAll((a, b) => {
        let q: any = sb.from("audit_logs").select("id, user_id, user_name, user_role, department_name, action, created_at");
        q = rangeTs(q, "created_at", f, tz);
        if (f.employee) q = q.eq("user_id", f.employee);
        if (f.department) q = q.eq("department_id", f.department);
        return q.order("seq", { ascending: false }).range(a, b);
      });
      const m = new Map<string, { name: string; role: string; dept: string; events: number; logins: number; denied: number; last: string }>();
      for (const r of rows) {
        const anon = !r.user_id && r.action === "auth.login_failed"; // failed sign-in with an unknown email
        const k = String(r.user_id ?? (anon ? "unknown-signin" : "system"));
        const e = m.get(k) ?? { name: String(r.user_name ?? (r.user_id ? "(unknown user)" : anon ? "Unknown account (failed sign-ins)" : "System")), role: String(r.user_role ?? ""), dept: String(r.department_name ?? ""), events: 0, logins: 0, denied: 0, last: "" };
        e.events++; if (r.action === "auth.login") e.logins++; if (r.action === "auth.login_denied" || r.action === "auth.login_failed") e.denied++;
        if (String(r.created_at) > e.last) e.last = String(r.created_at);
        m.set(k, e);
      }
      const out = [...m.values()].sort((x, y) => y.events - x.events || x.name.localeCompare(y.name)).map((e) => ({ user: e.name, role: e.role, department: e.dept, events: e.events, logins: e.logins, denied: e.denied, last_activity: e.last ? formatDateTimeExact(e.last, tz) : "" }));
      return { columns: [{ key: "user", label: "User" }, { key: "role", label: "Role" }, { key: "department", label: "Department" }, { key: "events", label: "Actions", align: "right" }, { key: "logins", label: "Sign-ins", align: "right" }, { key: "denied", label: "Refused sign-ins", align: "right" }, { key: "last_activity", label: "Last activity" }],
        rows: out, truncated, summary: [["People", out.length], ["Actions", out.reduce((s, r) => s + r.events, 0)]] };
    },
  },
  {
    key: "routing", title: "Document Routing Report", description: "Every forward, receipt, return and reassignment, with who did it and when.", anyOf: VIEW_ALL, filters: { dates: true, department: true, employee: true }, dateNote: "The date range applies to when the action was recorded.",
    async load({ sb, tz, filters: f }) {
      const L = await lookups(sb);
      const ACTIONS = ["forwarded", "received", "returned", "transfer_accepted", "transfer_rejected", "assigned", "reassigned"];
      const { rows: raw, truncated } = await fetchAll((a, b) => {
        let q: any = sb.from("document_transactions").select("id, document_id, action, from_department_id, to_department_id, from_status, to_status, performed_by, performed_by_name, remarks, created_at").in("action", ACTIONS);
        q = rangeTs(q, "created_at", f, tz);
        if (f.employee) q = q.eq("performed_by", f.employee);
        return q.order("created_at", { ascending: false }).order("id").range(a, b);
      });
      const rows = f.department ? raw.filter((r) => r.from_department_id === f.department || r.to_department_id === f.department) : raw;
      const ids = [...new Set(rows.map((r) => String(r.document_id)))];
      const docs = new Map<string, { tracking_number: string; title: string }>();
      for (let i = 0; i < ids.length; i += 150) {
        const { data, error } = await sb.from("documents").select("id, tracking_number, title").in("id", ids.slice(i, i + 150));
        if (error) throw Object.assign(new Error(error.message), { code: error.code });
        (data ?? []).forEach((d: { id: string; tracking_number: string; title: string }) => docs.set(d.id, d));
      }
      const out = rows.map((r) => ({ when: formatDateTimeExact(String(r.created_at), tz), tracking_number: docs.get(String(r.document_id))?.tracking_number ?? "", title: docs.get(String(r.document_id))?.title ?? "", action: ACTION_LABELS[String(r.action)] ?? r.action,
        from: nm(L.dept, r.from_department_id), to: nm(L.dept, r.to_department_id), status: r.from_status || r.to_status ? `${r.from_status ?? "—"} -> ${r.to_status ?? "—"}` : "", by: r.performed_by_name ?? nm(L.user, r.performed_by), remarks: r.remarks ?? "" }));
      return { columns: [{ key: "when", label: "When" }, { key: "tracking_number", label: "Tracking no." }, { key: "title", label: "Title" }, { key: "action", label: "Action" }, { key: "from", label: "From" }, { key: "to", label: "To" }, { key: "status", label: "Status change" }, { key: "by", label: "By" }, { key: "remarks", label: "Remarks" }],
        rows: out, truncated, summary: [["Movements", out.length]] };
    },
  },
  {
    key: "provincial", title: "Provincial Departments Report", description: "For each Provincial Government department: papers forwarded, still waiting, overdue, critical, returned and average turnaround. Departments with no papers are listed too.", anyOf: VIEW_ALL, filters: { dates: true, department: true }, dateNote: "The date range applies to the date the document was forwarded. The hospital department filter applies to the department that sent the paper.",
    async load({ sb, filters: f }) {
      const { rows: raw, truncated } = await fetchAll((a, b) => {
        let q: any = sb.from("document_aging_v").select("id, province_office, awaiting, category_key, date_forwarded, date_returned, originating_department_id").not("date_forwarded", "is", null);
        q = rangeDate(q, "date_forwarded", f);
        return q.order("id").range(a, b);
      });
      const rows = f.department ? raw.filter((r) => r.originating_department_id === f.department) : raw;
      type Agg = { name: string; forwarded: number; awaiting: number; overdue: number; critical: number; returned: number; days: number[] };
      const m = new Map<string, Agg>();
      const get = (name: string) => {
        const key = normalizeOffice(name) || "(office not recorded)";
        let e = m.get(key);
        if (!e) { e = { name: name.trim() || "(office not recorded)", forwarded: 0, awaiting: 0, overdue: 0, critical: 0, returned: 0, days: [] }; m.set(key, e); }
        return e;
      };
      // Registered Provincial departments first, so ones with no papers still appear (only when no date/department filter narrows the view).
      const reg = await sb.from("provincial_departments").select("name").order("name");
      if (!reg.error && !f.from && !f.to && !f.department) for (const d of (reg.data ?? []) as { name: string }[]) get(d.name);
      for (const r of rows) {
        const e = get(String(r.province_office ?? ""));
        e.forwarded++;
        if (r.awaiting) { e.awaiting++; if (r.category_key === "overdue") e.overdue++; if (r.category_key === "critical") e.critical++; }
        if (r.date_returned) {
          e.returned++;
          const a = new Date(String(r.date_forwarded)).getTime(), b = new Date(String(r.date_returned)).getTime();
          if (Number.isFinite(a) && Number.isFinite(b) && b >= a) e.days.push(Math.round((b - a) / 86400000));
        }
      }
      const out = [...m.values()].map((e) => ({
        office: e.name, forwarded: e.forwarded, awaiting: e.awaiting, overdue: e.overdue, critical: e.critical, returned: e.returned,
        avg: e.days.length ? Math.round((e.days.reduce((x, y) => x + y, 0) / e.days.length) * 10) / 10 : "",
      })).sort((a, b) => b.awaiting - a.awaiting || b.forwarded - a.forwarded || a.office.localeCompare(b.office));
      return { columns: [{ key: "office", label: "Provincial department" }, { key: "forwarded", label: "Forwarded", align: "right" }, { key: "awaiting", label: "Still waiting", align: "right" }, { key: "overdue", label: "Overdue", align: "right" }, { key: "critical", label: "Critical", align: "right" }, { key: "returned", label: "Returned", align: "right" }, { key: "avg", label: "Avg. turnaround (days)", align: "right" }],
        rows: out, truncated, summary: [["Provincial departments", out.length], ["Still waiting", out.reduce((s, r) => s + r.awaiting, 0)]] };
    },
  },
  {
    key: "accountability", title: "Document Accountability Report", description: "For each employee who forwarded documents: how many are still waiting, late, or returned.", anyOf: VIEW_ALL, filters: { dates: true, employee: true }, dateNote: "The date range applies to the date the document was forwarded.",
    async load({ sb, filters: f }) {
      const { data, error } = await sb.rpc("aging_report_employees", { p_from: f.from ?? null, p_to: f.to ?? null, p_office: null });
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      const rows = ((data ?? []) as Row[]).filter((r) => !f.employee || r.user_id === f.employee).map((r) => ({ employee: r.full_name ?? "", forwarded: r.forwarded, awaiting: r.awaiting, overdue: r.overdue, critical: r.critical, returned: r.returned, avg: r.avg_turnaround_days ?? "" }));
      return { columns: [{ key: "employee", label: "Forwarded by" }, { key: "forwarded", label: "Forwarded", align: "right" }, { key: "awaiting", label: "Still waiting", align: "right" }, { key: "overdue", label: "Overdue", align: "right" }, { key: "critical", label: "Critical", align: "right" }, { key: "returned", label: "Returned", align: "right" }, { key: "avg", label: "Avg. turnaround (days)", align: "right" }],
        rows, truncated: false, summary: [["Employees", rows.length], ["Still waiting", rows.reduce((s, r) => s + (Number(r.awaiting) || 0), 0)]] };
    },
  },
  {
    key: "qr-scans", title: "QR Scan Report", description: "Who scanned which document, when, and how.", anyOf: ["qr.view_logs"], filters: { dates: true, department: true, employee: true }, dateNote: "The date range applies to when the scan happened.",
    async load({ sb, tz, filters: f }) {
      const L = await lookups(sb);
      const { rows: raw, truncated } = await fetchAll((a, b) => {
        let q: any = sb.from("document_scan_logs").select("id, tracking_number, user_id, department_id, source, scanned_at");
        q = rangeTs(q, "scanned_at", f, tz);
        if (f.employee) q = q.eq("user_id", f.employee);
        if (f.department) q = q.eq("department_id", f.department);
        return q.order("scanned_at", { ascending: false }).order("id").range(a, b);
      });
      const SRC: Record<string, string> = { camera: "Camera", link: "Link", manual: "Typed in", unknown: "Unknown" };
      const out = raw.map((r) => ({ when: formatDateTimeExact(String(r.scanned_at), tz), tracking_number: r.tracking_number, user: nm(L.user, r.user_id), department: nm(L.dept, r.department_id), source: SRC[String(r.source)] ?? r.source }));
      return { columns: [{ key: "when", label: "Scanned" }, { key: "tracking_number", label: "Tracking no." }, { key: "user", label: "Scanned by" }, { key: "department", label: "Department" }, { key: "source", label: "How" }],
        rows: out, truncated, summary: [["Scans", out.length], ["Documents", new Set(out.map((r) => r.tracking_number)).size]] };
    },
  },
  {
    key: "monthly", title: "Monthly Summary", description: "Documents registered, forwarded, returned, completed and marked DONE, month by month for one year.", anyOf: VIEW_ALL, filters: { year: true },
    load: (c) => summaryReport(c, "month"),
  },
  {
    key: "annual", title: "Annual Summary", description: "The same counts, year by year, for all the years on record.", anyOf: VIEW_ALL, filters: {},
    load: (c) => summaryReport(c, "year"),
  },
];

const SUMMARY_KINDS = ["registered", "forwarded", "returned", "completed", "done"] as const;
async function summaryReport({ sb, tz, filters: f }: ReportCtx, g: "month" | "year"): Promise<ReportResult> {
  const year = f.year ?? Number(dateKeyIn(new Date(), tz).slice(0, 4));
  const bounds = g === "month" ? { from: `${year}-01-01`, to: `${year}-12-31` } : {};
  const ev: ReportEvent[] = []; let truncated = false;
  const grab = async (table: string, col: string, kind: string, isDate: boolean, filter?: (q: any) => any): Promise<void> => {
    const r = await fetchAll((a, b) => {
      let q: any = sb.from(table).select(col).not(col, "is", null);
      if (filter) q = filter(q);
      if (bounds.from) q = isDate ? rangeDate(q, col, bounds) : rangeTs(q, col, bounds, tz);
      return q.order(col).range(a, b);
    });
    truncated ||= r.truncated;
    for (const row of r.rows) ev.push({ at: String(row[col]), kind });
  };
  await grab("documents", "date_received", "registered", false);
  await grab("documents", "date_forwarded", "forwarded", true);
  await grab("documents", "date_returned", "returned", true);
  await grab("documents", "completed_at", "completed", false);
  await grab("document_transactions", "created_at", "done", false, (q) => q.eq("action", "marked_done"));
  const years = ev.map((e) => Number(dateKeyIn(e.at, tz).slice(0, 4)));
  const fill = g === "month" ? monthsOfYear(year) : years.length ? yearsBetween(Math.min(...years), Math.max(...years)) : [];
  const rows = bucketEvents(ev, SUMMARY_KINDS, g, tz, fill);
  const tot = (k: string) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  return {
    columns: [{ key: "period", label: g === "month" ? "Month" : "Year" }, { key: "registered", label: "Registered", align: "right" }, { key: "forwarded", label: "Forwarded", align: "right" }, { key: "returned", label: "Returned", align: "right" }, { key: "completed", label: "Completed", align: "right" }, { key: "done", label: "Marked DONE", align: "right" }],
    rows, truncated, summary: [["Registered", tot("registered")], ["Forwarded", tot("forwarded")], ["Returned", tot("returned")], ["Marked DONE", tot("done")]],
  };
}

export const REPORT_BY_KEY = new Map(REPORTS.map((r) => [r.key, r]));
