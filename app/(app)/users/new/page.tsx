import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { UserForm } from "@/components/users/user-form";
import { requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "New user" };

export default async function NewUserPage() {
  const actor = await requirePermission("users.manage");
  const supabase = await createClient();
  const [{ data: roleRows }, { data: deptRows }] = await Promise.all([
    supabase.from("roles").select("id, key, name").order("name"),
    supabase.from("departments").select("id, name, code").eq("is_active", true).order("name"),
  ]);

  // Only a Super Administrator may hand out the two administrator roles.
  const roles = (roleRows ?? [] as { id: string; key: string; name: string }[])
    .filter((r: { key: string }) => actor.isSuperAdmin || !["super_admin", "admin"].includes(r.key))
    .map((r: { id: string; name: string }) => ({ id: r.id, name: r.name }));
  const mine = new Set(actor.departments.map((d) => d.id));
  const departments = (deptRows ?? []).filter((d: { id: string }) => actor.isSuperAdmin || mine.has(d.id))
    .map((d: { id: string; name: string; code: string }) => ({ id: d.id, name: d.name, code: d.code }));

  return (
    <>
      <PageHeader title="New user" description="The account is created with an initial password that the user must change at first sign-in." />
      <Card><CardContent className="pt-5">
        <UserForm userId={null} roles={roles} departments={departments} lockedDepartmentIds={[]}
          initial={{ fullName: "", username: "", employeeId: "", positionTitle: "", contactNumber: "", roleId: "", departmentIds: [], primaryDepartmentId: "", isActive: true }} />
      </CardContent></Card>
    </>
  );
}
