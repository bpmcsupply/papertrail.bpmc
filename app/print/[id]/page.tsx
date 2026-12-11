import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PrintButton } from "@/components/qr/print-button";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, getOrgSettings } from "@/lib/settings";
import { loadDepartments, loadTypes } from "@/lib/documents/lookups";
import { qrDataUrl, trackingUrl } from "@/lib/qr";
import { writeAudit } from "@/lib/audit";
import { trailLabel } from "@/lib/documents/trail";

export const metadata: Metadata = { title: "Print" };

// Outside the app shell so only the sheet/label prints. Needs sign-in, qr.generate and access to the document.
export default async function PrintPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mode?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const mode = (await searchParams).mode === "label" ? "label" : "sheet";
  if (!z.string().uuid().safeParse(id).success) notFound();
  if (!can(user, "qr.generate")) redirect("/forbidden");

  const supabase = await createClient();
  const { data } = await supabase.from("documents").select("id, tracking_number, title, document_type_id, originating_department_id, current_department_id, date_received, priority, confidentiality, sender, recipient, status, date_forwarded, date_returned").eq("id", id).maybeSingle();
  const { data: qr } = await supabase.from("document_qr_codes").select("token").eq("document_id", id).maybeSingle();
  if (!data || !qr) notFound();
  const d = data as { tracking_number: string; title: string; document_type_id: string | null; originating_department_id: string | null; current_department_id: string | null; date_received: string; priority: string; confidentiality: string; sender: string | null; recipient: string | null; status: string; date_forwarded: string | null; date_returned: string | null };

  const [org, depts, types] = await Promise.all([getOrgSettings(), loadDepartments(supabase), loadTypes(supabase)]);
  const img = await qrDataUrl(await trackingUrl((qr as { token: string }).token), mode === "label" ? 220 : 300);
  await writeAudit({ userId: user.id, action: mode === "label" ? "qr.label_printed" : "qr.sheet_printed", module: "qr", recordId: id, details: { tracking_number: d.tracking_number } });
  const generated = formatDateTime(new Date(), org.timezone);

  return (
    <main className="mx-auto max-w-[210mm] bg-white p-4 text-black print:p-0">
      <style>{`@page { size: ${mode === "label" ? "90mm 50mm" : "A4"}; margin: ${mode === "label" ? "3mm" : "14mm"}; } @media print { body { background: #fff !important; } }`}</style>
      <div className="mb-4 flex items-center gap-2 print:hidden">
        <PrintButton /><Button asChild variant="outline"><Link href={`/documents/${id}`}>Back to document</Link></Button>
        <Button asChild variant="ghost"><Link href={`/print/${id}?mode=${mode === "label" ? "sheet" : "label"}`}>Switch to {mode === "label" ? "tracking sheet" : "label"}</Link></Button>
      </div>

      {mode === "label" ? (
        <div className="flex h-[44mm] w-[84mm] items-center gap-3 border border-black p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img} alt={`QR code for ${d.tracking_number}`} className="size-[36mm]" />
          <div className="min-w-0 text-[9pt] leading-tight">
            <p className="text-[8pt] uppercase tracking-wide">{org.name}</p>
            <p className="my-1 text-[13pt] font-bold">{d.tracking_number}</p>
            <p className="line-clamp-3 break-words">{d.title}</p>
            <p className="mt-1">{formatDateTime(d.date_received, org.timezone)}</p>
            <p>{depts.get(d.originating_department_id ?? "")?.name}</p>
          </div>
        </div>
      ) : (
        <div className="text-[11pt]">
          <header className="flex items-start justify-between border-b-2 border-black pb-3">
            <div><p className="text-sm uppercase tracking-widest">{org.name}</p><h1 className="text-2xl font-bold">Document Tracking Sheet</h1><p className="mt-1 text-2xl font-bold tracking-wide">{d.tracking_number}</p></div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img} alt={`QR code for ${d.tracking_number}`} className="size-40" />
          </header>
          <table className="mt-4 w-full border-collapse text-sm">
            <tbody>
              {([["Title", d.title], ["Category", d.document_type_id ? types.get(d.document_type_id) : "—"], ["Sender", d.sender ?? "—"], ["Originating department", depts.get(d.originating_department_id ?? "")?.name ?? "—"], ["Received", formatDateTime(d.date_received, org.timezone)],
                ["Province office", d.recipient ?? "—"], ["Status", trailLabel(d.status)], ["Forwarded", d.date_forwarded ?? "Not yet"], ["Returned", d.date_returned ?? "Not yet"],
                ["Priority", d.priority], ["Confidentiality", d.confidentiality]] as [string, string | undefined][]).map(([k, v]) => (
                <tr key={k} className="border-b border-gray-400"><th className="w-48 py-1.5 pr-3 text-left font-semibold">{k}</th><td className="py-1.5">{v}</td></tr>))}
            </tbody>
          </table>
          <h2 className="mb-2 mt-6 font-semibold">Received / acknowledged by</h2>
          <table className="w-full border-collapse text-sm">
            <thead><tr className="border-b-2 border-black text-left"><th className="w-[40%] py-1.5 pr-3 font-semibold">Name</th><th className="w-[20%] py-1.5 pr-3 font-semibold">Date</th><th className="py-1.5 font-semibold">Signature</th></tr></thead>
            <tbody>{[0, 1, 2, 3, 4].map((i) => (<tr key={i} className="h-11 break-inside-avoid border-b border-gray-500"><td className="pr-3" /><td className="pr-3" /><td /></tr>))}</tbody>
          </table>
          <p className="mt-4 text-xs text-gray-600">Scan the QR code to see the live status. It opens only after sign-in and shows only what your role allows. Printed {generated} by {user.fullName}.</p>
        </div>
      )}
    </main>
  );
}
