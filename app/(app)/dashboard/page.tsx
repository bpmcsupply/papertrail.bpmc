import type { Metadata } from "next";
import { AlertTriangle, Bell, Building2, Clock3, FileText, Flame, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requirePermission, canAny } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, getOrgSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Dashboard" };

type AuditRow = { id: string; user_name: string | null; action: string; module: string; created_at: string };

export default async function DashboardPage() {
  const user = await requirePermission("dashboard.view");
  const org = await getOrgSettings();
  const supabase = await createClient();

  const count = (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => q;
  const canSeeUsers = canAny(user, ["users.view", "users.view_all"]);
  const canSeeAudit = canAny(user, ["audit.view_all", "audit.view_department"]);

  // Every figure below is a live, RLS-scoped query: users only count what they may see.
  const [total, pending, urgent, depts, users, unread, audit] = await Promise.all([
    count(supabase.from("documents").select("id", { count: "exact", head: true })),
    count(supabase.from("documents").select("id", { count: "exact", head: true }).eq("is_active", true)),
    count(supabase.from("documents").select("id", { count: "exact", head: true }).eq("is_active", true).eq("priority", "Urgent")),
    count(supabase.from("departments").select("id", { count: "exact", head: true }).eq("is_active", true)),
    canSeeUsers
      ? count(supabase.from("profiles").select("id", { count: "exact", head: true }).eq("is_active", true))
      : Promise.resolve({ count: null, error: null }),
    count(supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("is_read", false)),
    canSeeAudit
      ? supabase.from("audit_logs").select("id, user_name, action, module, created_at").order("created_at", { ascending: false }).order("seq", { ascending: false }).limit(8)
      : Promise.resolve({ data: [] as AuditRow[], error: null }),
  ]);

  const failed = [total, pending, urgent, depts, users, unread, audit].find((r) => r.error);
  const recent = (audit.data ?? []) as AuditRow[];

  return (
    <>
      <PageHeader
        title={`Welcome, ${user.fullName.split(" ")[0] || "there"}`}
        description={`${user.roleName}${user.primaryDepartment ? ` · ${user.primaryDepartment.name}` : ""}`}
      />

      {failed?.error && (
        <div role="alert" className="mb-6 flex gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Some figures could not be loaded ({failed.error.message}). If this is a new installation, confirm that all
            five database migrations were applied.
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Documents you can access" value={total.count} icon={FileText} />
        <StatCard label="Active (not yet completed)" value={pending.count} icon={Clock3} />
        <StatCard label="Urgent and active" value={urgent.count} icon={Flame} />
        <StatCard label="Active departments" value={depts.count} icon={Building2} />
        {canSeeUsers && <StatCard label="Active users" value={users.count} icon={Users} />}
        <StatCard label="Unread notifications" value={unread.count} icon={Bell} />
      </div>

      {canSeeAudit && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Recent system activity</CardTitle>
            <CardDescription>Latest entries from the audit trail.</CardDescription>
          </CardHeader>
          <CardContent>
            {recent.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No activity recorded yet.</p>
            ) : (
              <ul className="divide-y">
                {recent.map((r) => (
                  <li key={r.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{r.action}</p>
                      <p className="truncate text-xs text-muted-foreground">{r.user_name ?? "System / unauthenticated"}</p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant="accent">{r.module}</Badge>
                      <time dateTime={r.created_at}>{formatDateTime(r.created_at, org.timezone)}</time>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {total.count === 0 && !failed && (
        <Card className="mt-6">
          <CardContent className="py-10 text-center">
            <p className="text-sm font-medium">No documents yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Document registration arrives in Phase 3. Charts and trends arrive in Phase 6.</p>
          </CardContent>
        </Card>
      )}
    </>
  );
}
