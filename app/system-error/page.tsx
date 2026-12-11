import type { Metadata } from "next";
import Link from "next/link";
import { ServerCrash } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "System configuration problem" };

// Shown when the account lookup fails because of the SYSTEM (e.g. database not fully migrated),
// instead of wrongly telling a valid user they "have no access".
export default async function SystemErrorPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  const ref = (code ?? "unknown").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 24) || "unknown";
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-lg text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive"><ServerCrash className="size-6" aria-hidden="true" /></span>
        <h1 className="mt-4 text-2xl font-semibold">The system could not read your account</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You are signed in correctly, but the application and its database are out of step (for example, a database
          migration has not been applied). Nothing is wrong with your password or permissions.
        </p>
        <p className="mt-4 rounded-md border bg-muted px-3 py-2 text-left text-sm">
          <strong>Administrator:</strong> run <code className="rounded bg-card px-1">npm run db:check</code> to list the missing
          migrations, apply them in order, then reload. Reference: <code className="rounded bg-card px-1">{ref}</code>. The full error is in the server log.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button asChild><Link href="/dashboard">Try again</Link></Button>
          <Button asChild variant="outline"><Link href="/auth/end-session?reason=signed-out">Sign out</Link></Button>
        </div>
      </div>
    </main>
  );
}
