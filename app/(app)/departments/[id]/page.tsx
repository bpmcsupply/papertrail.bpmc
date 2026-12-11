import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { DepartmentForm } from "@/components/departments/department-form";
import { AddMemberForm, RemoveMemberButton } from "@/components/departments/member-controls";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { FileText, CheckCircle2, Clock3 } from "lucide-react";
import { can, requirePermission } from "@/lib/permissions";
import { isDocumentAdmin } from "@/lib/permissions/roles";
import { ArchiveRecordButton } from "@/components/ui/archive-record-button";
import { createClient } from "@/lib/supabase/server";
import { loadNames } from "@/lib/documents/lookups";

export const metadata: Metadata = { title: "Department" };

type Member = {
  is_primary: boolean;
  profile: { id: string; full_name: string; email: string; position_title: string | null; is_active: boolean; role: { name: string } | null } | null;
};

export default async function DepartmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("departments.view", "departments.manage");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  // A failed query is NOT the same as "no such department": only a clean empty result is a 404.
  const { data: dept, error: deptError } = await supabase
    .from("departments")
    .select("id, name, code, description, head_id, contact_email, contact_number, is_active")
    .eq("id", id)
    .maybeSingle();
  if (deptError) {
    console.error("[departments] detail query failed:", deptError.code, deptError.message);
    return (
      <>
        <Link href="/departments" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All departments</Link>
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          The department could not be loaded ({deptError.code ?? "error"}). It may exist; check the server log, or run <code>npm run db:check</code>.
        </p>
      </>
    );
  }
  if (!dept) notFound();
  const d0 = dept as { id: string; name: string; code: string; description: string | null; head_id: string | null; contact_email: string | null; contact_number: string | null; is_active: boolean };
  let headName: string | null = null;
  if (d0.head_id) {
    const { data: h } = await supabase.from("profiles").select("full_name").eq("id", d0.head_id).maybeSingle();
    headName = (h as { full_name: string } | null)?.full_name ?? (await loadNames(supabase, [d0.head_id])).get(d0.head_id) ?? null;
  }
  const d = { ...d0, head: headName ? { full_name: headName } : null };

  const head = (q: PromiseLike<{ count: number | null }>) => q;
  const [members, totalDocs, activeDocs, usersForAdd, usersForHead] = await Promise.all([
    supabase
      .from("user_departments")
      .select("is_primary, profile:profiles!user_departments_user_id_fkey(id, full_name, email, position_title, is_active, role:roles!profiles_role_id_fkey(name))")
      .eq("department_id", id),
    head(supabase.from("documents").select("id", { count: "exact", head: true }).eq("current_department_id", id)),
    head(supabase.from("documents").select("id", { count: "exact", head: true }).eq("current_department_id", id).eq("is_active", true)),
    can(user, "users.manage")
      ? supabase.from("profiles").select("id, full_name").eq("is_active", true).order("full_name").limit(500)
      : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    can(user, "departments.manage")
      ? supabase.from("profiles").select("id, full_name").eq("is_active", true).order("full_name").limit(500)
      : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
  ]);

  const rows = ((members.data ?? []) as unknown as Member[]).filter((m) => m.profile);
  const memberIds = new Set(rows.map((m) => m.profile!.id));
  const addOptions = (usersForAdd.data ?? []).filter((u) => !memberIds.has(u.id)).map((u) => ({ id: u.id, name: u.full_name }));
  const headOptions = (usersForHead.data ?? []).map((u) => ({ id: u.id, name: u.full_name }));
  const manages = user.isSuperAdmin || d.head_id === user.id || (user.roleKey === "admin" && user.departments.some((x) => x.id === id));
  const canManageMembers = can(user, "users.manage") && manages;
  const total = totalDocs.count ?? 0;
  const active = activeDocs.count ?? 0;

  return (
    <>
      <Link href="/departments" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All departments</Link>
      <PageHeader
        title={d.name}
        description={`${d.code}${d.head ? ` · Head: ${d.head.full_name}` : " · No head assigned"}`}
        actions={<div className="flex items-center gap-2"><Badge variant={d.is_active ? "accent" : "secondary"}>{d.is_active ? "Active" : "Archived"}</Badge>{can(user, "departments.manage") && isDocumentAdmin(user.roleKey) && <ArchiveRecordButton id={d.id} kind="department" name={d.name} isActive={d.is_active} />}</div>}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Documents held" value={total} icon={FileText} />
        <StatCard label="Active (not completed)" value={active} icon={Clock3} />
        <StatCard label="Completed or closed" value={Math.max(0, total - active)} icon={CheckCircle2} />
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Personnel ({rows.length})</CardTitle>
          <CardDescription>People assigned to this department.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-0">
          {canManageMembers && d.is_active && <div className="px-5"><AddMemberForm deptId={id} options={addOptions} /></div>}
          {rows.length === 0 ? (
            <p className="px-5 py-6 text-center text-sm text-muted-foreground">No members visible to you.</p>
          ) : (
            <Table>
              <THead><TR><TH>Name</TH><TH>Position</TH><TH>Role</TH><TH>Status</TH>{canManageMembers && <TH><span className="sr-only">Actions</span></TH>}</TR></THead>
              <TBody>
                {rows.map((m) => (
                  <TR key={m.profile!.id}>
                    <TD>
                      {can(user, "users.view") || can(user, "users.view_all")
                        ? <Link href={`/users/${m.profile!.id}`} className="font-medium text-primary hover:underline">{m.profile!.full_name}</Link>
                        : <span className="font-medium">{m.profile!.full_name}</span>}
                      <span className="block text-xs text-muted-foreground">{m.profile!.email}</span>
                      {m.profile!.id === d.head_id && <Badge variant="accent" className="mt-1">Department head</Badge>}
                    </TD>
                    <TD>{m.profile!.position_title ?? "—"}</TD>
                    <TD>{m.profile!.role?.name ?? "—"}</TD>
                    <TD><Badge variant={m.profile!.is_active ? "accent" : "secondary"}>{m.profile!.is_active ? "Active" : "Inactive"}</Badge></TD>
                    {canManageMembers && (
                      <TD className="text-right">
                        {m.profile!.id !== d.head_id && <RemoveMemberButton deptId={id} userId={m.profile!.id} name={m.profile!.full_name} />}
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {can(user, "departments.manage") && (
        <Card className="mt-6">
          <CardHeader><CardTitle>Department details</CardTitle>
            <CardDescription>A department cannot be deactivated while it holds active documents.</CardDescription></CardHeader>
          <CardContent>
            <DepartmentForm id={id} headOptions={headOptions} initial={{
              name: d.name, code: d.code, description: d.description ?? "", headId: d.head_id ?? "",
              contactEmail: d.contact_email ?? "", contactNumber: d.contact_number ?? "", isActive: d.is_active,
            }} />
          </CardContent>
        </Card>
      )}
    </>
  );
}
