import type { Metadata } from "next";
import Link from "next/link";
import { Building } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { SetupNotice, isSetupError } from "@/components/documents/setup-notice";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { TRAIL_COLUMNS, byOffice, type TrailRow } from "@/lib/documents/trail";

export const metadata: Metadata = { title: "Document Accountability" };

// Accountability for this process = which Provincial Government office holds what, and for how long.
export default async function AccountabilityPage() {
  await requirePermission(...MODULES.accountability.anyOf);
  const supabase = await createClient();
  const { data, error } = await supabase.from("paper_trail_v").select(TRAIL_COLUMNS).not("date_forwarded", "is", null).limit(5000);
  if (error && isSetupError(error.code)) return (<><PageHeader title="Document Accountability" /><SetupNotice code={error.code} /></>);
  const offices = byOffice((data ?? []) as unknown as TrailRow[]);

  return (
    <>
      <PageHeader title="Document Accountability" description="Which Provincial Government office holds our documents, how long they take to return them, and where problems are." />
      {error && <p role="alert" className="mb-4 text-sm text-destructive">Could not load: {error.message}</p>}
      <Card>
        {offices.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center"><Building className="size-6 text-muted-foreground" aria-hidden="true" /><p className="text-sm font-medium">No documents have been forwarded yet</p></div>
        ) : (
          <Table className="min-w-[860px]">
            <THead><TR><TH>Provincial Government office</TH><TH>Forwarded</TH><TH>Still outstanding</TH><TH>Oldest outstanding</TH><TH>Returned</TH><TH>Average turnaround</TH><TH>Open problems</TH></TR></THead>
            <TBody>{offices.map((o) => (
              <TR key={o.office}>
                <TD className="font-medium"><Link className="text-primary hover:underline" href={`/outgoing-documents?office=${encodeURIComponent(o.office)}`}>{o.office}</Link></TD>
                <TD className="tabular-nums">{o.forwarded}</TD><TD className="tabular-nums font-medium">{o.outstanding}</TD>
                <TD className="tabular-nums">{o.oldestOutstandingDays !== null ? `${o.oldestOutstandingDays} days` : "—"}</TD>
                <TD className="tabular-nums">{o.returned}</TD>
                <TD className="tabular-nums">{o.avgTurnaroundDays !== null ? `${o.avgTurnaroundDays} days` : "—"}</TD>
                <TD className="tabular-nums">{o.openIssues || "—"}</TD>
              </TR>))}</TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
