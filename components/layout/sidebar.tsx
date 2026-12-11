import Link from "next/link";
import { SidebarNav } from "./sidebar-nav";
import { BrandMark } from "./brand";

export function Sidebar({ permissions, roleKey, orgName }: { permissions: string[]; roleKey: string; orgName: string }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-sidebar text-sidebar-foreground lg:flex print:hidden">
      <Link href="/dashboard" className="flex h-16 items-center gap-3 px-5">
        <BrandMark />
        <span className="leading-tight">
          <span className="block text-sm font-semibold text-white">{orgName}</span>
          <span className="block text-xs text-sidebar-muted">Paper Trail System</span>
        </span>
      </Link>
      <SidebarNav permissions={permissions} roleKey={roleKey} />
    </aside>
  );
}
