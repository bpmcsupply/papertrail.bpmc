import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ChangePasswordForm } from "./change-password-form";
import { BrandMark } from "@/components/layout/brand";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Choose a new password" };

// Deliberately outside the (app) group: reachable by users who must change their
// password before they may use the rest of the system.
export default async function ChangePasswordPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?reason=link-invalid");

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <BrandMark className="bg-primary text-primary-foreground" />
          <span className="text-base font-semibold">BPMC Paper Trail</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
        <p className="mt-1 text-sm text-muted-foreground">Use at least 12 characters, including a letter and a number.</p>
        <ChangePasswordForm />
      </div>
    </main>
  );
}
