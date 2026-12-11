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
import { ACTION_LABELS } from "@/lib/documents/constants";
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

  // The paper's real history, oldest first. Row Level Security applies: only movements this person may see are printed.
  const { data: txRows } = await supabase.from("document_transactions")
    .select("id, action, from_status, to_status, from_department_id, to_department_id, performed_by_name, performed_by_department_name, remarks, created_at")
    .eq("document_id", id).order("created_at", { ascending: true }).order("id").limit(200);
  const events = (txRows ?? []) as { id: string; action: string; from_status: string | null; to_status: string | null; from_department_id: string | null; to_department_id: string | null; performed_by_name: string | null; performed_by_department_name: string | null; remarks: string | null; created_at: string }[];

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
          <h2 className="mb-2 mt-6 font-semibold">Timeline</h2>
          {events.length === 0 ? <p className="text-sm text-gray-600">No movements have been recorded yet.</p> : (
            <ol className="relative ml-2 border-l-2 border-black pl-5">
              {events.map((e) => {
                const route = e.from_department_id || e.to_department_id ? `${depts.get(e.from_department_id ?? "")?.name ?? "—"} → ${depts.get(e.to_department_id ?? "")?.name ?? "—"}` : null;
                const change = e.to_status && e.to_status !== e.from_status ? `${e.from_status ? trailLabel(e.from_status) + " → " : ""}${trailLabel(e.to_status)}` : null;
                return (
                  <li key={e.id} className="relative break-inside-avoid pb-4 last:pb-0">
                    <span className="absolute -left-[27px] top-1 size-3 rounded-full border-2 border-black bg-white" aria-hidden="true" />
                    <p className="text-xs text-gray-700">{formatDateTime(e.created_at, org.timezone)}</p>
                    <p className="text-sm font-semibold">{ACTION_LABELS[e.action] ?? e.action.replaceAll("_", " ")}{change ? <span className="font-normal"> · {change}</span> : null}</p>
                    {route && <p className="text-xs">{route}</p>}
                    <p className="text-xs text-gray-700">By {e.performed_by_name ?? "—"}{e.performed_by_department_name ? `, ${e.performed_by_department_name}` : ""}</p>
                    {e.remarks && <p className="mt-0.5 whitespace-pre-wrap break-words text-xs italic">“{e.remarks}”</p>}
                  </li>
                );
              })}
            </ol>
          )}
          <p className="mt-4 text-xs text-gray-600">Timeline as of the print time. Scan the QR code to see the live status. It opens only after sign-in and shows only what your role allows. Printed {generated} by {user.fullName}.</p>
        </div>
      )}
    </main>
  );
}
