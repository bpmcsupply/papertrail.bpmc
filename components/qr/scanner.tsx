"use client";

import { callAction } from "@/lib/actions/client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, CameraOff, Loader2, Search } from "lucide-react";
import { lookupTrackingAction } from "@/app/(app)/documents/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const TOKEN_IN_URL = /\/t\/([0-9a-f]{32})(?:[/?#]|$)/;
type ScannerHandle = { stop: () => Promise<void>; clear: () => void; isScanning: boolean };

export function QrScanner() {
  const [state, setState] = useState<"idle" | "starting" | "scanning" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const scanner = useRef<ScannerHandle | null>(null);
  const handled = useRef(false);

  const stop = async () => {
    const s = scanner.current;
    scanner.current = null;
    if (s) { try { if (s.isScanning) await s.stop(); s.clear(); } catch { /* already stopped */ } }
  };
  useEffect(() => () => { void stop(); }, []);

  const start = async () => {
    setState("starting"); setMessage(null); handled.current = false;
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const instance = new Html5Qrcode("qr-reader");
      scanner.current = instance as unknown as ScannerHandle;
      await instance.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.75); return { width: s, height: s }; } },
        (text) => {
          if (handled.current) return;
          // Only the random token is used; the host in the scanned URL is ignored, so a scan can never redirect off-site.
          const token = TOKEN_IN_URL.exec(text)?.[1];
          if (!token) { setMessage("That is not a BPMC document QR code."); return; }
          handled.current = true;
          void stop().then(() => window.location.assign(`/t/${token}?src=camera`));
        },
        () => { /* per-frame decode misses are normal */ },
      );
      setState("scanning");
    } catch {
      await stop();
      setState("error");
      setMessage("The camera could not start. Allow camera access in your browser (a secure https:// or localhost address is required), or use the tracking number box below.");
    }
  };

  return (
    <div className="space-y-4">
      <div id="qr-reader" className="mx-auto w-full max-w-sm overflow-hidden rounded-lg border bg-muted [&_video]:w-full" aria-label="Camera view" />
      {state === "idle" || state === "error" ? (
        <div className="flex justify-center"><Button type="button" size="lg" onClick={start}><Camera /> {state === "error" ? "Try the camera again" : "Start scanning"}</Button></div>
      ) : state === "starting" ? (
        <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Starting camera…</p>
      ) : (
        <div className="flex justify-center"><Button type="button" variant="outline" onClick={() => { void stop(); setState("idle"); }}><CameraOff /> Stop camera</Button></div>
      )}
      {message && <p role="alert" className="text-center text-sm text-destructive">{message}</p>}
    </div>
  );
}

export function ManualLookup() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => {
      e.preventDefault();
      startTransition(async () => {
        const res = await callAction(() => lookupTrackingAction(value));
        if (!res.ok) return void toast.error(res.error);
        router.push(`/documents/${res.data!.id}`);
      });
    }}>
      <label htmlFor="tn" className="sr-only">Tracking number</label>
      <Input id="tn" value={value} onChange={(e) => setValue(e.target.value)} placeholder="BPMC-2026-000001" autoCapitalize="characters" autoComplete="off" />
      <Button type="submit" variant="secondary" disabled={pending || value.trim() === ""}>{pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />} Find</Button>
    </form>
  );
}
