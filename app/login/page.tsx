import type { Metadata } from "next";
import { ShieldCheck, QrCode, Hourglass } from "lucide-react";
import { LoginForm } from "./login-form";
import { HashSessionHandler } from "@/components/auth/hash-session-handler";
import { BrandMark } from "@/components/layout/brand";
import { safeNextPath } from "@/lib/utils";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, string> = {
  "signed-out": "You have been signed out.",
  "no-access": "Your session ended or your account has no access. Sign in again, or contact your administrator.",
  "no-role": "Your account has no role assigned yet. Contact your system administrator.",
  "no-profile": "Your sign-in is valid but no profile exists for it. Contact your system administrator.",
  inactive: "This account has been deactivated. Contact your system administrator.",
  "link-invalid": "That link is invalid or has expired. Request a new one.",
  "password-reset": "Your password was changed. Sign in with the new password.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reason?: string }> }) {
  const { next, reason } = await searchParams;
  const notice = reason ? NOTICES[reason] : undefined;

  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
      <section className="hidden flex-col justify-between bg-sidebar p-12 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-3">
          <BrandMark className="size-11" />
          <span className="text-lg font-semibold text-white">BPMC</span>
        </div>
        <div className="max-w-md">
          <h1 className="text-4xl font-semibold leading-tight text-white">Every document accounted for, from receipt to archive.</h1>
          <ul className="mt-8 space-y-4 text-sm">
            <li className="flex gap-3"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-sidebar-muted" aria-hidden="true" />Role-based access enforced in the database, not just the screen.</li>
            <li className="flex gap-3"><QrCode className="mt-0.5 size-5 shrink-0 text-sidebar-muted" aria-hidden="true" />Scan a QR label to see where a document is and who holds it.</li>
            <li className="flex gap-3"><Hourglass className="mt-0.5 size-5 shrink-0 text-sidebar-muted" aria-hidden="true" />Aging alerts surface delayed documents before they become critical.</li>
          </ul>
        </div>
        <p className="text-xs text-sidebar-muted">Paper Trail Management System</p>
      </section>

      <section className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <BrandMark className="bg-primary text-primary-foreground" />
            <span className="text-base font-semibold">BPMC Paper Trail</span>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
          <p className="mt-1 text-sm text-muted-foreground">Use the account your administrator created for you.</p>
          {notice && (
            <p role="status" className="mt-5 rounded-md border bg-accent px-3 py-2 text-sm text-accent-foreground">{notice}</p>
          )}
          <HashSessionHandler />
          <LoginForm next={safeNextPath(next)} />
        </div>
      </section>
    </main>
  );
}
