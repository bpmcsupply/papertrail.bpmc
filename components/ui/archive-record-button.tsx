"use client";

import { ArchiveRestore, Trash2 } from "lucide-react";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { archiveDepartmentAction } from "@/app/(app)/departments/actions";
import { archiveProvincialDepartmentAction } from "@/app/(app)/provincial-departments/actions";

/** Delete (archive) / Restore button with a confirmation. The server action re-checks the role; this only decides what to show. */
export function ArchiveRecordButton({ id, kind, name, isActive }: {
  id: string; kind: "department" | "provincial"; name: string; isActive: boolean;
}) {
  const what = kind === "department" ? "department" : "provincial department";
  const action = (archive: boolean) => kind === "department" ? archiveDepartmentAction(id, archive) : archiveProvincialDepartmentAction(id, archive);
  return isActive ? (
    <ConfirmAction
      trigger={<><Trash2 /> Delete</>} variant="destructive"
      title={`Delete ${name}?`}
      description={<>This {what} will be archived: hidden from lists and dropdowns, but kept with its history. You can restore it later.</>}
      confirmLabel="Delete" action={() => action(true)}
    />
  ) : (
    <ConfirmAction
      trigger={<><ArchiveRestore /> Restore</>}
      title={`Restore ${name}?`} description={<>This {what} will be active again.</>}
      confirmLabel="Restore" action={() => action(false)}
    />
  );
}
