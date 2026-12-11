import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/session";
import { isDocumentAdmin } from "@/lib/permissions/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTimeExact, getOrgSettings } from "@/lib/settings";
import { trailLabel } from "@/lib/documents/trail";

export const metadata: Metadata = { title: "Deleted Papers" };

type Row = { id: string; tracking_number: string; title: string; reference_number: string | null; province_office: string | null; status: string;
  department_name: string | null; deleted_at: string; deleted_by_name: string | null; deletion_reason: string | null };

// Administrators / Super Administrators only. The role is checked here, and list_deleted_documents() checks it
// again inside the database and limits an Administrator to the departments they belong to.
export default async function DeletedPapersPage() {
  const user = await requireUser();
  if (!isDocumentAdmin(user.roleKey)) redirect("/forbidden");
  const org = await getOrgSettings();
  const { data, error } = await createAdminClient().rpc("list_deleted_documents", { p_actor: user.id });
  if (error && isSetupError(error.code)) return (<><PageHeader title="Deleted Papers" /><SetupNotice code={error.code} what="20261201000950_done_status_and_soft_delete.sql" /></>);
  const rows = (data ?? []) as Row[];

  return (
    <>
      <PageHeader title="Deleted Papers" description="Papers removed from active records by an administrator. They are kept, with their full history, and can be restored." />
      {error && <p role="alert" className="mb-4 text-sm text-destructive">Could not load deleted papers: {error.message}</p>}
      <Card>
        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center"><Trash2 className="size-6 text-muted-foreground" aria-hidden="true" /><p className="text-sm font-medium">No papers have been deleted</p></div>
        ) : (
          <Table className="min-w-[900px]">
            <THead><TR><TH>Tracking no.</TH><TH>Document</TH><TH>Provincial office</TH><TH>Status when deleted</TH><TH>Deleted</TH><TH>Deleted by</TH><TH>Reason</TH></TR></THead>
            <TBody>{rows.map((r) => (
              <TR key={r.id}>
                <TD className="whitespace-nowrap font-medium"><Link className="text-primary hover:underline" href={`/deleted-papers/${r.id}`}>{r.tracking_number}</Link></TD>
                <TD className="max-w-64"><span className="block truncate" title={r.title}>{r.title}</span>{r.reference_number && <span className="block text-xs text-muted-foreground">Ref. {r.reference_number}</span>}</TD>
                <TD>{r.province_office ?? "—"}</TD><TD>{trailLabel(r.status)}</TD>
                <TD className="whitespace-nowrap text-muted-foreground">{formatDateTimeExact(r.deleted_at, org.timezone)}</TD>
                <TD>{r.deleted_by_name ?? "—"}</TD><TD className="max-w-64 whitespace-pre-wrap break-words">{r.deletion_reason ?? "—"}</TD>
              </TR>))}</TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
