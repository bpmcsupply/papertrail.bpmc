import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import Link from "next/link";
import { ProfileForm } from "@/components/profile/profile-form";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "User profile" };

export default async function ProfilePage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: own } = await supabase.from("profiles").select("contact_number").eq("id", user.id).maybeSingle();
  const contact = (own as { contact_number: string | null } | null)?.contact_number ?? "";
  const rows: [string, string][] = [
    ["Full name", user.fullName],
    ["Email", user.email],
    ["Username", user.username ?? "—"],
    ["Employee ID", user.employeeId ?? "—"],
    ["Position", user.positionTitle ?? "—"],
    ["Role", user.roleName],
  ];
  return (
    <>
      <PageHeader title="User profile" description="Your account details as recorded by the administrator." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Account</CardTitle></CardHeader>
          <CardContent>
            <dl className="divide-y">
              {rows.map(([k, v]) => (
                <div key={k} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-4">
                  <dt className="text-sm text-muted-foreground">{k}</dt>
                  <dd className="min-w-0 break-words text-sm font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Edit profile</CardTitle><CardDescription>You can change your name and contact number. Other details are managed by an administrator.</CardDescription></CardHeader>
          <CardContent>
            <ProfileForm initial={{ fullName: user.fullName, contactNumber: contact }} />
            <div className="mt-5 border-t pt-4"><Button asChild variant="outline"><Link href="/change-password">Change password</Link></Button></div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Departments</CardTitle>
            <CardDescription>Departments you belong to. Your primary department is shown in the header.</CardDescription>
          </CardHeader>
          <CardContent>
            {user.departments.length === 0 ? (
              <p className="text-sm text-muted-foreground">You are not assigned to a department yet.</p>
            ) : (
              <ul className="space-y-2">
                {user.departments.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">{d.name} <span className="text-muted-foreground">({d.code})</span></span>
                    {d.isPrimary && <Badge variant="accent">Primary</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
