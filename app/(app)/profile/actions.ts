"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorizeAction } from "@/lib/permissions";
import { ownProfileSchema } from "@/lib/validations/user";
import { toNull } from "@/lib/validations/common";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";

export async function updateOwnProfileAction(input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return fail(auth.error);
  const parsed = ownProfileSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");

  // User-scoped client: RLS limits this to the caller's own row and a column grant
  // limits it to name and contact number. Role, status and email cannot be touched here.
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.fullName, contact_number: toNull(parsed.data.contactNumber) })
    .eq("id", auth.user.id);
  if (error) return fail(dbMessage(error));

  revalidatePath("/", "layout");
  return ok("Profile updated.");
}
