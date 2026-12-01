import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { UserForm } from "@/components/users/user-form";
import { UserActionButtons } from "@/components/users/user-actions";
import { OverridesEditor, type PermissionRow } from "@/components/users/overrides-editor";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Clock3, FileCheck2 } from "lucide-react";
import { can, canAny, requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, getOrgSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "User" };

type Profile = {
  id: string; full_name: string; username: string | null; email: string; employee_id: string | null;
  position_title: string | null; contact_number: string | null; is_active: boolean; last_login_at: string | null;
  created_at: string; role_id: string | null; role: { key: string; name: string } | null;
  user_departments: { is_primary: boolean; department_id: string }[];
};
type AuditRow = { id: string; action: string; module: string; created_at: string; ip_address: string | null };

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("users.view", "users.view_all", "users.manage");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const org = await getOrgSettings();
  const supabase = await createClient();

  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, username, email, employee_id, position_title, contact_number, is_active, last_login_at, created_at, role_id, " +
      "role:roles!profiles_role_id_fkey(key, name), user_departments!user_departments_user_id_fkey(is_primary, department_id)")
    .eq("id", id).maybeSingle();
  if (!data) notFound();
  const p = data as unknown as Profile;

  const canSeeAudit = canAny(actor, ["audit.view_all", "audit.view_department"]);
  const showOverrides = actor.isSuperAdmin && p.role?.key !== "super_admin";
  const count = (q: PromiseLike<{ count: number | null }>) => q;

  const [roles, depts, logins, activity, pending, handled, perms, rolePerms, overrides] = await Promise.all([
    supabase.from("roles").select("id, key, name").order("name"),
    supabase.from("departments").select("id, name, code, is_active").order("name"),
    canSeeAudit ? supabase.from("audit_logs").select("id, action, module, created_at, ip_address").eq("user_id", id).eq("module", "auth").order("created_at", { ascending: false }).order("seq", { ascending: false }).limit(10) : Promise.resolve({ data: [] }),
    canSeeAudit ? supabase.from("audit_logs").select("id, action, module, created_at, ip_address").eq("user_id", id).neq("module", "auth").order("created_at", { ascending: false }).order("seq", { ascending: false }).limit(10) : Promise.resolve({ data: [] }),
    count(supabase.from("documents").select("id", { count: "exact", head: true }).eq("current_assignee_id", id).eq("is_active", true)),
    count(supabase.from("document_assignments").select("id", { count: "exact", head: true }).eq("assigned_to", id)),
    showOverrides ? supabase.from("permissions").select("id, key, module, description").order("module").order("key") : Promise.resolve({ data: [] }),
    showOverrides && p.role_id ? supabase.from("role_permissions").select("permission_id").eq("role_id", p.role_id) : Promise.resolve({ data: [] }),
    showOverrides ? supabase.from("user_permission_overrides").select("permission_id, granted").eq("user_id", id) : Promise.resolve({ data: [] }),
  ]);

  // Role options: only a Super Administrator may hand out the administrator roles.
  const roleOptions = ((roles.data ?? []) as { id: string; key: string; name: string }[])
    .filter((r) => actor.isSuperAdmin || !["super_admin", "admin"].includes(r.key) || r.id === p.role_id)
    .map((r) => ({ id: r.id, name: r.name }));

  const mine = new Set(actor.departments.map((d) => d.id));
  const memberIds = p.user_departments.map((u) => u.department_id);
  const deptRows = ((depts.data ?? []) as { id: string; name: string; code: string; is_active: boolean }[]).filter((d) => d.is_active || memberIds.includes(d.id));
  const lockedIds = actor.isSuperAdmin ? [] : memberIds.filter((d) => !mine.has(d));
  const deptOptions = deptRows.filter((d) => actor.isSuperAdmin || mine.has(d.id) || memberIds.includes(d.id));

  const canEdit = can(actor, "users.manage");
  const permissionRows: PermissionRow[] = showOverrides
    ? ((perms.data ?? []) as { id: string; key: string; module: string; description: string }[]).map((pe) => {
        const ov = ((overrides.data ?? []) as { permission_id: string; granted: boolean }[]).find((o) => o.permission_id === pe.id);
        return {
          key: pe.key, module: pe.module, description: pe.description,
          byRole: ((rolePerms.data ?? []) as { permission_id: string }[]).some((r) => r.permission_id === pe.id),
          mode: ov ? (ov.granted ? "grant" : "revoke") : "inherit",
        };
      })
    : [];

  const AuditList = ({ rows, empty }: { rows: AuditRow[]; empty: string }) =>
    rows.length === 0 ? <p className="py-4 text-sm text-muted-foreground">{empty}</p> : (
      <ul className="divide-y">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-0.5 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
            <span className="font-medium">{r.action}</span>
            <span className="text-xs text-muted-foreground">
              <time dateTime={r.created_at}>{formatDateTime(r.created_at, org.timezone)}</time>{r.ip_address ? ` · ${r.ip_address}` : ""}
            </span>
          </li>
        ))}
      </ul>
    );

  return (
    <>
      <Link href="/users" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All users</Link>
      <PageHeader
        title={p.full_name || p.email}
        description={`${p.email} · ${p.role?.name ?? "No role"} · Last sign-in: ${p.last_login_at ? formatDateTime(p.last_login_at, org.timezone) : "never"}`}
        actions={<Badge variant={p.is_active ? "accent" : "secondary"}>{p.is_active ? "Active" : "Inactive"}</Badge>}
      />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <UserActionButtons userId={id} name={p.full_name || p.email} email={p.email} isActive={p.is_active}
          isSelf={id === actor.id} canManage={canEdit} canReset={can(actor, "users.reset_password")} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Assigned and still pending" value={pending.count} icon={Clock3} />
        <StatCard label="Documents ever assigned" value={handled.count} icon={FileCheck2} />
      </div>

      {canEdit && (
        <Card className="mt-6">
          <CardHeader><CardTitle>Account details</CardTitle><CardDescription>Email is fixed after creation. Role and department changes take effect immediately.</CardDescription></CardHeader>
          <CardContent>
            <UserForm userId={id} roles={roleOptions} departments={deptOptions.map((d) => ({ id: d.id, name: d.name, code: d.code }))} lockedDepartmentIds={lockedIds}
              initial={{
                fullName: p.full_name, username: p.username ?? "", employeeId: p.employee_id ?? "", positionTitle: p.position_title ?? "",
                contactNumber: p.contact_number ?? "", roleId: p.role_id ?? "", departmentIds: memberIds,
                primaryDepartmentId: p.user_departments.find((u) => u.is_primary)?.department_id ?? "", isActive: p.is_active,
              }} />
          </CardContent>
        </Card>
      )}

      {showOverrides && (
        <Card className="mt-6">
          <CardHeader><CardTitle>Individual permissions</CardTitle>
            <CardDescription>Exceptions to this user’s role. Use sparingly: each one is recorded in the audit trail.</CardDescription></CardHeader>
          <CardContent><OverridesEditor userId={id} rows={permissionRows} /></CardContent>
        </Card>
      )}

      {canSeeAudit && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card><CardHeader><CardTitle>Login history</CardTitle><CardDescription>Sign-ins, failures and password events.</CardDescription></CardHeader>
            <CardContent><AuditList rows={(logins.data ?? []) as AuditRow[]} empty="No sign-in events visible to you." /></CardContent></Card>
          <Card><CardHeader><CardTitle>Recent activity</CardTitle><CardDescription>Latest recorded actions by this user.</CardDescription></CardHeader>
            <CardContent><AuditList rows={(activity.data ?? []) as AuditRow[]} empty="No activity visible to you." /></CardContent></Card>
        </div>
      )}
    </>
  );
}
