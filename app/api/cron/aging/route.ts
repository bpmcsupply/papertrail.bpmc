import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedCron } from "@/lib/cron/auth";
import { runAgingProcessing } from "@/lib/aging/run";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Daily job (see vercel.json). Authenticated by CRON_SECRET; does not depend on any browser being open. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured on the server" }, { status: 500 });
  if (!isAuthorizedCron(request.headers.get("authorization"), secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const result = await runAgingProcessing();
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
