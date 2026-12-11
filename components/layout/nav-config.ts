import {
  LayoutDashboard, FileText, FileInput, FileOutput, BookOpen, Route, QrCode, Hourglass, UserCheck,
  Building2, Landmark, Users, ShieldCheck, ScrollText, Trash2, BarChart3, ScanLine, Timer, Bell, Settings, UserCircle,
  type LucideIcon,
} from "lucide-react";
import { MODULES, type ModuleSlug } from "@/lib/modules";
import type { Permission } from "@/lib/permissions/keys";

export type NavItem = { label: string; href: string; icon: LucideIcon; anyOf?: readonly Permission[]; /** visible only to these roles (display only; the server and database enforce it) */ roles?: readonly string[] };
export type NavSection = { heading: string; items: NavItem[] };

const mod = (slug: ModuleSlug, icon: LucideIcon, label?: string): NavItem => ({
  label: label ?? MODULES[slug].title,
  href: `/${slug}`,
  icon,
  anyOf: MODULES[slug].anyOf,
});

export const NAV: NavSection[] = [
  {
    heading: "Main",
    items: [{ label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, anyOf: ["dashboard.view"] }],
  },
  {
    heading: "Document management",
    items: [
      mod("paper-trail", FileText),
      mod("incoming-documents", FileInput),
      mod("outgoing-documents", FileOutput),
      mod("document-registry", BookOpen),
      mod("document-routing", Route),
    ],
  },
  {
    heading: "Tracking and monitoring",
    items: [mod("qr-tracking", QrCode), mod("aging-monitor", Hourglass), mod("accountability", UserCheck)],
  },
  {
    heading: "Administration",
    items: [
      mod("departments", Building2),
      mod("provincial-departments", Landmark),
      mod("users", Users),
      mod("roles", ShieldCheck),
      mod("audit-trail", ScrollText),
      { label: "Deleted Papers", href: "/deleted-papers", icon: Trash2, roles: ["super_admin", "admin"] },
    ],
  },
  {
    heading: "Reports",
    items: [mod("reports", BarChart3), mod("reports/qr-scans", ScanLine), mod("reports/aging", Timer)],
  },
  {
    heading: "System",
    items: [
      { label: "Notifications", href: "/notifications", icon: Bell },
      mod("settings", Settings),
      { label: "User Profile", href: "/profile", icon: UserCircle },
    ],
  },
];

/** Visibility only. The server re-checks every page and action; RLS re-checks every query. */
export function visibleNav(permissions: readonly string[], roleKey?: string): NavSection[] {
  return NAV.map((section) => ({
    ...section,
    items: section.items.filter((i) => (!i.anyOf || i.anyOf.some((p) => permissions.includes(p))) && (!i.roles || (!!roleKey && i.roles.includes(roleKey)))),
  })).filter((s) => s.items.length > 0);
}
