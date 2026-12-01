import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { PermissionMatrix, type MatrixPermission } from "@/components/roles/permission-matrix";
import { requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Role permissions" };
const SENSITIVE = new Set(["roles.manage", "permissions.manage", "users.manage", "users.view_all", "settings.manage", "audit.view_all", "documents.view_all", "documents.view_restricted", "aging.configure"]);

export default async function RoleDetailPage({ params }: { params: Promise<{ key: string }> }) {
  const user = await requirePermission("roles.manage", "permissions.manage");
  const { key } = await params;
  if (!/^[a-z][a-z0-9_]*$/.test(key)) notFound();

  const supabase = await createClient();
  const { data: role } = await supabase.from("roles").select("id, key, name, description").eq("key", key).maybeSingle();
  if (!role) notFound();
  const r = role as { id: string; key: string; name: string; description: string | null };

  const [perms, granted] = await Promise.all([
    supabase.from("permissions").select("id, key, module, description").order("module").order("key"),
    supabase.from("role_permissions").select("permission_id").eq("role_id", r.id),
  ]);
  const all = (perms.data ?? []) as { id: string; key: string; module: string; description: string }[];
  const grantedIds = new Set(((granted.data ?? []) as { permission_id: string }[]).map((g) => g.permission_id));
  const isSuperRole = r.key === "super_admin";

  const matrix: MatrixPermission[] = all.map((p) => ({ key: p.key, module: p.module, description: p.description, sensitive: SENSITIVE.has(p.key) }));
  const grantedKeys = isSuperRole ? all.map((p) => p.key) : all.filter((p) => grantedIds.has(p.id)).map((p) => p.key);

  return (
    <>
      <Link href="/roles" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All roles</Link>
      <PageHeader title={r.name} description={isSuperRole ? "This role always has every permission and cannot be restricted." : r.description ?? undefined} />
      {!user.isSuperAdmin && !isSuperRole && <p className="mb-4 rounded-md border bg-accent px-3 py-2 text-sm text-accent-foreground">Only a Super Administrator can change role permissions. You are viewing them read-only.</p>}
      <PermissionMatrix roleId={r.id} permissions={matrix} granted={grantedKeys} editable={user.isSuperAdmin && !isSuperRole} />
    </>
  );
}
