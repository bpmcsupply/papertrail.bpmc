import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ArrowLeft, QrCode as QrIcon, ScanLine } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PriorityBadge, StatusBadge } from "@/components/documents/status-badge";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { TrailActions, type TrailFlags } from "@/components/documents/trail-actions";
import { IssuesPanel, type IssueView } from "@/components/documents/issues-panel";
import { TrailEditForm } from "@/components/documents/trail-edit-form";
import { TrailTimeline, type TxRow } from "@/components/documents/trail-timeline";
import { AttachmentsPanel, type AttachmentView } from "@/components/documents/attachments-panel";
import { QrCard } from "@/components/qr/qr-card";
import { PublicTrackingToggle } from "@/components/qr/public-tracking-toggle";
import { can, canAny } from "@/lib/permissions";
import { isDocumentAdmin } from "@/lib/permissions/roles";
import { DeletePaperButton } from "@/components/documents/delete-paper";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatDateTimeExact, getOrgSettings } from "@/lib/settings";
import { loadNames, loadTypes } from "@/lib/documents/lookups";
import { TRAIL_COLUMNS, normalizeOffice, todayIn, trailLabel, type TrailRow } from "@/lib/documents/trail";
import { qrDataUrl, trackingUrl } from "@/lib/qr";

export const metadata: Metadata = { title: "Document" };
const CLOSED = ["Completed", "Archived", "Released", "Rejected"];
const RECORD_KEEPING = ["documents.register", "documents.edit", "documents.forward", "documents.update_status"] as const;
const NOTE = [...RECORD_KEEPING, "documents.approve", "documents.receive", "documents.assign"] as const;

