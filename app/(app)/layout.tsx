import { redirect } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { requireUser } from "@/lib/auth/session";
import { getOrgSettings } from "@/lib/settings";
import { createClient } from "@/lib/supabase/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser(); // signed-out or inactive users never reach any child page
  if (user.mustChangePassword) redirect("/change-password"); // forced first-login change
  const org = await getOrgSettings();

  const supabase = await createClient();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("is_read", false);

  return (
    <div className="min-h-screen">
      <Sidebar permissions={user.permissions} roleKey={user.roleKey} orgName={org.name} />
      <div className="lg:pl-64 print:pl-0">
        <Topbar user={user} orgName={org.name} unread={count ?? 0} />
        <main id="content" className="mx-auto w-full max-w-7xl p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
