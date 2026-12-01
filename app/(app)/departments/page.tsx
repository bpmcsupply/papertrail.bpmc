import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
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

export const metadata: Metadata = { title: "Departments" };
const PAGE_SIZE = 15;

type Row = {
  id: string; name: string; code: string; is_active: boolean;
  head: { full_name: string } | null; members: { count: number }[];
};

export default async function DepartmentsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const user = await requirePermission("departments.view", "departments.manage");
  const sp = await searchParams;
  const q = sanitizeSearch(sp.q);
  const status = sp.status === "active" || sp.status === "inactive" ? sp.status : "";
  const page = parsePage(sp.page);

  const supabase = await createClient();
  let query = supabase
    .from("departments")
    .select("id, name, code, is_active, head:profiles!departments_head_id_fkey(full_name), members:user_departments(count)", { count: "exact" })
    .order("name")
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) query = query.or(`name.ilike.%${q}%,code.ilike.%${q}%`);
  if (status) query = query.eq("is_active", status === "active");

  const { data, count, error } = await query;
  const rows = (data ?? []) as unknown as Row[];

  return (
    <>
      <PageHeader
        title="Departments"
        description="Departments appear automatically in user management, routing, reports and monitoring."
        actions={can(user, "departments.manage") ? <Button asChild><Link href="/departments/new"><Plus /> New department</Link></Button> : undefined}
      />
      <Card>
        <form className="flex flex-col gap-3 border-b p-4 sm:flex-row" role="search">
          <div className="relative flex-1">
            <label htmlFor="q" className="sr-only">Search departments</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="q" name="q" defaultValue={q} placeholder="Search by name or code" className="pl-9" />
          </div>
          <label htmlFor="status" className="sr-only">Status</label>
          <Select id="status" name="status" defaultValue={status} className="sm:w-44">
            <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </Select>
          <Button type="submit" variant="secondary">Apply</Button>
        </form>

        {error ? (
          <p role="alert" className="p-6 text-sm text-destructive">Could not load departments: {error.message}</p>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            <Building2 className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm font-medium">{q || status ? "No departments match your filters" : "No departments yet"}</p>
            {!q && !status && can(user, "departments.manage") && <p className="text-sm text-muted-foreground">Create the first department to start assigning staff.</p>}
          </div>
        ) : (
          <Table>
            <THead><TR><TH>Department</TH><TH>Code</TH><TH>Head</TH><TH>Members</TH><TH>Status</TH></TR></THead>
            <TBody>
              {rows.map((d) => (
                <TR key={d.id}>
                  <TD><Link href={`/departments/${d.id}`} className="font-medium text-primary hover:underline">{d.name}</Link></TD>
                  <TD>{d.code}</TD>
                  <TD>{d.head?.full_name ?? <span className="text-muted-foreground">Not assigned</span>}</TD>
                  <TD className="tabular-nums">{d.members?.[0]?.count ?? 0}</TD>
                  <TD><Badge variant={d.is_active ? "accent" : "secondary"}>{d.is_active ? "Active" : "Inactive"}</Badge></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/departments" params={{ q, status }} />
      </Card>
    </>
  );
}