export default async function DocumentDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ scanned?: string }> }) {
  const user = await requireUser(); // any active user; RLS decides which documents they can open
  const { id } = await params;
  const { scanned } = await searchParams;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const org = await getOrgSettings();
  // A failed query is not the same as "no such document": only a clean empty result is a 404.
  const { data, error } = await supabase.from("paper_trail_v").select(`${TRAIL_COLUMNS}, public_tracking_enabled, created_by, created_at`).eq("id", id).maybeSingle();
  if (error) {
    return (<><Link href="/document-registry" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Document registry</Link>
      {isSetupError(error.code) ? <SetupNotice code={error.code} /> : <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">The document could not be loaded ({error.code ?? "error"}).</p>}</>);
  }
  if (!data) notFound();
  const row = data as unknown as TrailRow & { public_tracking_enabled: boolean; created_by: string | null; created_at: string };
  const canLogs = can(user, "qr.view_logs");

  const [tx, atts, issues, scans, qr, types, settings, officeRows] = await Promise.all([
    supabase.from("document_transactions").select("id, action, from_status, to_status, performed_by, remarks, created_at, performed_by_name, performed_by_department_name").eq("document_id", id).order("created_at", { ascending: true }),
    supabase.from("document_attachments").select("id, transaction_id, file_name, mime_type, size_bytes, uploaded_by, created_at, deleted_at").eq("document_id", id).order("created_at"),
    supabase.from("document_issues").select("id, issue_type, description, follow_up_date, status, resolution, created_by, created_at, resolved_by, resolved_at").eq("document_id", id).order("created_at", { ascending: false }),
    canLogs ? supabase.from("document_scan_logs").select("id, user_id, source, scanned_at").eq("document_id", id).order("scanned_at", { ascending: false }).limit(25) : Promise.resolve({ data: [] }),
    supabase.from("document_qr_codes").select("token").eq("document_id", id).maybeSingle(),
    loadTypes(supabase),
    supabase.from("system_settings").select("key, value").eq("key", "public_tracking.enabled"),
    supabase.from("paper_trail_v").select("province_office").not("province_office", "is", null).limit(1000),
  ]);

  const txRows = (tx.data ?? []) as unknown as TxRow[];
  const attRows = (atts.data ?? []) as { id: string; transaction_id: string | null; file_name: string; mime_type: string; size_bytes: number; uploaded_by: string; created_at: string; deleted_at: string | null }[];
  const issueRows = (issues.data ?? []) as { id: string; issue_type: string; description: string; follow_up_date: string | null; status: "Open" | "Resolved"; resolution: string | null; created_by: string; created_at: string; resolved_by: string | null; resolved_at: string | null }[];
  const scanRows = (scans.data ?? []) as { id: string; user_id: string | null; source: string; scanned_at: string }[];
  const globalPublic = ((settings.data ?? []) as { value: unknown }[])[0]?.value === true;

  const names = await loadNames(supabase, [row.created_by, ...txRows.map((t) => t.performed_by), ...attRows.map((a) => a.uploaded_by), ...issueRows.flatMap((i) => [i.created_by, i.resolved_by]), ...scanRows.map((s) => s.user_id)]);
  const fmt = (x: string) => formatDateTime(x, org.timezone);
  const today = todayIn(org.timezone);

  const seen = new Map<string, string>();
  for (const r of (officeRows.data ?? []) as { province_office: string }[]) { const k = normalizeOffice(r.province_office); if (k && !seen.has(k)) seen.set(k, r.province_office.trim()); }
  const offices = [...seen.values()].sort((a, b) => a.localeCompare(b));

  // What this user may do (a UI hint only: the database re-checks every action).
  const isDone = row.status === "DONE";
  const open = !CLOSED.includes(row.status) && !isDone; // a DONE paper is finished: it is no longer "waiting" at the Provincial Government
  const atProvince = !!row.date_forwarded && !row.date_returned && open;
  const keeper = canAny(user, RECORD_KEEPING);
  const notArchived = row.status !== "Archived";
  const flags: TrailFlags = {
    forward: keeper && open && !atProvince, returned: keeper && atProvince, status: keeper && atProvince,
    done: can(user, "documents.mark_done") && !["DONE", "Archived", "Completed", "Released", "Rejected"].includes(row.status),
    issue: keeper && notArchived, note: canAny(user, NOTE) && notArchived, close: keeper && row.status === "Returned",
    archive: can(user, "documents.archive") && ["Completed", "Released", "Rejected", "DONE"].includes(row.status),
  };

  const qrToken = (qr.data as { token: string } | null)?.token;
  const qrImage = qrToken ? await qrDataUrl(await trackingUrl(qrToken)) : null;
  const attachmentsByTx = new Map<string, string[]>();
  attRows.forEach((a) => a.transaction_id && attachmentsByTx.set(a.transaction_id, [...(attachmentsByTx.get(a.transaction_id) ?? []), a.file_name + (a.deleted_at ? " (removed)" : "")]));
  const attachmentViews: AttachmentView[] = attRows.filter((a) => !a.deleted_at).map((a) => ({ id: a.id, fileName: a.file_name, mimeType: a.mime_type, size: a.size_bytes, uploadedBy: names.get(a.uploaded_by) ?? "—", uploadedAt: fmt(a.created_at) }));
  const issueViews: IssueView[] = issueRows.map((i) => ({ id: i.id, type: i.issue_type, description: i.description, followUp: i.follow_up_date, status: i.status, resolution: i.resolution,
    createdBy: names.get(i.created_by) ?? "—", createdAt: fmt(i.created_at), resolvedBy: i.resolved_by ? names.get(i.resolved_by) ?? "—" : null, resolvedAt: i.resolved_at ? fmt(i.resolved_at) : null }));
  const openIssues = issueRows.filter((i) => i.status === "Open").length;

  const field = (k: string, v: React.ReactNode) => (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:gap-4"><dt className="text-sm text-muted-foreground sm:w-52 sm:shrink-0">{k}</dt><dd className="min-w-0 break-words text-sm font-medium">{v || <span className="font-normal text-muted-foreground">—</span>}</dd></div>
  );

  return (
    <>
      <Link href="/document-registry" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Document registry</Link>
      {scanned && <p role="status" className="mb-4 flex items-center gap-2 rounded-md border bg-accent px-3 py-2 text-sm text-accent-foreground"><ScanLine className="size-4" aria-hidden="true" /> Opened from a QR scan. The scan was recorded.</p>}
      <PageHeader title={row.tracking_number} description={row.title}
        actions={<div className="flex flex-wrap items-center gap-2"><StatusBadge status={row.status} label={trailLabel(row.status)} /><PriorityBadge priority={row.priority} /><Badge variant="outline">{row.confidentiality}</Badge>
          {openIssues > 0 && <Badge variant="destructive">{openIssues} open problem{openIssues === 1 ? "" : "s"}</Badge>}</div>} />

      {isDone && (() => {
        const t = [...txRows].reverse().find((x) => x.action === "marked_done");
        return (
          <p role="status" className="mb-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
            <strong>Marked DONE</strong>{t ? <> by <strong>{t.performed_by_name ?? (t.performed_by ? names.get(t.performed_by) : null) ?? "a user"}</strong>{t.performed_by_department_name ? <> ({t.performed_by_department_name})</> : null} on {formatDateTimeExact(t.created_at, org.timezone)}.{t.remarks ? <> Remarks: {t.remarks}</> : null}</> : "."}
          </p>
        );
      })()}
      <div className="mb-6"><TrailActions docId={id} flags={flags} today={today} offices={offices} currentOffice={row.province_office ?? ""} currentContact={row.provincial_contact ?? ""} /></div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card><CardHeader><CardTitle>Provincial Government</CardTitle><CardDescription>Where the document is and how long it has been there.</CardDescription></CardHeader><CardContent>
            <dl className="divide-y">
              {field("Provincial Government office", row.province_office)}
              {field("Person or office who received it", row.provincial_contact)}
              {field("Date forwarded", row.date_forwarded ?? "Not yet forwarded")}
              {field("Date returned to the hospital", row.date_returned ?? (row.date_forwarded ? "Not yet returned" : null))}
              {row.date_forwarded && !row.date_returned && open && field("Days outstanding", <span className="text-base">{row.days_outstanding ?? 0} day{row.days_outstanding === 1 ? "" : "s"} with the Provincial Government</span>)}
              {row.turnaround_days !== null && field("Turnaround", `${row.turnaround_days} day${row.turnaround_days === 1 ? "" : "s"} from forwarding to return`)}
              {field("Current status", trailLabel(row.status))}
            </dl></CardContent></Card>

          <Card><CardHeader><CardTitle>Problems and follow-ups</CardTitle><CardDescription>Delays, missing documents and anything else that needs following up.</CardDescription></CardHeader><CardContent>
            <IssuesPanel docId={id} issues={issueViews} canResolve={keeper && notArchived} today={today} /></CardContent></Card>

          <Card><CardHeader><CardTitle>Document details</CardTitle></CardHeader><CardContent>
            <dl className="divide-y">
              {field("Title or description", row.title)}
              {field("Reference number", row.reference_number)}
              {field("Category", row.document_type_id ? types.get(row.document_type_id) : null)}
              {field("More details", row.description)}
              {field("Received / prepared by the hospital", fmt(row.date_received))}
              {field("Recorded by", `${names.get(row.created_by ?? "") ?? "—"} on ${fmt(row.created_at)}`)}
              {field("Latest remarks", row.remarks)}
            </dl></CardContent></Card>

          <Card><CardHeader><CardTitle>Timeline</CardTitle><CardDescription>Permanent and in order. Nothing here can be edited or removed.</CardDescription></CardHeader>
            <TrailTimeline rows={txRows} names={names} attachmentsByTx={attachmentsByTx} timezone={org.timezone} /></Card>

          {keeper && notArchived && (
            <details className="rounded-lg border bg-card shadow-card"><summary className="cursor-pointer px-5 py-4 text-base font-semibold">Correct the details</summary>
              <div className="border-t p-5"><TrailEditForm docId={id} types={[...types].map(([tid, name]) => ({ id: tid, name }))} offices={offices}
                initial={{ title: row.title, referenceNumber: row.reference_number ?? "", description: row.description ?? "", documentTypeId: row.document_type_id ?? "", office: row.province_office ?? "", contact: row.provincial_contact ?? "",
                  dateForwarded: row.date_forwarded ?? "", dateReturned: row.date_returned ?? "", priority: row.priority as "Low", confidentiality: row.confidentiality as "Public" }} /></div></details>
          )}
        </div>

        <div className="space-y-6">
          <Card><CardHeader><div className="flex items-center gap-2"><QrIcon className="size-4 text-primary" aria-hidden="true" /><CardTitle>QR code</CardTitle></div></CardHeader><CardContent className="space-y-4">
            {qrImage ? <QrCard docId={id} dataUrl={qrImage} trackingNumber={row.tracking_number} canGenerate={can(user, "qr.generate")} /> : <p className="text-sm text-muted-foreground">No QR code is recorded for this document.</p>}
            {can(user, "documents.edit") && <PublicTrackingToggle docId={id} enabled={row.public_tracking_enabled} globalEnabled={globalPublic} allowed={!["Confidential", "Restricted"].includes(row.confidentiality)} />}
          </CardContent></Card>

          {isDocumentAdmin(user.roleKey) && (
            <Card className="border-destructive/30"><CardHeader><CardTitle>Administrator</CardTitle><CardDescription>Removes this paper from active records. Its history stays on file and it can be restored.</CardDescription></CardHeader>
              <CardContent><DeletePaperButton docId={id} trackingNumber={row.tracking_number} /></CardContent></Card>
          )}

          <Card><CardHeader><CardTitle>Attachments</CardTitle><CardDescription>Copies of the document, receipts or correspondence.</CardDescription></CardHeader><CardContent>
            <AttachmentsPanel docId={id} items={attachmentViews} canUpload={can(user, "attachments.upload")} canDownload={can(user, "attachments.download")} canDelete={can(user, "attachments.delete")} locked={row.status === "Archived"} /></CardContent></Card>

          {canLogs && (
            <Card><CardHeader><CardTitle>QR scan history</CardTitle><CardDescription>Latest 25 scans.</CardDescription></CardHeader><CardContent>
              {scanRows.length === 0 ? <p className="text-sm text-muted-foreground">This document has not been scanned yet.</p> : (
                <ul className="divide-y">{scanRows.map((s) => (<li key={s.id} className="py-2.5 text-sm"><span className="font-medium">{s.user_id ? names.get(s.user_id) ?? "A user" : "Public (not signed in)"}</span><span className="block text-xs text-muted-foreground">{s.source} · {fmt(s.scanned_at)}</span></li>))}</ul>)}
            </CardContent></Card>
          )}
        </div>
      </div>
    </>
  );
}
