"use client";

import { callAction } from "@/lib/actions/client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, FileText, Image as ImageIcon, Loader2, Paperclip, Trash2 } from "lucide-react";
import { confirmAttachmentAction, createUploadUrlAction, deleteAttachmentAction, getDownloadUrlAction } from "@/app/(app)/documents/actions";
import { ATTACHMENT_BUCKET, ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES, formatBytes } from "@/lib/documents/constants";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";

export type AttachmentView = { id: string; fileName: string; mimeType: string; size: number; uploadedBy: string; uploadedAt: string };

export function AttachmentsPanel({
  docId, items, canUpload, canDownload, canDelete, locked,
}: { docId: string; items: AttachmentView[]; canUpload: boolean; canDownload: boolean; canDelete: boolean; locked: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();

  const upload = async (file: File) => {
    if (!(file.type in ATTACHMENT_TYPES)) return void toast.error("Only PDF, Word (DOC/DOCX) and image (PNG/JPG/WEBP) files are allowed.");
    if (file.size > ATTACHMENT_MAX_BYTES) return void toast.error("Files must be 10 MB or smaller.");
    setUploading(true);
    try {
      const prep = await callAction(() => createUploadUrlAction(docId, { fileName: file.name, mimeType: file.type, size: file.size }));
      if (!prep.ok) return void toast.error(prep.error);
      // The file goes straight to private storage with a one-time signed token; it never passes through the app server.
      const { error } = await createBrowserSupabase().storage.from(ATTACHMENT_BUCKET).uploadToSignedUrl(prep.data!.path, prep.data!.token, file, { contentType: file.type });
      if (error) return void toast.error("The upload failed. Please try again.");
      const done = await callAction(() => confirmAttachmentAction(docId, prep.data!.path, file.name));
      if (!done.ok) return void toast.error(done.error);
      toast.success(done.message);
      router.refresh();
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  };

  const download = (id: string) => startTransition(async () => {
    const res = await callAction(() => getDownloadUrlAction(id));
    if (!res.ok) return void toast.error(res.error);
    window.location.assign(res.data!.url);
  });

  return (
    <div className="space-y-3">
      {items.length === 0 ? <p className="py-2 text-sm text-muted-foreground">No files attached.</p> : (
        <ul className="divide-y rounded-md border">
          {items.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2.5">
                {a.mimeType.startsWith("image/") ? <ImageIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                <div className="min-w-0"><p className="truncate text-sm font-medium" title={a.fileName}>{a.fileName}</p>
                  <p className="text-xs text-muted-foreground">{ATTACHMENT_TYPES[a.mimeType] ?? "File"} · {formatBytes(a.size)} · {a.uploadedBy} · {a.uploadedAt}</p></div>
              </div>
              <div className="flex gap-2">
                {canDownload && <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => download(a.id)}><Download /> Download</Button>}
                {canDelete && !locked && <ConfirmAction trigger={<><Trash2 /> Remove</>} variant="destructive" title="Remove this attachment?" description="The file is hidden from the document but retained in storage for the audit record." confirmLabel="Remove" action={() => deleteAttachmentAction(a.id)} />}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canUpload && !locked && (
        <div>
          <input ref={input} id="attach" type="file" className="sr-only" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <Button type="button" variant="outline" disabled={uploading} onClick={() => input.current?.click()}>
            {uploading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Paperclip aria-hidden="true" />} {uploading ? "Uploading…" : "Attach a file"}
          </Button>
          <p className="mt-1.5 text-xs text-muted-foreground">PDF, Word or image · up to 10 MB · stored privately</p>
        </div>
      )}
    </div>
  );
}
