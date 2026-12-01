"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorizeAction } from "@/lib/permissions";
import { PERMISSIONS } from "@/lib/permissions/keys";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";

export async function saveRolePermissionsAction(roleId: string, keys: string[]): Promise<ActionResult> {
  const auth = await authorizeAction("permissions.manage");
  if (!auth.ok) return fail(auth.error);
  if (!auth.user.isSuperAdmin) return fail("Only a Super Administrator can change role permissions.");
  if (!z.string().uuid().safeParse(roleId).success) return fail("Invalid role.");
  const known = new Set<string>(PERMISSIONS);
  if (!Array.isArray(keys) || keys.some((k) => !known.has(k))) return fail("Unknown permission.");

  const { error } = await createAdminClient().rpc("admin_set_role_permissions", {
    p_actor: auth.user.id, p_role: roleId, p_keys: [...new Set(keys)],
  });
  if (error) return fail(dbMessage(error));
  revalidatePath("/roles", "layout");
  return ok("Role permissions saved. They apply to users on their next page load.");
}
