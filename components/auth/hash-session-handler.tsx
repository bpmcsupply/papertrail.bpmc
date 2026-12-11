"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createBrowserSupabase } from "@/lib/supabase/client";

/**
 * Supabase's default recovery email delivers the session in the URL *fragment*
 * (#access_token=…&type=recovery), which a server can never see. This component
 * reads it, establishes the session cookie, and sends the user to choose a password.
 * It also turns "link expired / already used" errors into a readable message.
 */
export function HashSessionHandler() {
  const [state, setState] = useState<{ kind: "idle" | "working" | "error"; message?: string }>({ kind: "idle" });
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    if (!hash.has("access_token") && !hash.has("error") && !hash.has("error_code")) return;
    ran.current = true;

    // Never leave tokens sitting in the address bar / history.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);

    if (hash.has("error") || hash.has("error_code")) {
      const expired = hash.get("error_code") === "otp_expired";
      setState({
        kind: "error",
        message: expired
          ? "This reset link has expired or was already used. Links work once, and some email programs open them automatically. Request a new link and open it yourself."
          : "This link could not be used. Request a new password reset link.",
      });
      return;
    }

    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");
    if (hash.get("type") !== "recovery" || !accessToken || !refreshToken) return;

    setState({ kind: "working" });
    createBrowserSupabase()
      .auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
      .then(({ error }) => {
        if (error) setState({ kind: "error", message: "This link could not be used. Request a new password reset link." });
        else window.location.replace("/change-password");
      });
  }, []);

  if (state.kind === "idle") return null;
  if (state.kind === "working") return <p role="status" className="mt-5 rounded-md border bg-accent px-3 py-2 text-sm text-accent-foreground">Verifying your link…</p>;
  return (
    <div role="alert" className="mt-5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {state.message} <Link href="/forgot-password" className="font-medium underline">Request a new link</Link>
    </div>
  );
}
