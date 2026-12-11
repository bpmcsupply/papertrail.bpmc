import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { PrintButton } from "@/components/qr/print-button";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, getOrgSettings } from "@/lib/settings";
import { normalizeOffice, todayIn } from "@/lib/documents/trail";

export const metadata: Metadata = { title: "Aging Reports" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type OfficeRow = { province_office: string; forwarded: number; awaiting: number; overdue: number; critical: number; oldest_tracking: string | null; oldest_days: number | null; returned: number; return_rate_pct: number | null; avg_turnaround_days: number | null; open_problems: number };
type EmpRow = { user_id: string; full_name: string; forwarded: number; awaiting: number; overdue: number; critical: number; returned: number; avg_turnaround_days: number | null };
const dash = (v: number | null, unit = "") => (v === null || v === undefined ? "—" : `${v}${unit}`);

export default async function AgingReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(...MODULES["reports/aging"].anyOf);
  const sp = await searchParams;
  const from = DATE.test(sp.from ?? "") ? sp.from! : "";
  const to = DATE.test(sp.to ?? "") ? sp.to! : "";
  const office = (sp.office ?? "").slice(0, 200);

  const supabase = await createClient();
  const org = await getOrgSettings();
  const [offices, employees, opts] = await Promise.all([
    supabase.rpc("aging_report_offices", { p_from: from || null, p_to: to || null }),
    supabase.rpc("aging_report_employees", { p_from: from || null, p_to: to || null, p_office: office || null }),
    supabase.from("paper_trail_v").select("province_office").not("province_office", "is", null).limit(1000),
  ]);
  const setup = [offices.error, employees.error].find((e) => e && isSetupError(e.code));
  if (setup) return (<><PageHeader title="Aging Reports" /><SetupNotice code={setup.code} what="20261201001000_phase5_aging.sql" /></>);

  const o = (offices.data ?? []) as OfficeRow[];
  const e = (employees.data ?? []) as EmpRow[];
  const names = new Map<string, string>();
  for (const r of (opts.data ?? []) as { province_office: string }[]) { const k = normalizeOffice(r.province_office); if (k && !names.has(k)) names.set(k, r.province_office.trim()); }
  const period = from || to ? `${from || "the beginning"} to ${to || todayIn(org.timezone)}` : "All time";
  const qs = new URLSearchParams({ ...(from && { from }), ...(to && { to }), ...(office && { office }) }).toString();

  return (
    <>
      <PageHeader title="Aging Reports" description="How long the Provincial Government offices take to return our documents, and who at the hospital is waiting on them."
        actions={<div className="flex flex-wrap gap-2 print:hidden"><PrintButton />
          {can(user, "reports.export") && <><Button asChild variant="outline"><Link href={`/api/reports/aging?type=offices&${qs}`}><Download /> Offices (CSV)</Link></Button><Button asChild variant="outline"><Link href={`/api/reports/aging?type=employees&${qs}`}><Download /> Employees (CSV)</Link></Button></>}</div>} />
      <form className="mb-6 flex flex-wrap items-end gap-3 print:hidden" role="search">
        <div><label htmlFor="from" className="mb-1 block text-sm font-medium">Forwarded from</label><Input id="from" name="from" type="date" defaultValue={from} /></div>
        <div><label htmlFor="to" className="mb-1 block text-sm font-medium">Forwarded to</label><Input id="to" name="to" type="date" defaultValue={to} /></div>
        <div><label htmlFor="office" className="mb-1 block text-sm font-medium">Employee report: office</label><Select id="office" name="office" defaultValue={office}><option value="">All offices</option>{[...names.values()].sort().map((n) => <option key={n} value={n}>{n}</option>)}</Select></div>
        <Button type="submit" variant="secondary">Apply</Button>
      </form>
      <div className="mb-4 hidden print:block"><p className="text-lg font-semibold">{org.name} — Aging Reports</p><p className="text-sm">Documents forwarded: {period} · Generated {formatDateTime(new Date(), org.timezone)}</p></div>
      {(offices.error || employees.error) && <p role="alert" className="mb-4 text-sm text-destructive">Could not load the report: {(offices.error ?? employees.error)!.message}</p>}

      <Card>
        <CardHeader><CardTitle>By Provincial Government office</CardTitle><CardDescription>Period: {period}. “Days” are days outstanding, counted from the date forwarded to the date returned (or today).</CardDescription></CardHeader>
        {o.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">No documents were forwarded in this period.</p> : (
          <Table className="min-w-[980px]"><THead><TR><TH>Office</TH><TH>Forwarded</TH><TH>Still waiting</TH><TH>Overdue</TH><TH>Critical</TH><TH>Oldest waiting</TH><TH>Returned</TH><TH>Return rate</TH><TH>Avg. turnaround</TH><TH>Open problems</TH></TR></THead>
            <TBody>{o.map((r) => (<TR key={r.province_office}>
              <TD className="font-medium">{r.province_office}</TD><TD className="tabular-nums">{r.forwarded}</TD><TD className="tabular-nums font-medium">{r.awaiting}</TD><TD className="tabular-nums">{r.overdue || "—"}</TD><TD className="tabular-nums">{r.critical || "—"}</TD>
              <TD className="whitespace-nowrap">{r.oldest_tracking ? <Link className="text-primary hover:underline" href={`/document-registry?q=${encodeURIComponent(r.oldest_tracking)}`}>{r.oldest_tracking}</Link> : "—"}{r.oldest_days !== null && <span className="block text-xs text-muted-foreground">{r.oldest_days} days</span>}</TD>
              <TD className="tabular-nums">{r.returned}</TD><TD className="tabular-nums">{dash(r.return_rate_pct, "%")}</TD><TD className="tabular-nums">{dash(r.avg_turnaround_days, " d")}</TD><TD className="tabular-nums">{r.open_problems || "—"}</TD></TR>))}</TBody></Table>)}
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>By hospital employee who forwarded</CardTitle><CardDescription>{office ? `Only documents forwarded to ${office}.` : "All offices."} You see only the documents you are allowed to see.</CardDescription></CardHeader>
        {e.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">No forwarded documents in this period.</p> : (
          <Table className="min-w-[700px]"><THead><TR><TH>Employee</TH><TH>Forwarded</TH><TH>Still waiting</TH><TH>Overdue</TH><TH>Critical</TH><TH>Returned</TH><TH>Avg. turnaround</TH></TR></THead>
            <TBody>{e.map((r) => (<TR key={r.user_id}><TD className="font-medium">{r.full_name}</TD><TD className="tabular-nums">{r.forwarded}</TD><TD className="tabular-nums font-medium">{r.awaiting}</TD><TD className="tabular-nums">{r.overdue || "—"}</TD><TD className="tabular-nums">{r.critical || "—"}</TD><TD className="tabular-nums">{r.returned}</TD><TD className="tabular-nums">{dash(r.avg_turnaround_days, " d")}</TD></TR>))}</TBody></Table>)}
      </Card>
    </>
  );
}
