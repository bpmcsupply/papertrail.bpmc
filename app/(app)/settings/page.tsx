import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GeneralSettingsForm } from "@/components/settings/general-settings-form";
import { Card, CardContent } from "@/components/ui/card";
import { can, requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { PRIORITIES, type GeneralSettingsInput } from "@/lib/validations/settings";

export const metadata: Metadata = { title: "General settings" };

export default async function SettingsPage() {
  const user = await requirePermission(...MODULES.settings.anyOf);
  if (!can(user, "settings.manage")) redirect(can(user, "categories.manage") ? "/settings/categories" : "/settings/aging");

  const supabase = await createClient();
  const { data, error } = await supabase.from("system_settings").select("key, value");
  const s = new Map(((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]));
  const str = (k: string, d: string) => (typeof s.get(k) === "string" ? (s.get(k) as string) : d);
  const bool = (k: string, d: boolean) => (typeof s.get(k) === "boolean" ? (s.get(k) as boolean) : d);
  const obj = (k: string) => (s.get(k) && typeof s.get(k) === "object" ? (s.get(k) as Record<string, unknown>) : {});

  const contact = obj("org.contact");
  const fmt = obj("tracking.format");
  const wd = obj("aging.working_days");
  const priority = str("documents.default_priority", "Normal");

  const initial: GeneralSettingsInput = {
    orgName: str("org.name", "BPMC"),
    orgAddress: str("org.address", ""),
    orgEmail: typeof contact.email === "string" ? contact.email : "",
    orgPhone: typeof contact.phone === "string" ? contact.phone : "",
    timezone: str("org.timezone", "Asia/Manila"),
    trackingPrefix: typeof fmt.prefix === "string" ? fmt.prefix : "BPMC",
    trackingPadding: typeof fmt.padding === "number" ? fmt.padding : 6,
    defaultPriority: (PRIORITIES as readonly string[]).includes(priority) ? (priority as GeneralSettingsInput["defaultPriority"]) : "Normal",
    requireAcceptance: bool("transfers.require_acceptance", false),
    workingDaysEnabled: wd.enabled === true,
    workingDays: Array.isArray(wd.days) ? (wd.days as number[]) : [1, 2, 3, 4, 5],
    emailNotifications: bool("notifications.email_enabled", false),
    publicTracking: bool("public_tracking.enabled", false),
  };
  const timezones = Intl.supportedValuesOf("timeZone");
  if (!timezones.includes(initial.timezone)) timezones.unshift(initial.timezone);

  return (
    <Card><CardContent className="pt-5">
      {error && <p role="alert" className="mb-4 text-sm text-destructive">Could not load settings: {error.message}</p>}
      <GeneralSettingsForm initial={initial} timezones={timezones} />
    </CardContent></Card>
  );
}
