import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { DepartmentForm } from "@/components/departments/department-form";
import { requirePermission } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "New department" };

export default async function NewDepartmentPage() {
  await requirePermission("departments.manage");
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name").eq("is_active", true).order("full_name").limit(500);
  const headOptions = (data ?? []).map((p: { id: string; full_name: string }) => ({ id: p.id, name: p.full_name }));

  return (
    <>
      <PageHeader title="New department" description="The department becomes available everywhere as soon as it is saved." />
      <Card><CardContent className="pt-5">
        <DepartmentForm id={null} headOptions={headOptions}
          initial={{ name: "", code: "", description: "", headId: "", contactEmail: "", contactNumber: "", isActive: true }} />
      </CardContent></Card>
    </>
  );
}
