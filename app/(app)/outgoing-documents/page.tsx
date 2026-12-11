import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { TrailList } from "@/components/documents/trail-list";
import { Button } from "@/components/ui/button";
import { can, requirePermission } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";

export const metadata: Metadata = { title: "Outgoing Documents" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(...MODULES["outgoing-documents"].anyOf);
  const sp = await searchParams;
  return (
    <>
      <PageHeader title="Outgoing Documents" description="Documents forwarded to the Provincial Government that have not come back yet, longest outstanding first."
        actions={can(user, "documents.register") ? <Button asChild><Link href="/documents/new"><Plus /> Record a document</Link></Button> : undefined} />
      <TrailList basePath="/outgoing-documents" sp={sp} preset="with_province" />
    </>
  );
}
