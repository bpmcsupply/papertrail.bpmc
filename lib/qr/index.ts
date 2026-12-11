import "server-only";
import QRCode from "qrcode";
import { getAppUrl } from "@/lib/env";
import { headers } from "next/headers";

export const TOKEN_PATTERN = /^[0-9a-f]{32}$/;

/** The QR encodes ONLY this URL: a random 128-bit token, never document data. */
export async function trackingUrl(token: string): Promise<string> {
  const h = await headers();
  return `${getAppUrl(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto"))}/t/${token}`;
}

export async function qrDataUrl(url: string, width = 280): Promise<string> {
  return QRCode.toDataURL(url, { width, margin: 2, errorCorrectionLevel: "M", color: { dark: "#0f2557", light: "#ffffff" } });
}

export async function qrPng(url: string, width = 800): Promise<Buffer> {
  return QRCode.toBuffer(url, { width, margin: 3, errorCorrectionLevel: "M" });
}
