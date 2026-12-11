"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { authorizeAction } from "@/lib/permissions";
import { categorySchema, generalSettingsSchema, scheduleSchema, thresholdsSchema } from "@/lib/validations/settings";
import { toNull } from "@/lib/validations/common";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";

export async function saveGeneralSettingsAction(input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction("settings.manage");
  if (!auth.ok) return fail(auth.error);
  const parsed = generalSettingsSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;

  const by = auth.user.id;
  const rows = [
    { key: "org.name", value: v.orgName },
    { key: "org.address", value: v.orgAddress },
    { key: "org.contact", value: { email: v.orgEmail, phone: v.orgPhone } },
    { key: "org.timezone", value: v.timezone },
    { key: "tracking.format", value: { prefix: v.trackingPrefix, padding: v.trackingPadding } },
    { key: "documents.default_priority", value: v.defaultPriority },
    { key: "transfers.require_acceptance", value: v.requireAcceptance },
    { key: "aging.working_days", value: { enabled: v.workingDaysEnabled, days: [...new Set(v.workingDays)].sort() } },
    { key: "notifications.email_enabled", value: v.emailNotifications },
    { key: "public_tracking.enabled", value: v.publicTracking },
  ].map((r) => ({ ...r, updated_by: by }));

  // User-scoped client: RLS (settings.manage) applies and the audit trigger records who changed what.
  const supabase = await createClient();
  const { error } = await supabase.from("system_settings").upsert(rows, { onConflict: "key" });
  if (error) return fail(dbMessage(error));

  revalidatePath("/", "layout");
  return ok("Settings saved. A new tracking format applies to documents registered from now on.");
}

export async function saveCategoryAction(id: string | null, input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction("categories.manage");
  if (!auth.ok) return fail(auth.error);
  if (id !== null && !z.string().uuid().safeParse(id).success) return fail("Invalid category.");
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;

  const supabase = await createClient();
  const values = { name: v.name, description: toNull(v.description), sort_order: v.sortOrder, is_active: v.isActive, updated_by: auth.user.id };
  const { error } = id
    ? await supabase.from("document_types").update(values).eq("id", id)
    : await supabase.from("document_types").insert({ ...values, created_by: auth.user.id });
  if (error) return fail(dbMessage(error));

  revalidatePath("/settings/categories");
  return ok(id ? "Category updated." : "Category added.");
}

export async function saveThresholdsAction(input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction("aging.configure");
  if (!auth.ok) return fail(auth.error);
  const parsed = thresholdsSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the values and try again.");

  const admin = createAdminClient();
  const { data: existing } = await admin.from("aging_threshold_settings").select("key").order("sort_order");
  const keys = ((existing ?? []) as { key: string }[]).map((r) => r.key);
  const given = parsed.data.rows;
  if (keys.length !== given.length || keys.some((k, i) => given[i].key !== k)) return fail("The aging categories changed. Reload the page and try again.");

  // Lower bounds are derived so the ranges can never overlap or leave a gap.
  let expectedMin = 0;
  const rows: { key: string; label: string; color: string; min_days: number; max_days: number | null }[] = [];
  for (let i = 0; i < given.length; i++) {
    const r = given[i];
    const last = i === given.length - 1;
    if (!last && (r.maxDays === null || r.maxDays < expectedMin)) {
      return fail(`"${r.label}" must end on or after day ${expectedMin}.`);
    }
    rows.push({ key: r.key, label: r.label, color: r.color, min_days: expectedMin, max_days: last ? null : r.maxDays });
    if (!last) expectedMin = (r.maxDays as number) + 1;
  }

  const { error } = await admin.rpc("admin_save_thresholds", { p_actor: auth.user.id, p_rows: rows });
  if (error) return fail(dbMessage(error));
  revalidatePath("/settings/aging");
  return ok("Aging thresholds saved. Categories update automatically.");
}

export async function saveScheduleAction(input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction("aging.configure");
  if (!auth.ok) return fail(auth.error);
  const parsed = scheduleSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the schedule and try again.");

  const admin = createAdminClient();
  const { data } = await admin.from("system_settings").select("value").eq("key", "aging.notification_schedule").maybeSingle();
  const current = ((data as { value: Record<string, unknown>[] } | null)?.value ?? []) as { key: string }[];
  const byKey = new Map(current.map((r) => [r.key, r]));
  const given = parsed.data.rules;
  if (given.length !== current.length || given.some((r) => !byKey.has(r.key))) return fail("The schedule changed. Reload the page and try again.");
  if (given.some((r, i) => i > 0 && r.day <= given[i - 1].day)) return fail("Days must increase from one step to the next.");

  // Keep fixed fields (what each step marks / escalates); only day and recipients are editable.
  const merged = given.map((r) => ({ ...byKey.get(r.key), day: r.day, notify: r.notify }));
  const { error } = await admin.rpc("admin_save_schedule", { p_actor: auth.user.id, p_value: merged });
  if (error) return fail(dbMessage(error));
  revalidatePath("/settings/aging");
  return ok("Notification schedule saved.");
}
