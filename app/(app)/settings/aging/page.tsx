import type { Metadata } from "next";
import { ScheduleEditor, ThresholdsEditor, type ScheduleRule, type ThresholdRow } from "@/components/settings/aging-editor";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Aging and alerts" };

export default async function AgingSettingsPage() {
  const user = await requirePermission("aging.configure", "settings.manage");
  const supabase = await createClient();
  const [th, sch] = await Promise.all([
    supabase.from("aging_threshold_settings").select("key, label, max_days, color").order("sort_order"),
    supabase.from("system_settings").select("value").eq("key", "aging.notification_schedule").maybeSingle(),
  ]);
  const thresholds: ThresholdRow[] = ((th.data ?? []) as { key: string; label: string; max_days: number | null; color: string }[])
    .map((r) => ({ key: r.key, label: r.label, maxDays: r.max_days, color: r.color }));
  const schedule = ((sch.data as { value: ScheduleRule[] } | null)?.value ?? []) as ScheduleRule[];
  const canEdit = can(user, "aging.configure");

  return (
    <div className="space-y-6">
      {!canEdit && <p className="rounded-md border bg-accent px-3 py-2 text-sm text-accent-foreground">You can view these settings but not change them.</p>}
      <Card>
        <CardHeader><CardTitle>Aging categories</CardTitle><CardDescription>How many days a document may wait at the Provincial Government (counted from the date forwarded) before it counts as delayed, overdue or critical.</CardDescription></CardHeader>
        <CardContent>
          {th.error ? <p role="alert" className="text-sm text-destructive">Could not load thresholds: {th.error.message}</p> : <ThresholdsEditor initial={thresholds} canEdit={canEdit} />}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Automatic notification schedule</CardTitle><CardDescription>Who is alerted as a document keeps waiting at the Provincial Government. Alerts run automatically every day.</CardDescription></CardHeader>
        <CardContent><ScheduleEditor initial={schedule} canEdit={canEdit} /></CardContent>
      </Card>
    </div>
  );
}
