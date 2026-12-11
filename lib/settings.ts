import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type OrgSettings = { name: string; timezone: string };

/** Organization name and timezone from system_settings (database-driven). */
export const getOrgSettings = cache(async (): Promise<OrgSettings> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("system_settings")
    .select("key, value")
    .in("key", ["org.name", "org.timezone"]);
  const map = new Map((data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value]));
  return {
    name: typeof map.get("org.name") === "string" ? (map.get("org.name") as string) : "BPMC",
    timezone: typeof map.get("org.timezone") === "string" ? (map.get("org.timezone") as string) : "Asia/Manila",
  };
});

/** Date AND time down to the second, for the permanent history ("exact date and time"). */
export function formatDateTimeExact(value: string | Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "medium", timeZone }).format(typeof value === "string" ? new Date(value) : value);
  } catch {
    return new Date(value).toISOString();
  }
}

export function formatDateTime(value: string | Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone }).format(
      typeof value === "string" ? new Date(value) : value,
    );
  } catch {
    return new Date(value).toISOString();
  }
}
