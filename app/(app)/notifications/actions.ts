"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { authorizeAction } from "@/lib/permissions";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";
import { createClient } from "@/lib/supabase/server";

export async function markAllNotificationsRead(): Promise<void> {
  const user = await requireUser();
  const supabase = await createClient();
  // RLS + column grant: a user can only flip is_read/read_at on their own rows.
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .eq("is_read", false);
  if (error) throw new Error("Could not mark notifications as read.");
  revalidatePath("/", "layout");
}

export async function saveNotificationPrefsAction(input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return fail(auth.error);
  const parsed = z.object({ inApp: z.boolean(), email: z.boolean() }).safeParse(input);
  if (!parsed.success) return fail("Invalid preferences.");

  // User-scoped client: RLS lets a user write only their own row.
  const supabase = await createClient();
  const { error } = await supabase.from("notification_preferences")
    .upsert({ user_id: auth.user.id, in_app: parsed.data.inApp, email: parsed.data.email }, { onConflict: "user_id" });
  if (error) return fail(dbMessage(error));
  revalidatePath("/notifications");
  return ok("Notification preferences saved.");
}
