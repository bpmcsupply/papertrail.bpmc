// Pure aggregation for the summary reports and the analytics charts (no I/O).
import { dateKeyIn } from "./time";

export type ReportEvent = { at: string | Date; kind: string };
export type Bucket = { period: string } & Record<string, number | string>;

/** Counts events per month ("YYYY-MM") or year ("YYYY") in the organization's timezone. `fill` pre-creates empty periods. */
export function bucketEvents(events: ReportEvent[], kinds: readonly string[], granularity: "month" | "year", tz: string, fill: string[] = []): Bucket[] {
  const map = new Map<string, Bucket>();
  const make = (p: string): Bucket => { const b: Bucket = { period: p }; kinds.forEach((k) => { b[k] = 0; }); return b; };
  fill.forEach((p) => map.set(p, make(p)));
  for (const e of events) {
    if (!kinds.includes(e.kind)) continue;
    const key = dateKeyIn(e.at, tz).slice(0, granularity === "month" ? 7 : 4);
    if (!map.has(key)) map.set(key, make(key));
    (map.get(key)![e.kind] as number)++;
  }
  return [...map.values()].sort((a, b) => a.period.localeCompare(b.period));
}
export const monthsOfYear = (year: number) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
export const yearsBetween = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => String(a + i));

export function countBy<T>(rows: T[], key: (r: T) => string | null | undefined): { label: string; value: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) { const k = key(r) || "Unassigned"; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}
/** Round a chart maximum up to a readable number (1, 2, 5 x 10^n). */
export function niceMax(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n)); const f = n / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
