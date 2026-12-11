"use client";

import { RefreshCw } from "lucide-react";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { runAgingNowAction } from "@/app/(app)/aging-monitor/actions";

export function RunAgingButton() {
  return (
    <ConfirmAction
      trigger={<><RefreshCw /> Run the aging check now</>}
      title="Run the aging check now?"
      description="Looks at every document waiting at the Provincial Government and sends any alert that is due. Each alert is sent only once per document and step, so running it again is safe. The same check runs automatically every day."
      confirmLabel="Run check"
      action={runAgingNowAction}
    />
  );
}
