import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Roles and permissions" };

export default async function RolesPage() {
  await requirePermission("roles.manage", "permissions.manage");
  const supabase = await createClient();
  const [roles, rp, users, perms] = await Promise.all([
    supabase.from("roles").select("id, key, name, description").order("name"),
    supabase.from("role_permissions").select("role_id"),
    supabase.from("profiles").select("role_id").limit(5000),
    supabase.from("permissions").select("id", { count: "exact", head: true }),
  ]);
  const tally = (rows: { role_id: string | null }[] | null) =>
    (rows ?? []).reduce<Record<string, number>>((acc, r) => (r.role_id ? ((acc[r.role_id] = (acc[r.role_id] ?? 0) + 1), acc) : acc), {});
  const permCount = tally(rp.data as { role_id: string }[] | null);
  const userCount = tally(users.data as { role_id: string | null }[] | null);

  return (
    <>
      <PageHeader title="Roles and permissions" description="What each role may do. Changes are enforced by the database as well as by the screens." />
      <div className="grid gap-4 md:grid-cols-2">
        {((roles.data ?? []) as { id: string; key: string; name: string; description: string | null }[]).map((r) => (
          <Link key={r.id} href={`/roles/${r.key}`} className="block rounded-lg focus-visible:outline-none">
            <Card className="h-full transition-colors hover:border-primary/40">
              <CardHeader>
                <div className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" aria-hidden="true" /><CardTitle>{r.name}</CardTitle></div>
                <CardDescription>{r.description}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Badge variant="accent">{r.key === "super_admin" ? `All ${perms.count ?? ""} permissions` : `${permCount[r.id] ?? 0} permissions`}</Badge>
                <Badge variant="secondary">{userCount[r.id] ?? 0} users</Badge>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
