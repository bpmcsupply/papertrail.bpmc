"use client";

import { KeyRound, UserCheck, UserX } from "lucide-react";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { sendPasswordResetAction, setUserActiveAction } from "@/app/(app)/users/actions";

export function UserActionButtons({
  userId, name, email, isActive, isSelf, canManage, canReset,
}: { userId: string; name: string; email: string; isActive: boolean; isSelf: boolean; canManage: boolean; canReset: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {canReset && (
        <ConfirmAction
          trigger={<><KeyRound /> Send password reset</>}
          title="Send a password reset link?"
          description={<>A reset link will be emailed to <strong>{email}</strong>. Their current password keeps working until they use it.</>}
          confirmLabel="Send link"
          action={() => sendPasswordResetAction(userId)}
        />
      )}
      {canManage && !isSelf && (isActive ? (
        <ConfirmAction
          trigger={<><UserX /> Delete (deactivate)</>} variant="destructive"
          title={`Deactivate ${name}?`}
          description="They will be signed out of new sessions and cannot sign in. Their history and documents are kept; reassign any documents they hold."
          confirmLabel="Deactivate account"
          action={() => setUserActiveAction(userId, false)}
        />
      ) : (
        <ConfirmAction
          trigger={<><UserCheck /> Activate</>}
          title={`Activate ${name}?`} description="The user will be able to sign in again with their existing password."
          confirmLabel="Activate account"
          action={() => setUserActiveAction(userId, true)}
        />
      ))}
    </div>
  );
}
