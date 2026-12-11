import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download, FileText } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { PrintButton } from "@/components/qr/print-button";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { formatDateTimeExact, getOrgSettings } from "@/lib/settings";
import { ROW_CAP, type ReportResult } from "@/lib/reports/catalog";
import { filterQuery, parseReportFilters } from "@/lib/reports/params";
import { describe, findReport } from "@/lib/reports/run";

const SHOW = 500;
export async function generateMetadata({ params }: { params: Promise<{ type: string }> }): Promise<Metadata> {
  const def = findReport((await params).type); return { title: def?.title ?? "Report" };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ type: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { type } = await params;
  const def = findReport(type);
  if (!def) notFound();
  const user = await requirePermission(...def.anyOf);
  const filters = parseReportFilters(await searchParams);
  const org = await getOrgSettings();
  const sb = await createClient();

  let res: ReportResult | null = null; let setup: string | null = null; let failed = false;
  try { res = await def.load({ sb, tz: org.timezone, filters }); }
  catch (e) { const code = (e as { code?: string }).code; if (isSetupError(code)) setup = code ?? null; else { failed = true; console.error("[reports] load failed", def.key, code, (e as Error).message); } }
  if (setup) return (<><PageHeader title={def.title} /><SetupNotice code={setup} /></>);

  const [depts, people, desc] = await Promise.all([
    def.filters.department ? sb.from("departments").select("id, name").order("name") : Promise.resolve({ data: [] }),
    def.filters.employee ? sb.from("user_directory").select("id, full_name").order("full_name").limit(500) : Promise.resolve({ data: [] }),
    describe(sb, def, filters),
  ]);
  const qs = filterQuery(filters);
  const exportable = can(user, "reports.export");
  const year = filters.year ?? Number(new Date().toLocaleDateString("en-CA", { timeZone: org.timezone }).slice(0, 4));

  return (
    <>
      <PageHeader title={def.title} description={def.description}
        actions={<div className="flex flex-wrap gap-2 print:hidden">
          <PrintButton />
          {exportable && res && <Button asChild variant="outline"><a href={`/api/reports/${def.key}?format=csv${qs ? `&${qs}` : ""}`}><Download /> CSV</a></Button>}
          {exportable && res && <Button asChild variant="outline"><a href={`/api/reports/${def.key}?format=pdf${qs ? `&${qs}` : ""}`}><FileText /> PDF</a></Button>}
        </div>} />

      <Card className="mb-4 p-4 print:hidden">
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Report filters">
          {def.filters.dates && <>
            <div><label htmlFor="from" className="mb-1 block text-sm font-medium">From</label><Input id="from" type="date" name="from" defaultValue={filters.from} /></div>
            <div><label htmlFor="to" className="mb-1 block text-sm font-medium">To</label><Input id="to" type="date" name="to" defaultValue={filters.to} /></div>
          </>}
          {def.filters.year && <div><label htmlFor="year" className="mb-1 block text-sm font-medium">Year</label>
            <Select id="year" name="year" defaultValue={String(year)}>{Array.from({ length: 8 }, (_, i) => year + 1 - i).map((y) => <option key={y} value={y}>{y}</option>)}</Select></div>}
          {def.filters.department && <div><label htmlFor="department" className="mb-1 block text-sm font-medium">Department</label>
            <Select id="department" name="department" defaultValue={filters.department ?? ""}><option value="">All departments</option>{((depts.data ?? []) as { id: string; name: string }[]).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></div>}
          {def.filters.employee && <div><label htmlFor="employee" className="mb-1 block text-sm font-medium">Employee</label>
            <Select id="employee" name="employee" defaultValue={filters.employee ?? ""}><option value="">Everyone</option>{((people.data ?? []) as { id: string; full_name: string }[]).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</Select></div>}
          <div className="flex items-end"><Button type="submit" variant="secondary">Apply</Button></div>
        </form>
        {def.dateNote && <p className="mt-3 text-xs text-muted-foreground">{def.dateNote}</p>}
      </Card>

      <Card>
        <div className="border-b p-4">
          <p className="text-lg font-semibold">{org.name}</p>
          <p className="text-sm font-medium">{def.title}</p>
          <p className="text-xs text-muted-foreground">Period: {desc.period}{desc.filters ? ` · ${desc.filters}` : ""} · Generated {formatDateTimeExact(new Date(), org.timezone)} · by {user.fullName}</p>
        </div>
        {failed && <p role="alert" className="p-4 text-sm text-destructive">This report could not be generated. The problem has been logged; please try again or contact your administrator.</p>}
        {res && <>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 border-b px-4 py-3 text-sm">
            {res.summary.map(([k, v]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
          </dl>
          {res.truncated && <p role="status" className="border-b bg-amber-50 px-4 py-2 text-sm text-amber-900">More than {ROW_CAP.toLocaleString()} records match; only the first {ROW_CAP.toLocaleString()} are used. Narrow the date range.</p>}
          <Table>
            <THead><TR>{res.columns.map((c) => <TH key={c.key} className={c.align === "right" ? "text-right" : undefined}>{c.label}</TH>)}</TR></THead>
            <TBody>
              {res.rows.length === 0 && <TR><TD colSpan={res.columns.length} className="py-10 text-center text-muted-foreground">No records match these filters.</TD></TR>}
              {res.rows.slice(0, SHOW).map((r, i) => <TR key={i}>{res.columns.map((c) => <TD key={c.key} className={c.align === "right" ? "text-right tabular-nums" : undefined}>{String(r[c.key] ?? "")}</TD>)}</TR>)}
            </TBody>
          </Table>
          {res.rows.length > SHOW && <p className="border-t px-4 py-3 text-sm text-muted-foreground print:hidden">Showing the first {SHOW} of {res.rows.length.toLocaleString()} rows. Download the CSV or PDF for all of them.</p>}
        </>}
      </Card>
    </>
  );
}
