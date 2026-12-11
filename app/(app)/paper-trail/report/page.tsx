import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { PrintButton } from "@/components/qr/print-button";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { StatusBadge } from "@/components/documents/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, getOrgSettings } from "@/lib/settings";
import { TRAIL_COLUMNS, byOffice, summarize, todayIn, trailLabel, type TrailRow } from "@/lib/documents/trail";

export const metadata: Metadata = { title: "Paper Trail Report" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const REPORT_STATUSES = ["Registered", "Forwarded", "Under Review", "Pending", "Returned", "DONE", "Completed", "Archived"];

export default async function PaperTrailReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePermission(...MODULES["paper-trail"].anyOf);
  const sp = await searchParams;
  const from = DATE.test(sp.from ?? "") ? sp.from! : "";
  const to = DATE.test(sp.to ?? "") ? sp.to! : "";
  const status = REPORT_STATUSES.includes(sp.status ?? "") ? sp.status! : "";
  const supabase = await createClient();
  const org = await getOrgSettings();

  let q = supabase.from("paper_trail_v").select(TRAIL_COLUMNS).order("date_forwarded", { ascending: false, nullsFirst: false }).limit(5000);
  if (from) q = q.gte("date_forwarded", from);
  if (to) q = q.lte("date_forwarded", to);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error && isSetupError(error.code)) return (<><PageHeader title="Paper Trail Report" /><SetupNotice code={error.code} /></>);

  const rows = (data ?? []) as unknown as TrailRow[];
  const today = todayIn(org.timezone);
  const s = summarize(rows, today);
  const offices = byOffice(rows);
  const period = from || to ? `${from || "the beginning"} to ${to || today}` : "All time";
  const qs = new URLSearchParams({ ...(from && { from }), ...(to && { to }), ...(status && { status }) }).toString();

  return (
    <>
      <PageHeader title="Paper Trail Report" description="Documents forwarded to the Provincial Government, what has returned, and what is still outstanding."
        actions={<div className="flex gap-2 print:hidden"><PrintButton /><Button asChild variant="outline"><Link href={`/api/paper-trail/export?type=documents&${qs}`}><Download /> Documents (CSV)</Link></Button><Button asChild variant="outline"><Link href={`/api/paper-trail/export?type=offices&${qs}`}><Download /> By office (CSV)</Link></Button></div>} />
      <form className="mb-6 flex flex-wrap items-end gap-3 print:hidden" role="search">
        <div><label htmlFor="from" className="mb-1 block text-sm font-medium">Forwarded from</label><Input id="from" name="from" type="date" defaultValue={from} /></div>
        <div><label htmlFor="to" className="mb-1 block text-sm font-medium">Forwarded to</label><Input id="to" name="to" type="date" defaultValue={to} /></div>
        <div><label htmlFor="status" className="mb-1 block text-sm font-medium">Status</label><Select id="status" name="status" defaultValue={status}><option value="">Any status</option>{REPORT_STATUSES.map((x) => <option key={x} value={x}>{trailLabel(x)}</option>)}</Select></div>
        <Button type="submit" variant="secondary">Apply</Button>
      </form>

      <div className="mb-4 hidden print:block"><p className="text-lg font-semibold">{org.name} — Paper Trail Report</p><p className="text-sm">Period (date forwarded): {period} · Generated {formatDateTime(new Date(), org.timezone)}</p></div>
      {error && <p role="alert" className="mb-4 text-sm text-destructive">Could not load: {error.message}</p>}

      <Card>
        <CardHeader><CardTitle>Summary · {period}</CardTitle></CardHeader>
        <dl className="grid gap-px border-t bg-border sm:grid-cols-3">
          {([["Documents in this report", s.total], ["Waiting at the Provincial Government", s.withProvince], ["Returned, not yet closed", s.returnedNotClosed], ["Completed (closed)", s.closed],
             ["Marked DONE", s.done], ["With an open problem", s.withOpenIssues], ["Average turnaround", s.avgTurnaroundDays !== null ? `${s.avgTurnaroundDays} days` : "—"]] as [string, string | number][]).map(([k, v]) => (
            <div key={k} className="bg-card p-4"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-2xl font-semibold tabular-nums">{v}</dd></div>))}
        </dl>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>By Provincial Government office</CardTitle></CardHeader>
        {offices.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">No forwarded documents in this period.</p> : (
          <Table className="min-w-[760px]"><THead><TR><TH>Office</TH><TH>Forwarded</TH><TH>Outstanding</TH><TH>Returned</TH><TH>Avg. turnaround</TH><TH>Oldest outstanding</TH><TH>Open problems</TH></TR></THead>
            <TBody>{offices.map((o) => (<TR key={o.office}><TD className="font-medium">{o.office}</TD><TD>{o.forwarded}</TD><TD>{o.outstanding}</TD><TD>{o.returned}</TD><TD>{o.avgTurnaroundDays !== null ? `${o.avgTurnaroundDays} d` : "—"}</TD><TD>{o.oldestOutstandingDays !== null ? `${o.oldestOutstandingDays} d` : "—"}</TD><TD>{o.openIssues || "—"}</TD></TR>))}</TBody></Table>)}
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>Documents</CardTitle></CardHeader>
        {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">No documents in this period.</p> : (
          <Table className="min-w-[900px]"><THead><TR><TH>Tracking no.</TH><TH>Document</TH><TH>Office</TH><TH>Forwarded</TH><TH>Returned</TH><TH>Days</TH><TH>Status</TH><TH>Problems</TH></TR></THead>
            <TBody>{rows.map((r) => (<TR key={r.id}>
              <TD className="whitespace-nowrap font-medium"><Link className="text-primary hover:underline" href={`/documents/${r.id}`}>{r.tracking_number}</Link></TD>
              <TD className="max-w-64"><span className="block truncate" title={r.title}>{r.title}</span>{r.reference_number && <span className="block text-xs text-muted-foreground">Ref. {r.reference_number}</span>}</TD>
              <TD>{r.province_office ?? "—"}</TD><TD className="whitespace-nowrap">{r.date_forwarded ?? "—"}</TD><TD className="whitespace-nowrap">{r.date_returned ?? "—"}</TD>
              <TD>{r.turnaround_days ?? (r.days_outstanding !== null ? `${r.days_outstanding} so far` : "—")}</TD>
              <TD><StatusBadge status={r.status} label={trailLabel(r.status)} /></TD><TD>{r.open_issues || "—"}</TD></TR>))}</TBody></Table>)}
      </Card>
    </>
  );
}
