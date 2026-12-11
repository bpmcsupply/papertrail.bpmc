import type { Metadata } from "next";
import Link from "next/link";
import { BellOff } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, getOrgSettings } from "@/lib/settings";
import { cn } from "@/lib/utils";
import { PreferencesForm } from "@/components/notifications/preferences-form";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { markAllNotificationsRead } from "./actions";

export const metadata: Metadata = { title: "Notifications" };

type Row = { id: string; title: string; body: string | null; link: string | null; is_read: boolean; created_at: string };

export default async function NotificationsPage() {
  const user = await requireUser();
  const org = await getOrgSettings();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, title, body, link, is_read, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  const rows = (data ?? []) as Row[];
  const [{ data: prefRow }, { data: emailSetting }] = await Promise.all([
    supabase.from("notification_preferences").select("in_app, email").eq("user_id", user.id).maybeSingle(),
    supabase.from("system_settings").select("value").eq("key", "notifications.email_enabled").maybeSingle(),
  ]);
  const prefs = (prefRow as { in_app: boolean; email: boolean } | null) ?? { in_app: true, email: false };
  const emailAvailable = (emailSetting as { value: unknown } | null)?.value === true;
  const unread = rows.some((r) => !r.is_read);

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Assignments, transfers and aging alerts addressed to you."
        actions={
          unread ? (
            <form action={markAllNotificationsRead}>
              <Button type="submit" variant="outline">Mark all as read</Button>
            </form>
          ) : undefined
        }
      />
      <Card className="mb-6"><CardHeader><CardTitle>Preferences</CardTitle></CardHeader><CardContent><PreferencesForm inApp={prefs.in_app} email={prefs.email} emailAvailable={emailAvailable} /></CardContent></Card>
      {error && <p role="alert" className="mb-4 text-sm text-destructive">Could not load notifications: {error.message}</p>}
      <Card>
        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            <BellOff className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm font-medium">You have no notifications</p>
            <p className="text-sm text-muted-foreground">New assignments and alerts will appear here.</p>
          </div>
        ) : (
          <ul className="divide-y">
            {rows.map((n) => {
              const inner = (
                <>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.is_read ? "bg-transparent" : "bg-ring")} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", !n.is_read && "font-semibold")}>{n.title}</span>
                    {n.body && <span className="block text-sm text-muted-foreground">{n.body}</span>}
                    <time dateTime={n.created_at} className="mt-0.5 block text-xs text-muted-foreground">
                      {formatDateTime(n.created_at, org.timezone)}
                      {!n.is_read && <span className="sr-only"> (unread)</span>}
                    </time>
                  </span>
                </>
              );
              return (
                <li key={n.id}>
                  {n.link && n.link.startsWith("/") ? (
                    <Link href={n.link} className="flex gap-3 p-4 hover:bg-accent/50">{inner}</Link>
                  ) : (
                    <div className="flex gap-3 p-4">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
