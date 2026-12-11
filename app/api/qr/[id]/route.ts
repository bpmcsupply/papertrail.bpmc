import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { writeAudit } from "@/lib/audit";
import { qrPng, trackingUrl } from "@/lib/qr";

/** PNG download of a document's QR code. Needs sign-in, qr.generate, and access to the document (RLS). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });

  const user = await getSessionUser();
  if (!user) return new NextResponse("Sign in required", { status: 401 });
  if (!user.permissions.includes("qr.generate")) return new NextResponse("Forbidden", { status: 403 });

  const supabase = await createClient();
  const { data: doc } = await supabase.from("documents").select("id, tracking_number").eq("id", id).maybeSingle();
  const { data: qr } = await supabase.from("document_qr_codes").select("token").eq("document_id", id).maybeSingle();
  if (!doc || !qr) return new NextResponse("Not found", { status: 404 });

  const png = await qrPng(await trackingUrl((qr as { token: string }).token));
  await writeAudit({ userId: user.id, action: "qr.downloaded", module: "qr", recordId: id, details: { tracking_number: (doc as { tracking_number: string }).tracking_number } });

  const filename = `${(doc as { tracking_number: string }).tracking_number}.png`.replace(/[^\w.-]/g, "_");
  return new NextResponse(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" },
  });
}
