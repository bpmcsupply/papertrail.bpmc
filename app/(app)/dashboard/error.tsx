"use client";
import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("[dashboard]", error.digest ?? "", error.message); }, [error]);
  return (
    <div role="alert" className="mx-auto mt-16 max-w-md rounded-xl border bg-card p-8 text-center">
      <AlertTriangle className="mx-auto size-8 text-amber-600" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-semibold">The dashboard could not be loaded</h1>
      <p className="mt-1 text-sm text-muted-foreground">Nothing was changed. Try again; if it keeps happening, give your administrator this reference: <code>{error.digest ?? "none"}</code></p>
      <Button className="mt-4" onClick={reset}>Try again</Button>
    </div>
  );
}
