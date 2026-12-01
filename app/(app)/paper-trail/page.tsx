import type { Metadata } from "next";
import { ModulePage } from "@/components/layout/module-page";
import { MODULES } from "@/lib/modules";

export const metadata: Metadata = { title: MODULES["paper-trail"].title };

export default function Page() {
  return <ModulePage slug="paper-trail" />;
}
