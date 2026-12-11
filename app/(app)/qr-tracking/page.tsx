import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { QrScanner, ManualLookup } from "@/components/qr/scanner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, getOrgSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "QR Code Tracking" };

export default async function QrTrackingPage() {
  const user = await requirePermission(...MODULES["qr-tracking"].anyOf);
  const supabase = await createClient();
  const org = await getOrgSettings();
  // RLS: a user can always read their own scans
  const { data } = await supabase.from("document_scan_logs").select("id, document_id, tracking_number, source, scanned_at").eq("user_id", user.id).order("scanned_at", { ascending: false }).limit(10);
  const scans = (data ?? []) as { id: string; document_id: string; tracking_number: string; source: string; scanned_at: string }[];

  return (
    <>
      <PageHeader title="QR Code Tracking" description="Point your phone camera at a document’s QR label to see where it is and who holds it." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Scan a QR code</CardTitle><CardDescription>You will see only what your role and department allow.</CardDescription></CardHeader>
          <CardContent><QrScanner /></CardContent></Card>
        <div className="space-y-6">
          <Card><CardHeader><CardTitle>Label will not scan?</CardTitle><CardDescription>Enter the tracking number printed on it.</CardDescription></CardHeader><CardContent><ManualLookup /></CardContent></Card>
          <Card><CardHeader><CardTitle>Your recent scans</CardTitle></CardHeader><CardContent>
            {scans.length === 0 ? <p className="text-sm text-muted-foreground">You have not scanned anything yet.</p> : (
              <ul className="divide-y">{scans.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <Link href={`/documents/${s.document_id}`} className="font-medium text-primary hover:underline">{s.tracking_number}</Link>
                  <span className="text-xs text-muted-foreground">{s.source} · {formatDateTime(s.scanned_at, org.timezone)}</span>
                </li>))}</ul>)}
          </CardContent></Card>
        </div>
      </div>
    </>
  );
}
