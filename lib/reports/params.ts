import { isDateStr, isUuid } from "./time";
import type { ReportFilters } from "./catalog";

/** Parses report filters from a query string. Anything malformed is dropped, never passed on to the database. */
export function parseReportFilters(sp: Record<string, string | undefined>): ReportFilters {
  const f: ReportFilters = {};
  if (isDateStr(sp.from)) f.from = sp.from;
  if (isDateStr(sp.to)) f.to = sp.to;
  if (f.from && f.to && f.from > f.to) { const t = f.from; f.from = f.to; f.to = t; }
  if (isUuid(sp.department)) f.department = sp.department;
  if (isUuid(sp.employee)) f.employee = sp.employee;
  const y = Number(sp.year);
  if (Number.isInteger(y) && y >= 2000 && y <= 2100) f.year = y;
  return f;
}
export function filterQuery(f: ReportFilters): string {
  const q = new URLSearchParams();
  (Object.entries(f) as [string, string | number | undefined][]).forEach(([k, v]) => { if (v !== undefined && v !== "") q.set(k, String(v)); });
  return q.toString();
}
