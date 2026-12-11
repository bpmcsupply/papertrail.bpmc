import type { Metadata } from "next";
import Link from "next/link";
import { Hourglass, Inbox, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { AgingBadge } from "@/components/aging/aging-badge";
import { CategoryChart, OfficeChart } from "@/components/aging/aging-charts";
import { RunAgingButton } from "@/components/aging/run-now";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { StatusBadge, PriorityBadge } from "@/components/documents/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Pagination } from "@/components/ui/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime, getOrgSettings } from "@/lib/settings";
import { loadNames } from "@/lib/documents/lookups";
import { normalizeOffice, trailLabel } from "@/lib/documents/trail";
import { officeChart, parseDashboard, textOn } from "@/lib/aging/dashboard";
import { parsePage } from "@/lib/validations/common";
import { PRIORITIES } from "@/lib/documents/constants";

export const metadata: Metadata = { title: "Document Aging Monitor" };
const PAGE_SIZE = 20;
const UUID = /^[0-9a-f-]{36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SORTS: Record<string, string> = { outstanding: "outstanding_days", forwarded: "date_forwarded", activity: "last_action_at", tracking: "tracking_number", title: "title", stage: "stage_age" };
const STATUSES = ["Forwarded", "Under Review", "Pending"];

type Row = {
  id: string; tracking_number: string; title: string; reference_number: string | null; status: string; priority: string; province_office: string | null;
  provincial_contact: string | null; forwarded_by: string | null; date_forwarded: string; last_action: string | null; last_action_at: string;
  outstanding_days: number; total_age: number; stage_age: number; category_key: string | null; category_label: string | null; category_color: string | null;
  open_issues: number; next_follow_up: string | null;
};

export default async function AgingMonitorPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(...MODULES["aging-monitor"].anyOf);
  const sp = await searchParams;
  const office = (sp.office ?? "").slice(0, 200);
  const by = UUID.test(sp.by ?? "") ? sp.by! : "";
  const cat = /^[a-z_]{2,40}$/.test(sp.cat ?? "") ? sp.cat! : "";
  const status = STATUSES.includes(sp.status ?? "") ? sp.status! : "";
  const priority = (PRIORITIES as readonly string[]).includes(sp.priority ?? "") ? sp.priority! : "";
  const from = DATE.test(sp.from ?? "") ? sp.from! : "";
  const to = DATE.test(sp.to ?? "") ? sp.to! : "";
  const sort = SORTS[sp.sort ?? ""] ? sp.sort! : "outstanding";
  const dir = sp.dir === "asc" ? "asc" : "desc";
  const page = parsePage(sp.page);

  const supabase = await createClient();
  const org = await getOrgSettings();

  let q = supabase.from("document_aging_v").select(
    "id, tracking_number, title, reference_number, status, priority, province_office, provincial_contact, forwarded_by, date_forwarded, last_action, last_action_at, outstanding_days, total_age, stage_age, category_key, category_label, category_color, open_issues, next_follow_up",
    { count: "exact" })
    .eq("awaiting", true).order(SORTS[sort], { ascending: dir === "asc", nullsFirst: false }).order("tracking_number", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (office) q = q.ilike("province_office", office.replace(/[%_,()]/g, " ").trim());
  if (by) q = q.eq("forwarded_by", by);
  if (cat) q = q.eq("category_key", cat);
  if (status) q = q.eq("status", status);
  if (priority) q = q.eq("priority", priority);
  if (from) q = q.gte("date_forwarded", from);
  if (to) q = q.lte("date_forwarded", to);

  const [dashRes, tableRes, optionRes] = await Promise.all([
    supabase.rpc("aging_dashboard"), q,
    supabase.from("document_aging_v").select("province_office, forwarded_by").eq("awaiting", true).limit(1000),
  ]);
  const setupCode = [dashRes.error, tableRes.error].find((e) => e && isSetupError(e.code))?.code;
  if (setupCode) return (<><PageHeader title="Document Aging Monitor" /><SetupNotice code={setupCode} what="20261201001000_phase5_aging.sql" /></>);

  const dash = parseDashboard(dashRes.data);
  const rows = (tableRes.data ?? []) as unknown as Row[];
  const opts = (optionRes.data ?? []) as { province_office: string | null; forwarded_by: string | null }[];
  const offices = new Map<string, string>();
  for (const o of opts) { const k = normalizeOffice(o.province_office); if (k && !offices.has(k)) offices.set(k, (o.province_office ?? "").trim()); }
  const people = await loadNames(supabase, [...rows.map((r) => r.forwarded_by), ...opts.map((o) => o.forwarded_by)]);

  // Last automatic run: a single timestamp and counts (no document data), read for display only.
  const { data: runs } = await createAdminClient().from("audit_logs").select("created_at, new_values").eq("action", "aging.run").order("seq", { ascending: false }).limit(1);
  const last = (runs ?? [])[0] as { created_at: string; new_values: { documents_checked?: number; notifications?: number } | null } | undefined;

  const filtered = !!(office || by || cat || status || priority || from || to);
  const params = { office, by, cat, status, priority, from, to, sort: sort === "outstanding" ? "" : sort, dir: dir === "desc" ? "" : dir };
  const late = dash.categories.filter((c) => c.key === "overdue" || c.key === "critical").reduce((n, c) => n + c.count, 0);
  const lateOffice = (cnt: number, l: number) => (l > 0 ? <span className="font-medium text-destructive">{l} late</span> : <span className="text-muted-foreground">{cnt ? "none late" : "—"}</span>);

  return (
    <>
      <PageHeader title="Document Aging Monitor" description="How long documents have been waiting at the Provincial Government. The clock starts on the date forwarded and stops on the date returned."
        actions={can(user, "aging.configure") ? <RunAgingButton /> : undefined} />
      <p className="-mt-3 mb-5 text-xs text-muted-foreground">
        {last ? `Last automatic check: ${formatDateTime(last.created_at, org.timezone)}${last.new_values ? ` — ${last.new_values.documents_checked ?? 0} document(s) checked, ${last.new_values.notifications ?? 0} alert(s) sent` : ""}.`
              : "No automatic check has run yet. It runs once a day (see the README), or use “Run the aging check now”."}
      </p>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Card className="p-4"><p className="text-xs text-muted-foreground">Waiting at the Provincial Government</p><p className="mt-1 text-3xl font-semibold tabular-nums">{dash.total_awaiting}</p><p className="mt-1 text-xs text-muted-foreground">{late} overdue or critical</p></Card>
        {dash.categories.map((c) => (
          <Card key={c.key} className="border-l-4 p-4" style={{ borderLeftColor: c.color }}>
            <p className="text-xs text-muted-foreground">{c.label}</p><p className="mt-1 text-3xl font-semibold tabular-nums">{c.count}</p>
            <Link href={`/aging-monitor?cat=${c.key}`} className="mt-1 inline-block text-xs text-primary hover:underline">Show</Link>
          </Card>))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Waiting by aging category</CardTitle><CardDescription>Days outstanding since the date forwarded.</CardDescription></CardHeader><CardContent><CategoryChart data={dash.categories} /></CardContent></Card>
        <Card><CardHeader><CardTitle>Waiting by Provincial office</CardTitle><CardDescription>Green is within limits; red is overdue or critical.</CardDescription></CardHeader><CardContent><OfficeChart data={officeChart(dash.offices)} /></CardContent></Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Longest waiting</CardTitle></CardHeader>
          {dash.longest.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">Nothing is waiting.</p> : (
            <Table className="min-w-[420px]"><THead><TR><TH>Document</TH><TH>Office</TH><TH>Days</TH></TR></THead><TBody>{dash.longest.map((d) => (
              <TR key={d.id}><TD className="max-w-48"><Link className="font-medium text-primary hover:underline" href={`/documents/${d.id}`}>{d.tracking_number}</Link><span className="block truncate text-xs text-muted-foreground" title={d.title}>{d.title}</span></TD>
                <TD>{d.province_office ?? "—"}</TD><TD className="whitespace-nowrap font-medium tabular-nums">{d.outstanding_days} <AgingBadge label={d.category_label} color={d.category_color} /></TD></TR>))}</TBody></Table>)}
        </Card>
        <Card><CardHeader><CardTitle>Recently became overdue</CardTitle><CardDescription>Crossed the overdue line in the last three days.</CardDescription></CardHeader>
          {dash.recently_overdue.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">No document has just become overdue.</p> : (
            <Table className="min-w-[420px]"><THead><TR><TH>Document</TH><TH>Office</TH><TH>Days</TH></TR></THead><TBody>{dash.recently_overdue.map((d) => (
              <TR key={d.id}><TD className="max-w-48"><Link className="font-medium text-primary hover:underline" href={`/documents/${d.id}`}>{d.tracking_number}</Link><span className="block truncate text-xs text-muted-foreground" title={d.title}>{d.title}</span></TD>
                <TD>{d.province_office ?? "—"}</TD><TD className="whitespace-nowrap font-medium tabular-nums">{d.outstanding_days}</TD></TR>))}</TBody></Table>)}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>By Provincial office</CardTitle></CardHeader>
          {dash.offices.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">No documents have been forwarded yet.</p> : (
            <Table className="min-w-[520px]"><THead><TR><TH>Office</TH><TH>Waiting</TH><TH>Oldest</TH><TH>Returned</TH><TH>Avg. turnaround</TH></TR></THead><TBody>{dash.offices.map((o) => (
              <TR key={o.office}><TD className="font-medium"><Link className="text-primary hover:underline" href={`/aging-monitor?office=${encodeURIComponent(o.office)}`}>{o.office}</Link></TD>
                <TD className="tabular-nums">{o.awaiting} · {lateOffice(o.awaiting, o.late)}</TD><TD className="tabular-nums">{o.oldest_days !== null ? `${o.oldest_days} d` : "—"}</TD><TD className="tabular-nums">{o.returned}</TD><TD className="tabular-nums">{o.avg_turnaround !== null ? `${o.avg_turnaround} d` : "—"}</TD></TR>))}</TBody></Table>)}
        </Card>
        <Card><CardHeader><CardTitle>By hospital employee who forwarded</CardTitle><CardDescription>Who to ask about each waiting document.</CardDescription></CardHeader>
          {dash.people.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">Nothing is waiting.</p> : (
            <Table className="min-w-[380px]"><THead><TR><TH>Employee</TH><TH>Waiting</TH><TH>Late</TH></TR></THead><TBody>{dash.people.map((p) => (
              <TR key={p.id}><TD className="font-medium"><Link className="text-primary hover:underline" href={`/aging-monitor?by=${p.id}`}>{p.full_name}</Link></TD><TD className="tabular-nums">{p.awaiting}</TD><TD className="tabular-nums">{p.late || "—"}</TD></TR>))}</TBody></Table>)}
        </Card>
      </div>

      {dash.not_forwarded_count > 0 && (
        <Card className="mt-6"><CardHeader><div className="flex items-center gap-2"><Inbox className="size-4 text-muted-foreground" aria-hidden="true" /><CardTitle>Recorded but not yet forwarded: {dash.not_forwarded_count}</CardTitle></div>
          <CardDescription>These are not aging at the Provincial Government yet, so they raise no alerts. Oldest first (days since the hospital received them).</CardDescription></CardHeader>
          <CardContent><ul className="divide-y">{dash.not_forwarded_oldest.map((d) => (<li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm"><Link className="min-w-0 truncate text-primary hover:underline" href={`/documents/${d.id}`}>{d.tracking_number} — {d.title}</Link><span className="shrink-0 text-xs text-muted-foreground">{d.total_age} days</span></li>))}</ul></CardContent></Card>
      )}

      <Card className="mt-6">
        <CardHeader><div className="flex items-center gap-2"><Hourglass className="size-4 text-primary" aria-hidden="true" /><CardTitle>Documents waiting at the Provincial Government</CardTitle></div></CardHeader>
        <form className="grid gap-3 border-y p-4 sm:grid-cols-2 lg:grid-cols-4" role="search">
          <div><label htmlFor="office" className="sr-only">Provincial office</label><Select id="office" name="office" defaultValue={office}><option value="">Any Provincial office</option>{[...offices.values()].sort().map((o) => <option key={o} value={o}>{o}</option>)}</Select></div>
          <div><label htmlFor="by" className="sr-only">Forwarded by</label><Select id="by" name="by" defaultValue={by}><option value="">Any employee</option>{[...new Set(opts.map((o) => o.forwarded_by).filter((x): x is string => !!x))].map((id) => <option key={id} value={id}>{people.get(id) ?? "Unknown user"}</option>)}</Select></div>
          <div><label htmlFor="cat" className="sr-only">Aging category</label><Select id="cat" name="cat" defaultValue={cat}><option value="">Any aging category</option>{dash.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select></div>
          <div><label htmlFor="status" className="sr-only">Status</label><Select id="status" name="status" defaultValue={status}><option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{trailLabel(s)}</option>)}</Select></div>
          <div><label htmlFor="priority" className="sr-only">Priority</label><Select id="priority" name="priority" defaultValue={priority}><option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select></div>
          <div><label htmlFor="from" className="sr-only">Forwarded from</label><Input id="from" name="from" type="date" defaultValue={from} aria-label="Forwarded from" /></div>
          <div><label htmlFor="to" className="sr-only">Forwarded to</label><Input id="to" name="to" type="date" defaultValue={to} aria-label="Forwarded to" /></div>
          <div className="flex gap-2"><label htmlFor="sort" className="sr-only">Sort by</label><Select id="sort" name="sort" defaultValue={sort}><option value="outstanding">Days outstanding</option><option value="forwarded">Date forwarded</option><option value="stage">Time in current stage</option><option value="activity">Last action</option><option value="tracking">Tracking no.</option><option value="title">Title</option></Select>
            <label htmlFor="dir" className="sr-only">Order</label><Select id="dir" name="dir" defaultValue={dir}><option value="desc">High → low</option><option value="asc">Low → high</option></Select></div>
          <Button type="submit" variant="secondary" className="sm:col-span-2 lg:col-span-4"><Search /> Apply filters</Button>
        </form>
        {tableRes.error ? <p role="alert" className="p-6 text-sm text-destructive">Could not load documents: {tableRes.error.message}</p> : rows.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-muted-foreground">{filtered ? "No waiting documents match these filters." : "Nothing is waiting at the Provincial Government."}</p>
        ) : (
          <Table className="min-w-[1180px]">
            <THead><TR><TH>Tracking no.</TH><TH>Document</TH><TH>Provincial office</TH><TH>Forwarded by</TH><TH>Forwarded</TH><TH>Last action</TH><TH>Status</TH><TH>Days outstanding</TH><TH>Total age</TH><TH>In this stage</TH><TH>Category</TH><TH>Priority</TH><TH><span className="sr-only">Action</span></TH></TR></THead>
            <TBody>{rows.map((r) => (
              <TR key={r.id}>
                <TD className="whitespace-nowrap font-medium">{r.tracking_number}</TD>
                <TD className="max-w-56"><span className="block truncate font-medium" title={r.title}>{r.title}</span>{r.reference_number && <span className="block text-xs text-muted-foreground">Ref. {r.reference_number}</span>}{r.open_issues > 0 && <span className="block text-xs font-medium text-orange-800">{r.open_issues} open problem{r.open_issues === 1 ? "" : "s"}</span>}</TD>
                <TD>{r.province_office ?? "—"}{r.provincial_contact && <span className="block text-xs text-muted-foreground">Attn: {r.provincial_contact}</span>}</TD>
                <TD>{r.forwarded_by ? people.get(r.forwarded_by) ?? "—" : "—"}</TD>
                <TD className="whitespace-nowrap text-muted-foreground">{r.date_forwarded}</TD>
                <TD className="text-xs">{r.last_action ?? "—"}<span className="block text-muted-foreground">{formatDateTime(r.last_action_at, org.timezone)}</span></TD>
                <TD><StatusBadge status={r.status} label={trailLabel(r.status)} /></TD>
                <TD className="font-semibold tabular-nums">{r.outstanding_days} d</TD><TD className="tabular-nums text-muted-foreground">{r.total_age} d</TD><TD className="tabular-nums text-muted-foreground">{r.stage_age} d</TD>
                <TD><AgingBadge label={r.category_label} color={r.category_color} /></TD>
                <TD><PriorityBadge priority={r.priority} /></TD>
                <TD><Button asChild size="sm" variant="outline"><Link href={`/documents/${r.id}`}>Open</Link></Button></TD>
              </TR>))}</TBody>
          </Table>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={tableRes.count ?? 0} basePath="/aging-monitor" params={params} />
      </Card>
    </>
  );
}
