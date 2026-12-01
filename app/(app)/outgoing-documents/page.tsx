import type { Metadata } from "next";
import { ModulePage } from "@/components/layout/module-page";
import { MODULES } from "@/lib/modules";

export const metadata: Metadata = { title: MODULES["outgoing-documents"].title };

export default function Page() {
  return <ModulePage slug="outgoing-documents" />;
}
