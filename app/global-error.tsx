"use client";

// Last-resort error screen: renders when the root layout itself fails, so it supplies its own <html> and uses no app components or styles.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", margin: 0, padding: 24, textAlign: "center" }}>
        <main>
          <h1 style={{ fontSize: 24 }}>Something went wrong</h1>
          <p style={{ maxWidth: 420, color: "#475569" }}>
            The page could not be loaded. Try again; if it keeps happening, give your administrator this reference: <code>{error.digest ?? "none"}</code>
          </p>
          <button onClick={reset} style={{ padding: "8px 16px", fontSize: 14, cursor: "pointer" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
