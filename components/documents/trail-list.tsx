import Link from "next/link";
import { FileX2, Search, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Pagination } from "@/components/ui/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "./status-badge";
import { SetupNotice, isSetupError } from "./setup-notice";
import { createClient } from "@/lib/supabase/server";
import { getOrgSettings } from "@/lib/settings";
import { TRAIL_COLUMNS, normalizeOffice, todayIn, trailLabel, type TrailRow } from "@/lib/documents/trail";
import { parsePage, sanitizeSearch } from "@/lib/validations/common";

const PAGE_SIZE = 20;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SORTS: Record<string, string> = { forwarded: "date_forwarded", outstanding: "days_outstanding", received: "date_received", tracking: "tracking_number", title: "title", activity: "last_action_at" };
const STATUS_OPTIONS = ["Registered", "Forwarded", "Under Review", "Pending", "Returned", "DONE", "Completed", "Archived"];

export type TrailPreset = "all" | "with_province" | "returned";

/**
 * The paper trail list. Every row comes through RLS, so a user only sees documents they are allowed to see.
 * `preset` narrows the Outgoing (still with the Province) and Incoming (returned) pages.
 */
export async function TrailList({ basePath, sp, preset = "all" }: { basePath: string; sp: Record<string, string | undefined>; preset?: TrailPreset }) {
  const q = sanitizeSearch(sp.q);
  const status = STATUS_OPTIONS.includes(sp.status ?? "") ? sp.status! : "";
  const office = (sp.office ?? "").slice(0, 200);
  const from = DATE.test(sp.from ?? "") ? sp.from! : "";
  const to = DATE.test(sp.to ?? "") ? sp.to! : "";
  const problems = sp.problems === "open" ? "open" : "";
  const sort = SORTS[sp.sort ?? ""] ? sp.sort! : preset === "with_province" ? "outstanding" : "forwarded";
  const dir = sp.dir === "asc" ? "asc" : sp.dir === "desc" ? "desc" : sort === "title" || sort === "tracking" ? "asc" : "desc";
  const page = parsePage(sp.page);

  const supabase = await createClient();
  const org = await getOrgSettings();

  let query = supabase.from("paper_trail_v").select(TRAIL_COLUMNS, { count: "exact" })
    .order(SORTS[sort], { ascending: dir === "asc", nullsFirst: false }).order("tracking_number", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (preset === "with_province") query = query.not("date_forwarded", "is", null).is("date_returned", null).eq("is_active", true);
  if (preset === "returned") query = query.not("date_returned", "is", null);
  if (q) query = query.or(["tracking_number", "title", "reference_number", "province_office", "provincial_contact", "description"].map((c) => `${c}.ilike.%${q}%`).join(","));
  if (status) query = query.eq("status", status);
  if (office) query = query.ilike("province_office", office.replace(/[%_,()]/g, " ").trim());
  if (from) query = query.gte("date_forwarded", from);
  if (to) query = query.lte("date_forwarded", to);
  if (problems) query = query.gt("open_issues", 0);

  const [{ data, count, error }, officeRows] = await Promise.all([query, supabase.from("paper_trail_v").select("province_office").not("province_office", "is", null).limit(1000)]);
  if (error && isSetupError(error.code)) return <SetupNotice code={error.code} />;

  const rows = (data ?? []) as unknown as TrailRow[];
  const seen = new Map<string, string>();
  for (const r of (officeRows.data ?? []) as { province_office: string }[]) { const k = normalizeOffice(r.province_office); if (k && !seen.has(k)) seen.set(k, r.province_office.trim()); }
  const offices = [...seen.values()].sort((a, b) => a.localeCompare(b));
  const today = todayIn(org.timezone);
  const filtered = !!(q || status || office || from || to || problems);
  const params = { q, status, office, from, to, problems, sort: sort === (preset === "with_province" ? "outstanding" : "forwarded") ? "" : sort, dir: sp.dir === "asc" || sp.dir === "desc" ? sp.dir : "" };

  return (
    <Card>
      <form className="grid gap-3 border-b p-4 sm:grid-cols-2 lg:grid-cols-4" role="search">
        <div className="relative sm:col-span-2 lg:col-span-4">
          <label htmlFor="q" className="sr-only">Search documents</label>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="q" name="q" defaultValue={q} placeholder="Title, reference number, tracking number, office or receiving person" className="pl-9" />
        </div>
        <div><label htmlFor="status" className="sr-only">Status</label><Select id="status" name="status" defaultValue={status}><option value="">Any status</option>{STATUS_OPTIONS.map((s) => <option key={s} value={s}>{trailLabel(s)}</option>)}</Select></div>
        <div><label htmlFor="office" className="sr-only">Provincial office</label><Select id="office" name="office" defaultValue={office}><option value="">Any Provincial office</option>{offices.map((o) => <option key={o} value={o}>{o}</option>)}</Select></div>
        <div><label htmlFor="from" className="sr-only">Forwarded from</label><Input id="from" name="from" type="date" defaultValue={from} aria-label="Forwarded from" /></div>
        <div><label htmlFor="to" className="sr-only">Forwarded to</label><Input id="to" name="to" type="date" defaultValue={to} aria-label="Forwarded to" /></div>
        <div><label htmlFor="problems" className="sr-only">Problems</label><Select id="problems" name="problems" defaultValue={problems}><option value="">With or without problems</option><option value="open">Has an open problem</option></Select></div>
        <div><label htmlFor="sort" className="sr-only">Sort by</label>
          <Select id="sort" name="sort" defaultValue={sort}><option value="forwarded">Sort: date forwarded</option><option value="outstanding">Sort: days outstanding</option><option value="received">Sort: date received</option><option value="activity">Sort: last activity</option><option value="tracking">Sort: tracking no.</option><option value="title">Sort: title</option></Select></div>
        <div><label htmlFor="dir" className="sr-only">Order</label><Select id="dir" name="dir" defaultValue={dir}><option value="desc">Newest / longest first</option><option value="asc">Oldest / shortest first</option></Select></div>
        <Button type="submit" variant="secondary">Apply</Button>
      </form>

      {error ? <p role="alert" className="p-6 text-sm text-destructive">Could not load documents: {error.message}</p> : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-14 text-center">
          <FileX2 className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-medium">{filtered ? "No documents match your search" : preset === "with_province" ? "Nothing is waiting at the Provincial Government" : preset === "returned" ? "No documents have been returned yet" : "No documents recorded yet"}</p>
          {!filtered && preset === "all" && <p className="text-sm text-muted-foreground">Record the first document to start its paper trail.</p>}
        </div>
      ) : (
        <Table className="min-w-[980px]">
          <THead><TR><TH>Tracking no.</TH><TH>Document</TH><TH>Provincial Government office</TH><TH>Forwarded</TH><TH>Returned / outstanding</TH><TH>Status</TH><TH>Problems</TH></TR></THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id}>
                <TD className="whitespace-nowrap font-medium"><Link href={`/documents/${r.id}`} className="text-primary hover:underline">{r.tracking_number}</Link></TD>
                <TD className="max-w-72"><span className="block truncate font-medium" title={r.title}>{r.title}</span>{r.reference_number && <span className="block text-xs text-muted-foreground">Ref. {r.reference_number}</span>}</TD>
                <TD>{r.province_office ?? <span className="text-muted-foreground">—</span>}{r.provincial_contact && <span className="block text-xs text-muted-foreground">Attn: {r.provincial_contact}</span>}</TD>
                <TD className="whitespace-nowrap text-muted-foreground">{r.date_forwarded ?? "Not yet"}</TD>
                <TD className="whitespace-nowrap">
                  {r.date_returned ? <>{r.date_returned}<span className="block text-xs text-muted-foreground">after {r.turnaround_days} day{r.turnaround_days === 1 ? "" : "s"}</span></>
                    : r.days_outstanding !== null ? <span className="font-medium">{r.days_outstanding} day{r.days_outstanding === 1 ? "" : "s"} outstanding</span> : <span className="text-muted-foreground">—</span>}
                </TD>
                <TD><StatusBadge status={r.status} label={trailLabel(r.status)} /></TD>
                <TD>{r.open_issues > 0 ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-orange-800"><TriangleAlert className="size-3.5" aria-hidden="true" />{r.open_issues} open{r.next_follow_up ? <span className={r.next_follow_up <= today ? "text-destructive" : ""}> · by {r.next_follow_up}</span> : null}</span>
                ) : <span className="text-muted-foreground">—</span>}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath={basePath} params={params} />
    </Card>
  );
}
