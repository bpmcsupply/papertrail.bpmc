// Pure aggregation for the dashboard charts. Input rows come straight from the database (no sample data anywhere).
import { trailLabel } from "@/lib/documents/trail";
import { dateKeyIn } from "@/lib/reports/time";
import { PENDING_STATUSES, DONE_STATUSES } from "./groups";

export type ChartRow = { status: string; originating_department_id: string | null; date_received: string | null; date_forwarded: string | null };
export type Slice = { label: string; value: number };

/** Documents by status, merging statuses that share a plain-language label. Zero slices are dropped. */
export function statusSlices(rows: ChartRow[]): Slice[] {
  const m = new Map<string, number>();
  for (const r of rows) { const l = trailLabel(r.status); m.set(l, (m.get(l) ?? 0) + 1); }
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

/** The last n calendar months ending with the month of `today`. */
export function lastMonths(today: string, n: number): string[] {
  let y = +today.slice(0, 4), mo = +today.slice(5, 7); const out: string[] = [];
  for (let i = 0; i < n; i++) { out.unshift(`${y}-${String(mo).padStart(2, "0")}`); if (--mo === 0) { mo = 12; y--; } }
  return out;
}

/** Documents forwarded to the Provincial Government per month (by date forwarded). */
export function forwardedPerMonth(rows: ChartRow[], months: string[]): Slice[] {
  const c = new Map(months.map((m) => [m, 0]));
  for (const r of rows) { const k = r.date_forwarded?.slice(0, 7); if (k && c.has(k)) c.set(k, c.get(k)! + 1); }
  return months.map((m) => ({ label: m, value: c.get(m)! }));
}

/** Documents currently pending vs completed, grouped by the month they were received. */
export function pendingVsCompleted(rows: ChartRow[], months: string[], tz: string): { period: string; pending: number; completed: number }[] {
  const c = new Map(months.map((m) => [m, { period: m, pending: 0, completed: 0 }]));
  for (const r of rows) {
    if (!r.date_received) continue;
    const e = c.get(dateKeyIn(r.date_received, tz).slice(0, 7)); if (!e) continue;
    if ((PENDING_STATUSES as readonly string[]).includes(r.status) || r.status === "Under Review") e.pending++;
    else if ((DONE_STATUSES as readonly string[]).includes(r.status)) e.completed++;
  }
  return months.map((m) => c.get(m)!);
}

/** Documents by originating department, largest first, top n (the rest are summed as "Other departments"). */
export function byDepartment(rows: ChartRow[], names: Map<string, string>, n = 8): Slice[] {
  const m = new Map<string, number>();
  for (const r of rows) { const k = r.originating_department_id ? names.get(r.originating_department_id) ?? "(not visible)" : "No department"; m.set(k, (m.get(k) ?? 0) + 1); }
  const all = [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  if (all.length <= n) return all;
  return [...all.slice(0, n), { label: "Other departments", value: all.slice(n).reduce((s, x) => s + x.value, 0) }];
}
