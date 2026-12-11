import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { ProvincialForm } from "@/components/provincial/provincial-form";
import { requirePermission } from "@/lib/permissions";

export const metadata: Metadata = { title: "Add provincial department" };

export default async function NewProvincialDepartmentPage() {
  await requirePermission("provincial_departments.manage");
  return (
    <>
      <PageHeader title="Add provincial department" description="It appears in the dropdown as soon as it is saved." />
      <Card><CardContent className="pt-5">
        <ProvincialForm id={null} initial={{ name: "", code: "", description: "", contactPerson: "", contactNumber: "", contactEmail: "", isActive: true }} />
      </CardContent></Card>
    </>
  );
}
