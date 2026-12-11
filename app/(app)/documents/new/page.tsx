import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { TrailRegisterForm } from "@/components/documents/trail-register-form";
import { Card, CardContent } from "@/components/ui/card";
import { requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getOrgSettings } from "@/lib/settings";
import { PRIORITIES } from "@/lib/documents/constants";
import { normalizeOffice, todayIn } from "@/lib/documents/trail";

export const metadata: Metadata = { title: "Record a document" };

export default async function NewDocumentPage() {
  const user = await requirePermission("documents.register");
  const supabase = await createClient();
  const org = await getOrgSettings();
  const [{ data: typeRows }, { data: deptRows }, { data: pri }, { data: officeRows }] = await Promise.all([
    supabase.from("document_types").select("id, name").eq("is_active", true).order("sort_order").order("name"),
    supabase.from("departments").select("id, name").eq("is_active", true).order("name"),
    supabase.from("system_settings").select("value").eq("key", "documents.default_priority").maybeSingle(),
    supabase.from("documents").select("recipient").not("recipient", "is", null).limit(1000), // previously used offices, for suggestions
  ]);
  const mine = new Set(user.departments.map((x) => x.id));
  const departments = ((deptRows ?? []) as { id: string; name: string }[]).filter((x) => user.isSuperAdmin || mine.has(x.id));
  const types = (typeRows ?? []) as { id: string; name: string }[];
  const prio = (pri as { value: string } | null)?.value;
  const seen = new Map<string, string>();
  for (const r of (officeRows ?? []) as { recipient: string }[]) { const k = normalizeOffice(r.recipient); if (k && !seen.has(k)) seen.set(k, r.recipient.trim()); }

  return (
    <>
      <PageHeader title="Record a document" description="Record a document the hospital is forwarding to the Provincial Government. You can track it here until the finished document comes back." />
      {departments.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm">You are not assigned to an active hospital department, so you cannot record documents. Ask an administrator to assign you to one.</CardContent></Card>
      ) : (
        <Card><CardContent className="pt-5">
          <TrailRegisterForm types={types} departments={departments} today={todayIn(org.timezone)} offices={[...seen.values()].sort((a, b) => a.localeCompare(b))}
            defaultDepartmentId={user.primaryDepartment && mine.has(user.primaryDepartment.id) ? user.primaryDepartment.id : departments[0].id}
            defaultPriority={(PRIORITIES as readonly string[]).includes(prio ?? "") ? (prio as string) : "Normal"} />
        </CardContent></Card>
      )}
    </>
  );
}
