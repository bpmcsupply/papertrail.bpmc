import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search, Users } from "lucide-react";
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
import { formatDateTime, getOrgSettings } from "@/lib/settings";
import { parsePage, sanitizeSearch } from "@/lib/validations/common";

export const metadata: Metadata = { title: "User management" };
const PAGE_SIZE = 20;
const UUID = /^[0-9a-f-]{36}$/i;

type Row = {
  id: string; full_name: string; email: string; employee_id: string | null; position_title: string | null;
  is_active: boolean; last_login_at: string | null; role: { name: string } | null;
  user_departments: { is_primary: boolean; department: { name: string } | null }[];
};

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission("users.view", "users.view_all", "users.manage");
  const sp = await searchParams;
  const q = sanitizeSearch(sp.q);
  const role = UUID.test(sp.role ?? "") ? sp.role! : "";
  const dept = UUID.test(sp.dept ?? "") ? sp.dept! : "";
  const status = sp.status === "active" || sp.status === "inactive" ? sp.status : "";
  const page = parsePage(sp.page);
  const org = await getOrgSettings();

  const supabase = await createClient();
  const select =
    "id, full_name, email, employee_id, position_title, is_active, last_login_at, " +
    "role:roles!profiles_role_id_fkey(name), " +
    "user_departments!user_departments_user_id_fkey(is_primary, department:departments(name))" +
    (dept ? ", dept_filter:user_departments!user_departments_user_id_fkey!inner(department_id)" : "");

  let query = supabase.from("profiles").select(select, { count: "exact" }).order("full_name").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) query = query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,username.ilike.%${q}%,employee_id.ilike.%${q}%`);
  if (role) query = query.eq("role_id", role);
  if (dept) query = query.eq("dept_filter.department_id", dept);
  if (status) query = query.eq("is_active", status === "active");

  const [{ data, count, error }, rolesRes, deptsRes] = await Promise.all([
    query,
    supabase.from("roles").select("id, name").order("name"),
    supabase.from("departments").select("id, name").order("name"),
  ]);
  const rows = (data ?? []) as unknown as Row[];

  return (
    <>
      <PageHeader
        title="User management"
        description="Directory of the people you are allowed to see."
        actions={can(user, "users.manage") ? <Button asChild><Link href="/users/new"><Plus /> New user</Link></Button> : undefined}
      />
      <Card>
        <form className="grid gap-3 border-b p-4 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_12rem_10rem_auto]" role="search">
          <div className="relative">
            <label htmlFor="q" className="sr-only">Search users</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="q" name="q" defaultValue={q} placeholder="Name, email, username, employee ID" className="pl-9" />
          </div>
          <div><label htmlFor="role" className="sr-only">Role</label>
            <Select id="role" name="role" defaultValue={role}><option value="">All roles</option>
              {(rolesRes.data ?? []).map((r: { id: string; name: string }) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></div>
          <div><label htmlFor="dept" className="sr-only">Department</label>
            <Select id="dept" name="dept" defaultValue={dept}><option value="">All departments</option>
              {(deptsRes.data ?? []).map((d: { id: string; name: string }) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></div>
          <div><label htmlFor="status" className="sr-only">Status</label>
            <Select id="status" name="status" defaultValue={status}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></Select></div>
          <Button type="submit" variant="secondary">Apply</Button>
        </form>

        {error ? (
          <p role="alert" className="p-6 text-sm text-destructive">Could not load users: {error.message}</p>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            <Users className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm font-medium">{q || role || dept || status ? "No users match your filters" : "No users to show"}</p>
          </div>
        ) : (
          <Table className="min-w-[760px]">
            <THead><TR><TH>User</TH><TH>Employee ID</TH><TH>Role</TH><TH>Departments</TH><TH>Status</TH><TH>Last login</TH></TR></THead>
            <TBody>
              {rows.map((u) => (
                <TR key={u.id}>
                  <TD>
                    <Link href={`/users/${u.id}`} className="font-medium text-primary hover:underline">{u.full_name || u.email}</Link>
                    <span className="block text-xs text-muted-foreground">{u.email}</span>
                  </TD>
                  <TD>{u.employee_id ?? "—"}</TD>
                  <TD>{u.role?.name ?? <span className="text-muted-foreground">No role</span>}</TD>
                  <TD className="max-w-56">{u.user_departments?.map((d) => d.department?.name).filter(Boolean).join(", ") || <span className="text-muted-foreground">None</span>}</TD>
                  <TD><Badge variant={u.is_active ? "accent" : "secondary"}>{u.is_active ? "Active" : "Inactive"}</Badge></TD>
                  <TD className="whitespace-nowrap text-muted-foreground">{u.last_login_at ? formatDateTime(u.last_login_at, org.timezone) : "Never"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/users" params={{ q, role, dept, status }} />
      </Card>
    </>
  );
}
