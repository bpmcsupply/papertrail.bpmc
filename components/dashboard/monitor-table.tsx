import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Eye, X } from "lucide-react";
import { AgingBadge } from "@/components/aging/aging-badge";
import { StatusBadge } from "@/components/documents/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { STATUSES } from "@/lib/documents/constants";
import { trailLabel } from "@/lib/documents/trail";
import { GROUP_INFO } from "@/lib/dashboard/groups";
import { monitorQuery, PAGE_SIZE, type MonitorParams, type SortKey } from "@/lib/dashboard/monitor";
import type { Dept, MonitorRow } from "@/lib/dashboard/load";
import { formatDateTime } from "@/lib/settings";

const href = (p: MonitorParams, over: Partial<Record<keyof MonitorParams, string | number>> = {}) => { const q = monitorQuery(p, over); return `/dashboard${q ? `?${q}` : ""}#monitor`; };
const day = (v: string | null) => (v ? new Date(`${v.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "Not yet forwarded");

function Sort({ p, k, children }: { p: MonitorParams; k: SortKey; children: React.ReactNode }) {
  const active = p.sort === k;
  const next = active && p.dir === "asc" ? "desc" : "asc";
  return (
    <Link href={href(p, { sort: k, dir: active ? next : k === "tracking" || k === "title" ? "asc" : "desc", page: 1 })} className="inline-flex items-center gap-1 hover:underline" aria-label={`Sort by ${String(children)}`}>
      {children}{active && (p.dir === "asc" ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />)}
    </Link>
  );
}

export function MonitorTable({ p, rows, total, depts, tz, error }: { p: MonitorParams; rows: MonitorRow[]; total: number; depts: Dept[]; tz: string; error: string | null }) {
  const names = new Map(depts.map((d) => [d.id, d.name]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = !!(p.q || p.dept || p.status || p.from || p.to || p.group);
  const cls = buttonVariants({ variant: "outline", size: "sm" });
  return (
    <Card id="monitor" className="scroll-mt-20 overflow-hidden">
      <div className="space-y-3 border-b p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Document monitoring</h2>
          {p.group && <Link href={href({ ...p, group: "" }, { page: 1 })} className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary hover:bg-primary/20">Showing: {GROUP_INFO[p.group].label} <X className="size-3" aria-hidden="true" /><span className="sr-only">Remove this filter</span></Link>}
        </div>
        <form action="/dashboard#monitor" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6" aria-label="Filter documents">
          {p.group && <input type="hidden" name="group" value={p.group} />}
          {p.sort !== "updated" && <><input type="hidden" name="sort" value={p.sort} /><input type="hidden" name="dir" value={p.dir} /></>}
          <div className="lg:col-span-2"><label htmlFor="m-q" className="mb-1 block text-xs font-medium text-muted-foreground">Search</label><Input id="m-q" name="q" defaultValue={p.q} placeholder="Tracking number or title" /></div>
          <div><label htmlFor="m-dept" className="mb-1 block text-xs font-medium text-muted-foreground">Department</label><Select id="m-dept" name="dept" defaultValue={p.dept}><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></div>
          <div><label htmlFor="m-status" className="mb-1 block text-xs font-medium text-muted-foreground">Status</label><Select id="m-status" name="status" defaultValue={p.status}><option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{trailLabel(s)}</option>)}</Select></div>
          <div><label htmlFor="m-from" className="mb-1 block text-xs font-medium text-muted-foreground">Forwarded from</label><Input id="m-from" type="date" name="from" defaultValue={p.from} /></div>
          <div><label htmlFor="m-to" className="mb-1 block text-xs font-medium text-muted-foreground">Forwarded to</label><Input id="m-to" type="date" name="to" defaultValue={p.to} /></div>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-6"><Button type="submit" size="sm">Apply filters</Button>{filtered && <Link href="/dashboard#monitor" className={cls}>Clear</Link>}</div>
        </form>
      </div>

      {error ? (
        <p role="alert" className="p-6 text-sm text-destructive">The document list could not be loaded ({error}). Try again, or contact your administrator if it persists.</p>
      ) : (
        <>
          <Table>
            <THead><TR>
              <TH><Sort p={p} k="tracking">Tracking no.</Sort></TH><TH><Sort p={p} k="title">Title / subject</Sort></TH><TH>Originating department</TH>
              <TH><Sort p={p} k="forwarded">Date forwarded</Sort></TH><TH>Status</TH><TH><Sort p={p} k="updated">Last update</Sort></TH><TH><Sort p={p} k="age">Age</Sort></TH><TH className="text-right">Actions</TH>
            </TR></THead>
            <TBody>
              {rows.length === 0 && <TR><TD colSpan={8} className="py-12 text-center text-muted-foreground">{filtered ? "No documents match these filters." : "No documents yet. Register a document to see it here."}</TD></TR>}
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap font-mono text-xs">{r.tracking_number}</TD>
                  <TD className="max-w-64"><Link href={`/documents/${r.id}`} className="line-clamp-2 font-medium hover:underline">{r.title}</Link></TD>
                  <TD className="whitespace-nowrap">{r.originating_department_id ? names.get(r.originating_department_id) ?? "—" : "—"}</TD>
                  <TD className="whitespace-nowrap">{day(r.date_forwarded)}</TD>
                  <TD><StatusBadge status={r.status} /></TD>
                  <TD className="whitespace-nowrap text-xs"><span className="block">{formatDateTime(r.last_action_at, tz)}</span>{r.last_action && <span className="text-muted-foreground">{r.last_action}</span>}</TD>
                  <TD className="whitespace-nowrap">
                    {r.awaiting ? <span className="flex flex-col gap-1"><span className="tabular-nums">{r.outstanding_days ?? 0} days waiting</span><AgingBadge label={r.category_label} color={r.category_color} /></span>
                      : <span className="tabular-nums text-muted-foreground">{r.total_age ?? 0} days old</span>}
                  </TD>
                  <TD className="text-right"><Link href={`/documents/${r.id}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}><Eye /> View<span className="sr-only"> {r.tracking_number}</span></Link></TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <nav aria-label="Document list pages" className="flex flex-col items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:flex-row">
            <p className="text-muted-foreground">{total === 0 ? "No results" : `Showing ${(p.page - 1) * PAGE_SIZE + 1}–${Math.min(total, p.page * PAGE_SIZE)} of ${total.toLocaleString("en")}`}</p>
            <div className="flex items-center gap-2">
              {p.page > 1 ? <Link href={href(p, { page: p.page - 1 })} className={cls}><ChevronLeft /> Previous</Link> : <span className={cn(cls, "pointer-events-none opacity-50")} aria-disabled="true"><ChevronLeft /> Previous</span>}
              <span className="px-1 text-muted-foreground">Page {Math.min(p.page, pages)} of {pages}</span>
              {p.page < pages ? <Link href={href(p, { page: p.page + 1 })} className={cls}>Next <ChevronRight /></Link> : <span className={cn(cls, "pointer-events-none opacity-50")} aria-disabled="true">Next <ChevronRight /></span>}
            </div>
          </nav>
        </>
      )}
    </Card>
  );
}
