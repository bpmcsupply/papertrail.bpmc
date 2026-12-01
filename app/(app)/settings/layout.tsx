import { PageHeader } from "@/components/layout/page-header";
import { TabsNav } from "@/components/layout/tabs-nav";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const tabs = [
    can(user, "settings.manage") && { href: "/settings", label: "General" },
    can(user, "categories.manage") && { href: "/settings/categories", label: "Document categories" },
    (can(user, "aging.configure") || can(user, "settings.manage")) && { href: "/settings/aging", label: "Aging and alerts" },
  ].filter(Boolean) as { href: string; label: string }[];

  return (
    <>
      <PageHeader title="System settings" description="Organization details, document numbering, categories, aging thresholds and alert rules." />
      <TabsNav tabs={tabs} />
      {children}
    </>
  );
}
