/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from "@supabase/supabase-js";
import { STATUSES } from "@/lib/documents/constants";
import { trailLabel } from "@/lib/documents/trail";
import { fetchAll } from "./catalog";
import { bucketEvents, countBy } from "./summaries";
import { dateKeyIn } from "./time";

export type Analytics = {
  byStatus: { label: string; value: number }[];
  monthly: { period: string; registered: number; done: number }[];
  byDepartment: { label: string; value: number }[];
};

/** Last 12 calendar months ending with the current one, e.g. ["2026-01", ... "2026-12"]. */
export function last12Months(today: string): string[] {
  let y = +today.slice(0, 4), m = +today.slice(5, 7);
  const out: string[] = [];
  for (let i = 0; i < 12; i++) { out.unshift(`${y}-${String(m).padStart(2, "0")}`); if (--m === 0) { m = 12; y--; } }
  return out;
}

/** Everything is read with the signed-in user's client, so the charts only ever count what that person may see. */
export async function loadAnalytics(sb: SupabaseClient, tz: string): Promise<Analytics> {
  const months = last12Months(dateKeyIn(new Date(), tz));
  const since = `${months[0]}-01`;
  const [statusCounts, regs, dones, open, depts] = await Promise.all([
    Promise.all(STATUSES.map(async (s) => {
      const { count, error } = await sb.from("documents").select("id", { count: "exact", head: true }).eq("status", s);
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      return { label: trailLabel(s), value: count ?? 0 };
    })),
    fetchAll((a, b) => sb.from("documents").select("date_received").gte("date_received", new Date(`${since}T00:00:00Z`).toISOString()).order("date_received").range(a, b)),
    fetchAll((a, b) => sb.from("document_transactions").select("created_at").eq("action", "marked_done").gte("created_at", new Date(`${since}T00:00:00Z`).toISOString()).order("created_at").range(a, b)),
    fetchAll<any>((a, b) => sb.from("documents").select("current_department_id").eq("is_active", true).neq("status", "DONE").order("id").range(a, b)),
    sb.from("departments").select("id, name"),
  ]);
  // statuses that share a plain-language label (e.g. Registered and Received) are merged
  const merged = new Map<string, number>();
  statusCounts.forEach((s) => merged.set(s.label, (merged.get(s.label) ?? 0) + s.value));
  const byStatus = [...merged.entries()].map(([label, value]) => ({ label, value })).filter((s) => s.value > 0);
  const events = [
    ...regs.rows.map((r: any) => ({ at: String(r.date_received), kind: "registered" })),
    ...dones.rows.map((r: any) => ({ at: String(r.created_at), kind: "done" })),
  ];
  const monthly = bucketEvents(events, ["registered", "done"], "month", tz, months).filter((b) => months.includes(b.period)) as unknown as Analytics["monthly"];
  const names = new Map<string, string>(((depts.data ?? []) as { id: string; name: string }[]).map((d) => [d.id, d.name]));
  const byDepartment = countBy(open.rows, (r: any) => (r.current_department_id ? names.get(r.current_department_id) ?? "(not visible)" : null)).slice(0, 10);
  return { byStatus, monthly, byDepartment };
}
