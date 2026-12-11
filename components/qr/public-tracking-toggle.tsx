"use client";
import { Globe, GlobeLock } from "lucide-react";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { setPublicTrackingAction } from "@/app/(app)/documents/actions";

export function PublicTrackingToggle({ docId, enabled, globalEnabled, allowed }: { docId: string; enabled: boolean; globalEnabled: boolean; allowed: boolean }) {
  if (!globalEnabled) return <p className="text-xs text-muted-foreground">Public tracking is turned off for the whole system (System settings).</p>;
  if (!allowed && !enabled) return <p className="text-xs text-muted-foreground">Confidential and restricted documents can never be publicly tracked.</p>;
  return enabled ? (
    <ConfirmAction trigger={<><GlobeLock /> Turn off public tracking</>} title="Turn off public tracking?" description="Scanning the QR code will require sign-in again." confirmLabel="Turn off" action={() => setPublicTrackingAction(docId, false)} />
  ) : (
    <ConfirmAction trigger={<><Globe /> Allow public status tracking</>} title="Allow public status tracking?"
      description="Anyone who scans the QR code, without signing in, will see only: tracking number, category, date received, current department and status. No title, people, remarks or files."
      confirmLabel="Allow" action={() => setPublicTrackingAction(docId, true)} />
  );
}
