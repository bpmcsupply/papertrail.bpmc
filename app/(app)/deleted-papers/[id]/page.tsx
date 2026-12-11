import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { RestorePaperButton } from "@/components/documents/delete-paper";
import { TrailTimeline, type TxRow } from "@/components/documents/trail-timeline";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/session";
import { isDocumentAdmin } from "@/lib/permissions/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTimeExact, getOrgSettings } from "@/lib/settings";
import { trailLabel } from "@/lib/documents/trail";

export const metadata: Metadata = { title: "Deleted paper" };

// Read-only view of a deleted paper's preserved history. Service-role reads happen ONLY after the role check
// above and can_admin_view_deleted() (which also limits an Administrator to their own departments).
export default async function DeletedPaperPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!isDocumentAdmin(user.roleKey)) redirect("/forbidden");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const admin = createAdminClient();
  const { data: allowed } = await admin.rpc("can_admin_view_deleted", { p_actor: user.id, p_doc: id });
  if (allowed !== true) notFound();

  const org = await getOrgSettings();
  const [{ data: doc }, { data: tx }, { data: audit }] = await Promise.all([
    admin.from("documents").select("id, tracking_number, title, reference_number, recipient, status, deleted_at, deleted_by_name, deletion_reason").eq("id", id).maybeSingle(),
    admin.from("document_transactions").select("id, action, from_status, to_status, performed_by, remarks, created_at, performed_by_name, performed_by_department_name").eq("document_id", id).order("created_at", { ascending: true }),
    admin.from("audit_logs").select("id, action, user_name, user_role, department_name, created_at, details").eq("module", "documents").eq("record_id", id).order("seq", { ascending: true }),
  ]);
  if (!doc) notFound();
  const d = doc as { tracking_number: string; title: string; reference_number: string | null; recipient: string | null; status: string; deleted_at: string; deleted_by_name: string | null; deletion_reason: string | null };
  const rows = (tx ?? []) as unknown as TxRow[];
  const ids = [...new Set(rows.map((r) => r.performed_by).filter((x): x is string => !!x))];
  const { data: people } = ids.length ? await admin.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const names = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const log = (audit ?? []) as { id: string; action: string; user_name: string | null; user_role: string | null; department_name: string | null; created_at: string; details: Record<string, unknown> | null }[];

  return (
    <>
      <Link href="/deleted-papers" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Deleted papers</Link>
      <PageHeader title={d.tracking_number} description={d.title} actions={<RestorePaperButton docId={id} trackingNumber={d.tracking_number} />} />
      <Card className="mb-6 border-destructive/30"><CardHeader><CardTitle>Deleted</CardTitle></CardHeader><CardContent>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Deleted by</dt><dd className="font-medium">{d.deleted_by_name ?? "—"}</dd></div>
          <div><dt className="text-muted-foreground">Deleted on</dt><dd className="font-medium">{formatDateTimeExact(d.deleted_at, org.timezone)}</dd></div>
          <div className="sm:col-span-2"><dt className="text-muted-foreground">Reason</dt><dd className="whitespace-pre-wrap font-medium">{d.deletion_reason ?? "—"}</dd></div>
          <div><dt className="text-muted-foreground">Status when deleted</dt><dd className="font-medium">{trailLabel(d.status)}</dd></div>
          <div><dt className="text-muted-foreground">Provincial office</dt><dd className="font-medium">{d.recipient ?? "—"}</dd></div>
        </dl></CardContent></Card>
      <Card><CardHeader><CardTitle>Paper Trail (preserved)</CardTitle><CardDescription>Everything that happened before the deletion, plus the deletion itself.</CardDescription></CardHeader>
        <TrailTimeline rows={rows} names={names} attachmentsByTx={new Map()} timezone={org.timezone} /></Card>
      <Card className="mt-6"><CardHeader><CardTitle>Audit log entries</CardTitle></CardHeader>
        <Table className="min-w-[700px]"><THead><TR><TH>When</TH><TH>Action</TH><TH>By</TH><TH>Role</TH><TH>Department</TH></TR></THead>
          <TBody>{log.map((a) => (<TR key={a.id}><TD className="whitespace-nowrap text-muted-foreground">{formatDateTimeExact(a.created_at, org.timezone)}</TD><TD className="font-medium">{a.action}</TD><TD>{a.user_name ?? "System"}</TD><TD>{a.user_role ?? "—"}</TD><TD>{a.department_name ?? "—"}</TD></TR>))}</TBody></Table></Card>
    </>
  );
}
