/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTION_LABELS } from "@/lib/documents/constants";
import { fetchAll } from "@/lib/reports/catalog";
import { applyGroup, type Group } from "./groups";
import { byDepartment, forwardedPerMonth, lastMonths, pendingVsCompleted, statusSlices, type ChartRow } from "./chart-data";
import { PAGE_SIZE, SORTS, type MonitorParams } from "./monitor";

// Every query uses the signed-in user's own client: Row Level Security decides what they may count or see.
export type Dept = { id: string; name: string };
export type AttentionRow = { id: string; tracking_number: string; title: string; status: string; province_office: string | null; outstanding_days: number | null; category_label: string | null; category_color: string | null; open_issues: number; next_follow_up: string | null };
export type Attention = { rows: AttentionRow[]; count: number };
export type Activity = { id: string; when: string; action: string; tracking_number: string; document_id: string; by: string; to_status: string | null };
export type DashboardData = {
  counts: Record<Group | "total", number>;
  slices: ReturnType<typeof statusSlices>; forwarded: ReturnType<typeof forwardedPerMonth>; vs: ReturnType<typeof pendingVsCompleted>; departments: ReturnType<typeof byDepartment>;
  chartsTruncated: boolean;
  attention: Record<"overdue" | "approaching" | "followup" | "issues", Attention>;
  activity: Activity[]; depts: Dept[];
  errors: string[];
};
const ATT = "id, tracking_number, title, status, province_office, outstanding_days, category_label, category_color, open_issues, next_follow_up";

export async function loadDashboard(sb: SupabaseClient, tz: string, today: string): Promise<DashboardData> {
  const errors: string[] = [];
  const note = (what: string, e: { message?: string; code?: string } | null | undefined) => { if (e) { errors.push(`${what}: ${e.message ?? e.code}`); console.error("[dashboard]", what, e.code, e.message); } };
  const head = (g?: Group) => { let q: any = sb.from("document_aging_v").select("id", { count: "exact", head: true }); if (g) q = applyGroup(q, g, today); return q as PromiseLike<{ count: number | null; error: any }>; };
  const att = (g: "overdue" | "approaching" | "followup" | "issues") => {
    let q: any = sb.from("document_aging_v").select(ATT, { count: "exact" });
    q = applyGroup(q, g, today);
    q = g === "overdue" || g === "approaching" ? q.order("outstanding_days", { ascending: false }) : q.order("next_follow_up", { ascending: true, nullsFirst: false });
    return q.order("id").limit(5) as PromiseLike<{ data: AttentionRow[] | null; count: number | null; error: any }>;
  };

  // overdue / approaching / follow-up / issues are counted by their list queries below (no duplicate requests)
  const HEAD_GROUPS = ["pending", "progress", "done"] as const;
  const [total, ...groupCounts] = await Promise.all([head(), ...HEAD_GROUPS.map((g) => head(g))]);
  const [overdue, approaching, followup, issues, chartRows, depts, acts] = await Promise.all([
    att("overdue"), att("approaching"), att("followup"), att("issues"),
    fetchAll<ChartRow>((a, b) => sb.from("document_aging_v").select("status, originating_department_id, date_received, date_forwarded").order("id").range(a, b)).catch((e) => { note("charts", e); return { rows: [] as ChartRow[], truncated: false }; }),
    sb.from("departments").select("id, name").order("name"),
    sb.from("document_transactions").select("id, document_id, action, to_status, performed_by_name, created_at").order("created_at", { ascending: false }).limit(10),
  ]);

  const counts = { total: total.count ?? 0 } as DashboardData["counts"];
  note("total", total.error);
  HEAD_GROUPS.forEach((g, i) => { counts[g] = groupCounts[i].count ?? 0; note(g, groupCounts[i].error); });
  const A = (r: { data: AttentionRow[] | null; count: number | null; error: any }, what: string): Attention => { note(what, r.error); return { rows: r.data ?? [], count: r.count ?? 0 }; };
  counts.overdue = overdue.count ?? 0; counts.approaching = approaching.count ?? 0; counts.followup = followup.count ?? 0; counts.issues = issues.count ?? 0;
  note("departments", depts.error); note("activity", acts.error);

  const names = new Map<string, string>(((depts.data ?? []) as Dept[]).map((d) => [d.id, d.name]));
  const months6 = lastMonths(today, 6), months12 = lastMonths(today, 12);

  // names of the documents in the activity feed (RLS: only documents the user may see come back)
  const txs = (acts.data ?? []) as { id: string; document_id: string; action: string; to_status: string | null; performed_by_name: string | null; created_at: string }[];
  const docIds = [...new Set(txs.map((t) => t.document_id))];
  const tracking = new Map<string, string>();
  if (docIds.length) {
    const { data, error } = await sb.from("documents").select("id, tracking_number").in("id", docIds);
    note("activity documents", error);
    ((data ?? []) as { id: string; tracking_number: string }[]).forEach((d) => tracking.set(d.id, d.tracking_number));
  }

  return {
    counts,
    slices: statusSlices(chartRows.rows), forwarded: forwardedPerMonth(chartRows.rows, months12),
    vs: pendingVsCompleted(chartRows.rows, months6, tz), departments: byDepartment(chartRows.rows, names), chartsTruncated: chartRows.truncated,
    attention: { overdue: A(overdue, "overdue"), approaching: A(approaching, "approaching"), followup: A(followup, "follow-up"), issues: A(issues, "issues") },
    activity: txs.filter((t) => tracking.has(t.document_id)).map((t) => ({ id: t.id, when: t.created_at, action: ACTION_LABELS[t.action] ?? t.action.replaceAll("_", " "), tracking_number: tracking.get(t.document_id)!, document_id: t.document_id, by: t.performed_by_name ?? "—", to_status: t.to_status })),
    depts: (depts.data ?? []) as Dept[],
    errors,
  };
}

export type MonitorRow = AttentionRow & { originating_department_id: string | null; date_forwarded: string | null; last_action: string | null; last_action_at: string; awaiting: boolean; total_age: number | null; priority: string };
export async function loadMonitor(sb: SupabaseClient, p: MonitorParams, tz: string, today: string): Promise<{ rows: MonitorRow[]; total: number; error: string | null }> {
  let q: any = sb.from("document_aging_v").select(`${ATT}, originating_department_id, date_forwarded, last_action, last_action_at, awaiting, total_age, priority`, { count: "exact" });
  if (p.group) q = applyGroup(q, p.group, today);
  if (p.q) q = q.or(`tracking_number.ilike.%${p.q}%,title.ilike.%${p.q}%`);
  if (p.dept) q = q.eq("originating_department_id", p.dept);
  if (p.status) q = q.eq("status", p.status);
  if (p.from) q = q.gte("date_forwarded", p.from);
  if (p.to) q = q.lte("date_forwarded", p.to);
  q = q.order(SORTS[p.sort], { ascending: p.dir === "asc", nullsFirst: false }).order("id").range((p.page - 1) * PAGE_SIZE, p.page * PAGE_SIZE - 1);
  const { data, count, error } = await q;
  if (error) { console.error("[dashboard] monitor", error.code, error.message); return { rows: [], total: 0, error: error.message }; }
  return { rows: (data ?? []) as MonitorRow[], total: count ?? 0, error: null };
}
