import type { SupabaseClient } from "@supabase/supabase-js";
import { REPORT_BY_KEY, type ReportDef, type ReportFilters, type ReportResult } from "./catalog";
import { buildPdf } from "./pdf";
import { toCsv } from "./csv";
import { periodText } from "./time";
import { formatDateTimeExact } from "@/lib/settings";

export function findReport(key: string): ReportDef | undefined { return REPORT_BY_KEY.get(key); }

/** Header text for the period and the filters that were applied. */
export async function describe(sb: SupabaseClient, def: ReportDef, f: ReportFilters): Promise<{ period: string; filters: string }> {
  const bits: string[] = [];
  if (f.department && def.filters.department) { const { data } = await sb.from("departments").select("name").eq("id", f.department).maybeSingle(); bits.push(`Department: ${(data as { name: string } | null)?.name ?? "(not visible)"}`); }
  if (f.employee && def.filters.employee) { const { data } = await sb.from("user_directory").select("full_name").eq("id", f.employee).maybeSingle(); bits.push(`Employee: ${(data as { full_name: string } | null)?.full_name ?? "(not visible)"}`); }
  const period = def.filters.year ? `Year ${f.year ?? "(current)"}` : def.filters.dates ? periodText(f.from, f.to) : "all dates";
  return { period, filters: bits.join("; ") };
}

export function csvOf(res: ReportResult): string { return toCsv(res.columns, res.rows); }
export function pdfOf(def: ReportDef, res: ReportResult, org: string, tz: string, d: { period: string; filters: string }): Buffer {
  return buildPdf({
    orgName: org, title: def.title, period: d.period, generatedAt: formatDateTimeExact(new Date(), tz), columns: res.columns, rows: res.rows,
    summary: [...(d.filters ? [["Filters", d.filters] as [string, string]] : []), ...res.summary],
    footnote: res.truncated ? "Only the first 10,000 records are included. Narrow the date range to see the rest." : undefined,
  });
}
