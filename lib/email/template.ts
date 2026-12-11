export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export type EmailContent = { title: string; body: string | null; link: string | null };

/**
 * Builds the email. `maskBody` is used for Confidential / Restricted documents: document titles
 * and details never leave the system by email, only a prompt to sign in.
 */
export function buildEmail(n: EmailContent & { maskBody: boolean }, appUrl: string, orgName: string) {
  const body = n.maskBody ? "Sign in to view the details of this document." : n.body ?? "";
  const url = n.link && n.link.startsWith("/") ? `${appUrl.replace(/\/+$/, "")}${n.link}` : null;
  const subject = `[${orgName}] ${n.title}`.replace(/[\r\n]+/g, " ").slice(0, 200);
  const text = `${n.title}\n\n${body}${url ? `\n\nOpen: ${url}` : ""}\n\n— ${orgName} Paper Trail`;
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;color:#10204a">` +
    `<h2 style="margin:0 0 12px;font-size:18px">${escapeHtml(n.title)}</h2>` +
    `<p style="margin:0 0 16px;line-height:1.5">${escapeHtml(body)}</p>` +
    (url ? `<p><a href="${escapeHtml(url)}" style="background:#0f2557;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Open in Paper Trail</a></p>` : "") +
    `<p style="margin-top:24px;font-size:12px;color:#5b6785">You receive this because you opted in to email notifications. Change this in Notifications → Preferences.</p></div>`;
  return { subject, html, text };
}
