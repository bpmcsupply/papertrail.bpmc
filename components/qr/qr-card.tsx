import Link from "next/link";
import { Download, Printer, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shows the document's QR code. The code holds only a random link token, never document data. */
export function QrCard({ docId, dataUrl, trackingNumber, canGenerate }: { docId: string; dataUrl: string; trackingNumber: string; canGenerate: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={dataUrl} alt={`QR code for ${trackingNumber}`} width={176} height={176} className="size-44 rounded-md border bg-white" />
      <div className="space-y-2 text-center sm:text-left">
        <p className="text-sm text-muted-foreground">Scan to open this document. You will be asked to sign in, and you only see what your role allows.</p>
        {canGenerate && (
          <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
            <Button asChild size="sm" variant="outline"><a href={`/api/qr/${docId}`}><Download /> PNG</a></Button>
            <Button asChild size="sm" variant="outline"><Link href={`/print/${docId}?mode=sheet`} target="_blank"><Printer /> Tracking sheet</Link></Button>
            <Button asChild size="sm" variant="outline"><Link href={`/print/${docId}?mode=label`} target="_blank"><Tag /> Label</Link></Button>
          </div>
        )}
      </div>
    </div>
  );
}
