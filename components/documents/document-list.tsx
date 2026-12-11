import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Pagination } from "@/components/ui/pagination";
import { DocumentsTable, DOC_COLUMNS, type DocRow } from "./documents-table";
import { createClient } from "@/lib/supabase/server";
import { getOrgSettings } from "@/lib/settings";
import { loadDepartments, loadNames, loadTypes } from "@/lib/documents/lookups";
import { parsePage, sanitizeSearch } from "@/lib/validations/common";
import { PRIORITIES, STATUSES } from "@/lib/documents/constants";
import type { SessionUser } from "@/types";

const PAGE_SIZE = 20;
const UUID = /^[0-9a-f-]{36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SORTS: Record<string, string> = { received: "date_received", tracking: "tracking_number", title: "title", status: "status", priority: "priority", activity: "last_action_at" };

/**
 * Searchable, filterable, sortable, paginated list. Every row comes through RLS, so a user only
 * ever receives documents they are authorized to access — search cannot widen that.
 */
export async function DocumentList({
  basePath, sp, user, direction,
}: { basePath: string; sp: Record<string, string | undefined>; user: SessionUser; direction?: "incoming" | "outgoing" }) {
  const q = sanitizeSearch(sp.q);
  const status = (STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status! : "";
  const priority = (PRIORITIES as readonly string[]).includes(sp.priority ?? "") ? sp.priority! : "";
  const type = UUID.test(sp.type ?? "") ? sp.type! : "";
  const dept = UUID.test(sp.dept ?? "") ? sp.dept! : "";
  const assignee = sp.assignee === "me" || sp.assignee === "none" ? sp.assignee : "";
  const scope = sp.scope === "active" || sp.scope === "closed" ? sp.scope : "all";
  const from = DATE.test(sp.from ?? "") ? sp.from! : "";
  const to = DATE.test(sp.to ?? "") ? sp.to! : "";
  const sort = SORTS[sp.sort ?? ""] ? sp.sort! : "received";
  const dir = sp.dir === "asc" ? "asc" : "desc";
  const page = parsePage(sp.page);

  const supabase = await createClient();
  const org = await getOrgSettings();
  let query = supabase.from("documents").select(DOC_COLUMNS, { count: "exact" })
    .order(SORTS[sort], { ascending: dir === "asc" }).order("tracking_number", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (direction) query = query.eq("direction", direction);
  if (q) query = query.or(["tracking_number", "title", "subject", "reference_number", "sender", "recipient"].map((c) => `${c}.ilike.%${q}%`).join(","));
  if (status) query = query.eq("status", status);
  if (priority) query = query.eq("priority", priority);
  if (type) query = query.eq("document_type_id", type);
  if (dept) query = query.eq("current_department_id", dept);
  if (assignee === "me") query = query.eq("current_assignee_id", user.id);
  if (assignee === "none") query = query.is("current_assignee_id", null);
  if (scope !== "all") query = query.eq("is_active", scope === "active");
  if (from) query = query.gte("date_received", `${from}T00:00:00Z`);
  if (to) query = query.lte("date_received", `${to}T23:59:59Z`);

  const [{ data, count, error }, depts, types] = await Promise.all([query, loadDepartments(supabase), loadTypes(supabase)]);
  const rows = (data ?? []) as unknown as DocRow[];
  const names = await loadNames(supabase, rows.map((r) => r.current_assignee_id));

  const params = { q, status, priority, type, dept, assignee, scope: scope === "all" ? "" : scope, from, to, sort: sort === "received" ? "" : sort, dir: dir === "desc" ? "" : dir };

  return (
    <Card>
      <form className="grid gap-3 border-b p-4 sm:grid-cols-2 lg:grid-cols-4" role="search">
        <div className="relative sm:col-span-2 lg:col-span-4">
          <label htmlFor="q" className="sr-only">Search documents</label>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="q" name="q" defaultValue={q} placeholder="Tracking number, title, subject, reference no., sender or recipient" className="pl-9" />
        </div>
        <div><label htmlFor="status" className="sr-only">Status</label><Select id="status" name="status" defaultValue={status}><option value="">Any status</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</Select></div>
        <div><label htmlFor="priority" className="sr-only">Priority</label><Select id="priority" name="priority" defaultValue={priority}><option value="">Any priority</option>{PRIORITIES.map((s) => <option key={s}>{s}</option>)}</Select></div>
        <div><label htmlFor="type" className="sr-only">Category</label><Select id="type" name="type" defaultValue={type}><option value="">Any category</option>{[...types].map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Select></div>
        <div><label htmlFor="dept" className="sr-only">Department</label><Select id="dept" name="dept" defaultValue={dept}><option value="">Any department</option>{[...depts.values()].map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></div>
        <div><label htmlFor="assignee" className="sr-only">Assigned to</label><Select id="assignee" name="assignee" defaultValue={assignee}><option value="">Anyone</option><option value="me">Assigned to me</option><option value="none">Unassigned</option></Select></div>
        <div><label htmlFor="scope" className="sr-only">Open or closed</label><Select id="scope" name="scope" defaultValue={scope}><option value="all">Open and closed</option><option value="active">Open only</option><option value="closed">Closed only</option></Select></div>
        <div><label htmlFor="from" className="sr-only">Received from</label><Input id="from" name="from" type="date" defaultValue={from} aria-label="Received from" /></div>
        <div><label htmlFor="to" className="sr-only">Received to</label><Input id="to" name="to" type="date" defaultValue={to} aria-label="Received to" /></div>
        <div><label htmlFor="sort" className="sr-only">Sort by</label>
          <Select id="sort" name="sort" defaultValue={sort}><option value="received">Sort: date received</option><option value="activity">Sort: last activity</option><option value="tracking">Sort: tracking no.</option><option value="title">Sort: title</option><option value="status">Sort: status</option><option value="priority">Sort: priority</option></Select></div>
        <div><label htmlFor="dir" className="sr-only">Direction</label><Select id="dir" name="dir" defaultValue={dir}><option value="desc">Newest / Z–A first</option><option value="asc">Oldest / A–Z first</option></Select></div>
        <Button type="submit" variant="secondary" className="sm:col-span-2 lg:col-span-1">Apply filters</Button>
      </form>
      {error ? <p role="alert" className="p-6 text-sm text-destructive">Could not load documents: {error.message}</p> : (
        <DocumentsTable rows={rows} lookups={{ depts, types, names, timezone: org.timezone }}
          emptyTitle={q || status || priority || type || dept || assignee || from || to ? "No documents match your search" : "No documents yet"}
          emptyHint={q || status ? "Try removing a filter. You only see documents you are authorized to access." : undefined} />
      )}
      <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath={basePath} params={params} />
    </Card>
  );
}
