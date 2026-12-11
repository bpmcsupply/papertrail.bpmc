import type { Metadata } from "next";
import Link from "next/link";
import { HashSessionHandler } from "@/components/auth/hash-session-handler";
import { BrandMark } from "@/components/layout/brand";

export const metadata: Metadata = { title: "Verifying link" };

// Landing page for emailed password-reset links that carry their tokens in the URL fragment.
export default function AuthCallbackPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3"><BrandMark className="bg-primary text-primary-foreground" /><span className="text-base font-semibold">BPMC Paper Trail</span></div>
        <h1 className="text-xl font-semibold">Checking your link</h1>
        <HashSessionHandler />
        <noscript><p className="mt-4 text-sm">JavaScript is required to complete this step.</p></noscript>
        <p className="mt-6 text-sm text-muted-foreground">Nothing happening? <Link href="/forgot-password" className="text-primary underline">Request a new link</Link> or <Link href="/login" className="text-primary underline">go to sign in</Link>.</p>
      </div>
    </main>
  );
}
