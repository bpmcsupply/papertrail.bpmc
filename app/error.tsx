"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        The request could not be completed. Try again, and if it keeps happening, give your administrator this
        reference: <code className="rounded bg-muted px-1.5 py-0.5">{error.digest ?? "none"}</code>
      </p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
