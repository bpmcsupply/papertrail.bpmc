import type { Metadata } from "next";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Pagination } from "@/components/ui/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { formatDateTimeExact, getOrgSettings } from "@/lib/settings";
import { applyAuditFilters, jsonText, parseAuditFilters } from "@/lib/audit/query";

export const metadata: Metadata = { title: MODULES["audit-trail"].title };
const PAGE_SIZE = 50;
type Row = {
  id: string; seq: number; user_name: string | null; user_role: string | null; department_name: string | null; action: string; module: string;
  record_id: string | null; previous_values: unknown; new_values: unknown; details: unknown; ip_address: string | null; created_at: string;
};

export default async function AuditTrailPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(...MODULES["audit-trail"].anyOf);
  const sp = await searchParams;
  const f = parseAuditFilters(sp);
  const page = Math.max(1, Math.min(10000, parseInt(sp.page ?? "1", 10) || 1));
  const org = await getOrgSettings();
  const supabase = await createClient();

  // RLS decides what this person may see: everything (audit.view_all) or only their departments (audit.view_department).
  const [list, mods, depts] = await Promise.all([
    applyAuditFilters(supabase.from("audit_logs").select("id, seq, user_name, user_role, department_name, action, module, record_id, previous_values, new_values, details, ip_address, created_at", { count: "exact" }), f, org.timezone)
      .order("seq", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    supabase.from("audit_logs").select("module").order("module").limit(1000),
    supabase.from("departments").select("id, name").order("name"),
  ]);
  if (list.error && isSetupError(list.error.code)) return (<><PageHeader title="Audit Trail" /><SetupNotice code={list.error.code} /></>);
  if (list.error) throw new Error(`Audit trail could not be loaded (${list.error.code ?? "error"}).`);

  const rows = (list.data ?? []) as Row[];
  const moduleOptions = [...new Set(((mods.data ?? []) as { module: string }[]).map((m) => m.module))];
  if (f.module && !moduleOptions.includes(f.module)) moduleOptions.push(f.module);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
  const canExport = can(user, "audit.export");

  return (
    <>
      <PageHeader title="Audit Trail" description="An append-only record of who did what and when. Entries cannot be edited or deleted by anyone in the application."
        actions={canExport ? <Button asChild variant="outline"><a href={`/api/audit-trail/export${qs ? `?${qs}` : ""}`}><Download /> Download CSV</a></Button> : undefined} />
      <Card className="mb-4 p-4">
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Filter the audit trail">
          <div><label htmlFor="from" className="mb-1 block text-sm font-medium">From</label><Input id="from" type="date" name="from" defaultValue={f.from} /></div>
          <div><label htmlFor="to" className="mb-1 block text-sm font-medium">To</label><Input id="to" type="date" name="to" defaultValue={f.to} /></div>
          <div><label htmlFor="module" className="mb-1 block text-sm font-medium">Module</label>
            <Select id="module" name="module" defaultValue={f.module ?? ""}><option value="">All modules</option>{moduleOptions.map((m) => <option key={m} value={m}>{m}</option>)}</Select></div>
          <div><label htmlFor="department" className="mb-1 block text-sm font-medium">Department</label>
            <Select id="department" name="department" defaultValue={f.department ?? ""}><option value="">All departments</option>{((depts.data ?? []) as { id: string; name: string }[]).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></div>
          <div><label htmlFor="action" className="mb-1 block text-sm font-medium">Action contains</label><Input id="action" name="action" defaultValue={f.action} placeholder="e.g. login, deleted" /></div>
          <div><label htmlFor="user" className="mb-1 block text-sm font-medium">Person</label><Input id="user" name="user" defaultValue={f.user} placeholder="Name" /></div>
          <div><label htmlFor="record" className="mb-1 block text-sm font-medium">Record ID</label><Input id="record" name="record" defaultValue={f.record} /></div>
          <div className="flex items-end gap-2"><Button type="submit" variant="secondary">Apply</Button><Button asChild variant="ghost"><a href="/audit-trail">Clear</a></Button></div>
        </form>
      </Card>
      <Card>
        <Table>
          <THead><TR><TH>When</TH><TH>Who</TH><TH>Action</TH><TH>Module</TH><TH>Record</TH><TH>Details</TH></TR></THead>
          <TBody>
            {rows.length === 0 && <TR><TD colSpan={6} className="py-10 text-center text-muted-foreground">No audit entries match these filters.</TD></TR>}
            {rows.map((r) => (
              <TR key={r.id}>
                <TD className="whitespace-nowrap text-muted-foreground">{formatDateTimeExact(r.created_at, org.timezone)}</TD>
                <TD><div className="font-medium">{r.user_name ?? "System"}</div><div className="text-xs text-muted-foreground">{[r.user_role, r.department_name].filter(Boolean).join(" · ")}</div></TD>
                <TD className="font-mono text-xs">{r.action}</TD>
                <TD>{r.module}</TD>
                <TD className="max-w-40 break-all font-mono text-xs">{r.record_id ?? "—"}</TD>
                <TD>
                  <details className="text-xs">
                    <summary className="cursor-pointer text-primary">View</summary>
                    <dl className="mt-2 space-y-2">
                      {r.previous_values != null && <div><dt className="font-semibold">Before</dt><dd><pre className="max-w-md overflow-x-auto whitespace-pre-wrap rounded bg-muted p-2">{jsonText(r.previous_values)}</pre></dd></div>}
                      {r.new_values != null && <div><dt className="font-semibold">After</dt><dd><pre className="max-w-md overflow-x-auto whitespace-pre-wrap rounded bg-muted p-2">{jsonText(r.new_values)}</pre></dd></div>}
                      {r.details != null && <div><dt className="font-semibold">Details</dt><dd><pre className="max-w-md overflow-x-auto whitespace-pre-wrap rounded bg-muted p-2">{jsonText(r.details)}</pre></dd></div>}
                      <div><dt className="font-semibold">Audit ID / IP address</dt><dd className="font-mono">{r.id} · {r.ip_address ?? "not recorded"}</dd></div>
                    </dl>
                  </details>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
        <Pagination page={page} pageSize={PAGE_SIZE} total={list.count ?? 0} basePath="/audit-trail" params={f as Record<string, string | undefined>} />
      </Card>
    </>
  );
}
