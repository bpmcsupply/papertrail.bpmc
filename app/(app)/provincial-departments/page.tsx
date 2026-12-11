import type { Metadata } from "next";
import Link from "next/link";
import { Landmark, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Pagination } from "@/components/ui/pagination";
import { can, requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { parsePage, sanitizeSearch } from "@/lib/validations/common";

export const metadata: Metadata = { title: "Provincial Departments" };
const PAGE_SIZE = 15;
type Row = { id: string; name: string; code: string | null; contact_person: string | null; contact_number: string | null; is_active: boolean };

export default async function ProvincialDepartmentsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const user = await requirePermission("provincial_departments.view", "provincial_departments.manage");
  const sp = await searchParams;
  const q = sanitizeSearch(sp.q);
  const status = sp.status === "active" || sp.status === "inactive" ? sp.status : "";
  const page = parsePage(sp.page);
  const manage = can(user, "provincial_departments.manage");

  const supabase = await createClient();
  let query = supabase.from("provincial_departments").select("id, name, code, contact_person, contact_number, is_active", { count: "exact" })
    .order("name").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) query = query.or(`name.ilike.%${q}%,code.ilike.%${q}%`);
  if (status) query = query.eq("is_active", status === "active");
  const { data, count, error } = await query;
  const rows = (data ?? []) as Row[];

  return (
    <>
      <PageHeader title="Provincial Departments" description="The Provincial Government departments and offices that papers are forwarded to. They appear as a dropdown when you record, forward or correct a paper."
        actions={manage ? <Button asChild><Link href="/provincial-departments/new"><Plus /> Add provincial department</Link></Button> : undefined} />
      {error && isSetupError(error.code) ? <SetupNotice code={error.code} what="20261201001300_provincial_departments.sql" /> : (
        <Card>
          <form className="flex flex-col gap-3 border-b p-4 sm:flex-row" role="search">
            <div className="relative flex-1">
              <label htmlFor="q" className="sr-only">Search provincial departments</label>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input id="q" name="q" defaultValue={q} placeholder="Search by name or code" className="pl-9" />
            </div>
            <label htmlFor="status" className="sr-only">Status</label>
            <Select id="status" name="status" defaultValue={status} className="sm:w-44"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></Select>
            <Button type="submit" variant="secondary">Apply</Button>
          </form>
          {error ? <p role="alert" className="p-6 text-sm text-destructive">Could not load the list: {error.message}</p> : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-14 text-center">
              <Landmark className="size-6 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm font-medium">{q || status ? "No provincial departments match your filters" : "No provincial departments yet"}</p>
              {!q && !status && manage && <p className="text-sm text-muted-foreground">Add the first one so it can be chosen when forwarding papers.</p>}
            </div>
          ) : (
            <Table>
              <THead><TR><TH>Department or office</TH><TH>Code</TH><TH>Contact</TH><TH>Status</TH></TR></THead>
              <TBody>{rows.map((d) => (
                <TR key={d.id}>
                  <TD><Link href={`/provincial-departments/${d.id}`} className="font-medium text-primary hover:underline">{d.name}</Link></TD>
                  <TD>{d.code ?? "—"}</TD>
                  <TD>{[d.contact_person, d.contact_number].filter(Boolean).join(" · ") || <span className="text-muted-foreground">—</span>}</TD>
                  <TD><Badge variant={d.is_active ? "accent" : "secondary"}>{d.is_active ? "Active" : "Inactive"}</Badge></TD>
                </TR>))}</TBody>
            </Table>
          )}
          <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/provincial-departments" params={{ q, status }} />
        </Card>
      )}
    </>
  );
}
