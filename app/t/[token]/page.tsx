import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { LockKeyhole, ScanLine } from "lucide-react";
import { BrandMark } from "@/components/layout/brand";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/documents/status-badge";
import { getSessionState } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAudit } from "@/lib/audit";
import { TOKEN_PATTERN } from "@/lib/qr";
import { formatDateTime, getOrgSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Document tracking", robots: { index: false } };

type Basic = { tracking_number: string; status: string; date_received: string; type: string | null; department: string | null };

/** Minimal status for documents someone explicitly approved for public tracking. Never title, people, remarks or files. */
async function loadPublicBasic(docId: string): Promise<Basic | null> {
  const admin = createAdminClient();
  const { data: s } = await admin.from("system_settings").select("value").eq("key", "public_tracking.enabled").maybeSingle();
  if ((s as { value: unknown } | null)?.value !== true) return null;
  const { data } = await admin.from("documents").select("tracking_number, status, date_received, document_type_id, current_department_id, public_tracking_enabled, confidentiality").eq("id", docId).is("deleted_at", null).maybeSingle();
  const d = data as { tracking_number: string; status: string; date_received: string; document_type_id: string | null; current_department_id: string | null; public_tracking_enabled: boolean; confidentiality: string } | null;
  if (!d || !d.public_tracking_enabled || !["Public", "Internal"].includes(d.confidentiality)) return null;
  const [t, dep] = await Promise.all([
    d.document_type_id ? admin.from("document_types").select("name").eq("id", d.document_type_id).maybeSingle() : Promise.resolve({ data: null }),
    d.current_department_id ? admin.from("departments").select("name").eq("id", d.current_department_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return { tracking_number: d.tracking_number, status: d.status, date_received: d.date_received, type: (t.data as { name: string } | null)?.name ?? null, department: (dep.data as { name: string } | null)?.name ?? null };
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3"><BrandMark className="bg-primary text-primary-foreground" /><span className="text-base font-semibold">BPMC Paper Trail</span></div>
        {children}
      </div>
    </main>
  );
}

export default async function TrackPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ src?: string }> }) {
  const { token } = await params;
  const { src } = await searchParams;
  if (!TOKEN_PATTERN.test(token)) notFound();

  const admin = createAdminClient();
  const { data: qr } = await admin.from("document_qr_codes").select("document_id").eq("token", token).maybeSingle();
  if (!qr) notFound(); // unknown tokens look identical to malformed ones
  const docId = (qr as { document_id: string }).document_id;
  const source = src === "camera" ? "camera" : "link";

  const state = await getSessionState();
  if (state.status === "error") redirect(`/system-error?code=${encodeURIComponent(state.code)}`);

  if (state.status !== "ok") {
    const basic = state.status === "anonymous" ? await loadPublicBasic(docId) : null;
    if (!basic) redirect(state.status === "anonymous" ? `/login?next=${encodeURIComponent(`/t/${token}`)}` : "/auth/end-session?reason=no-access");
    await admin.rpc("record_qr_scan", { p_actor: null, p_doc: docId, p_source: source });
    const org = await getOrgSettings();
    return (
      <Shell>
        <h1 className="text-xl font-semibold">Document status</h1>
        <dl className="mt-4 divide-y rounded-lg border bg-card text-sm">
          {([["Tracking number", basic.tracking_number], ["Category", basic.type ?? "—"], ["Date received", formatDateTime(basic.date_received, org.timezone)], ["Current department", basic.department ?? "—"]] as [string, string][]).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 p-3"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>))}
          <div className="flex justify-between gap-4 p-3"><dt className="text-muted-foreground">Status</dt><dd><StatusBadge status={basic.status} /></dd></div>
        </dl>
        <p className="mt-4 text-sm text-muted-foreground">This is the only information shared publicly. Staff can <Link className="text-primary underline" href={`/login?next=${encodeURIComponent(`/t/${token}`)}`}>sign in</Link> for full details.</p>
      </Shell>
    );
  }

  const user = state.user;
  if (user.mustChangePassword) redirect("/change-password");

  // RLS decides: if the document is visible to this user, open it; the scan is recorded first.
  const supabase = await createClient();
  const { data: visible } = await supabase.from("documents").select("id").eq("id", docId).maybeSingle();
  if (visible) {
    await admin.rpc("record_qr_scan", { p_actor: user.id, p_doc: docId, p_source: source });
    redirect(`/documents/${docId}?scanned=1`);
  }

  await writeAudit({ userId: user.id, action: "qr.scan_denied", module: "qr", recordId: docId });
  const basic = await loadPublicBasic(docId);
  const org = await getOrgSettings();
  return (
    <Shell>
      <span className="flex size-11 items-center justify-center rounded-full bg-destructive/10 text-destructive"><LockKeyhole className="size-5" aria-hidden="true" /></span>
      <h1 className="mt-3 text-xl font-semibold">You are not authorized to view this document</h1>
      <p className="mt-1 text-sm text-muted-foreground">Your role or department does not give you access. The attempt was recorded.</p>
      {basic && (
        <p className="mt-4 rounded-md border bg-accent px-3 py-2 text-sm text-accent-foreground">
          Public status: <strong>{basic.tracking_number}</strong> is <strong>{basic.status}</strong> at {basic.department ?? "—"} (received {formatDateTime(basic.date_received, org.timezone)}).
        </p>
      )}
      <div className="mt-6 flex gap-2"><Button asChild><Link href="/qr-tracking"><ScanLine /> Scan another</Link></Button><Button asChild variant="outline"><Link href="/dashboard">Dashboard</Link></Button></div>
    </Shell>
  );
}
