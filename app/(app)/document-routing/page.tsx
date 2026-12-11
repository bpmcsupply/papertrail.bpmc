import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { QueueTable } from "@/components/documents/queue-table";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { getOrgSettings } from "@/lib/settings";
import { TRAIL_COLUMNS, isNotForwarded, isReturnedOpen, isWithProvince, todayIn, type TrailRow } from "@/lib/documents/trail";

export const metadata: Metadata = { title: "Document Routing" };

// "Routing" here means following documents out to the Provincial Government and back. There is no internal
// assignment or approval queue: just what to chase today.
export default async function RoutingPage() {
  await requirePermission(...MODULES["document-routing"].anyOf);
  const supabase = await createClient();
  const org = await getOrgSettings();
  const { data, error } = await supabase.from("paper_trail_v").select(TRAIL_COLUMNS).eq("is_active", true).limit(3000);
  if (error && isSetupError(error.code)) return (<><PageHeader title="Document Routing" /><SetupNotice code={error.code} /></>);

  const rows = (data ?? []) as unknown as TrailRow[];
  const today = todayIn(org.timezone);
  const byDays = (a: TrailRow, b: TrailRow) => (b.days_outstanding ?? 0) - (a.days_outstanding ?? 0);
  const byFollow = (a: TrailRow, b: TrailRow) => ((a.next_follow_up ?? "9999") < (b.next_follow_up ?? "9999") ? -1 : 1);
  const sections: { title: string; hint: string; empty: string; rows: TrailRow[] }[] = [
    { title: "Follow-ups due", hint: "A problem’s follow-up date is today or has passed.", empty: "No follow-ups are due.", rows: rows.filter((r) => r.open_issues > 0 && !!r.next_follow_up && r.next_follow_up <= today).sort(byFollow) },
    { title: "Open problems", hint: "Delays, missing documents and other issues not yet resolved.", empty: "No open problems.", rows: rows.filter((r) => r.open_issues > 0).sort(byFollow) },
    { title: "Waiting at the Provincial Government", hint: "Forwarded and not yet returned, longest first.", empty: "Nothing is waiting at the Provincial Government.", rows: rows.filter(isWithProvince).sort(byDays) },
    { title: "Returned, not yet closed", hint: "The finished document is back. Check it, then close it.", empty: "No returned documents are waiting to be closed.", rows: rows.filter(isReturnedOpen) },
    { title: "Recorded, not yet forwarded", hint: "Recorded in the system but not yet sent to the Provincial Government.", empty: "Everything recorded has been forwarded.", rows: rows.filter(isNotForwarded) },
  ];

  return (
    <>
      <PageHeader title="Document Routing" description="What to chase: documents waiting at the Provincial Government, problems, and documents that came back." />
      {error && <p role="alert" className="mb-4 text-sm text-destructive">Could not load documents: {error.message}</p>}
      <div className="space-y-6">
        {sections.map((s) => (
          <Card key={s.title}>
            <CardHeader><div className="flex items-center gap-2"><CardTitle>{s.title}</CardTitle><Badge variant={s.rows.length ? "accent" : "secondary"}>{s.rows.length}</Badge></div><CardDescription>{s.hint}</CardDescription></CardHeader>
            <QueueTable rows={s.rows.slice(0, 25)} today={today} empty={s.empty} />
          </Card>
        ))}
      </div>
    </>
  );
}
