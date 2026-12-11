import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ProvincialForm } from "@/components/provincial/provincial-form";
import { can, requirePermission } from "@/lib/permissions";
import { isDocumentAdmin } from "@/lib/permissions/roles";
import { ArchiveRecordButton } from "@/components/ui/archive-record-button";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Provincial department" };

export default async function ProvincialDepartmentPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("provincial_departments.view", "provincial_departments.manage");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.from("provincial_departments").select("id, name, code, description, contact_person, contact_number, contact_email, is_active").eq("id", id).maybeSingle();
  if (error) return <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">The provincial department could not be loaded ({error.code ?? "error"}).</p>;
  if (!data) notFound();
  const d = data as { id: string; name: string; code: string | null; description: string | null; contact_person: string | null; contact_number: string | null; contact_email: string | null; is_active: boolean };
  const { count } = await supabase.from("documents").select("id", { count: "exact", head: true }).ilike("recipient", d.name.replace(/[%_\\]/g, "\\$&"));
  const manage = can(user, "provincial_departments.manage");

  return (
    <>
      <Link href="/provincial-departments" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All provincial departments</Link>
      <PageHeader title={d.name} description={`${count ?? 0} paper(s) recorded for this department that you can see.`} actions={<div className="flex items-center gap-2"><Badge variant={d.is_active ? "accent" : "secondary"}>{d.is_active ? "Active" : "Archived"}</Badge>{manage && isDocumentAdmin(user.roleKey) && <ArchiveRecordButton id={d.id} kind="provincial" name={d.name} isActive={d.is_active} />}</div>} />
      <Card><CardContent className="pt-5">
        {manage ? (
          <ProvincialForm id={d.id} nameLocked={(count ?? 0) > 0 ? "Papers already use this name, so it cannot be changed. Deactivate it and add a new entry instead." : null}
            initial={{ name: d.name, code: d.code ?? "", description: d.description ?? "", contactPerson: d.contact_person ?? "", contactNumber: d.contact_number ?? "", contactEmail: d.contact_email ?? "", isActive: d.is_active }} />
        ) : (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {([["Code", d.code], ["Contact person", d.contact_person], ["Contact number", d.contact_number], ["Contact email", d.contact_email], ["Notes", d.description]] as [string, string | null][]).map(([k, v]) => (
              <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v || "—"}</dd></div>))}
          </dl>
        )}
      </CardContent></Card>
    </>
  );
}
