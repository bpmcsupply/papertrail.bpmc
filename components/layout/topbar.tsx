import Link from "next/link";
import { Bell, Building2, Search } from "lucide-react";
import { MobileNav } from "./mobile-nav";
import { UserMenu } from "./user-menu";
import { BrandMark } from "./brand";
import { Input } from "@/components/ui/input";
import type { SessionUser } from "@/types";

export function Topbar({ user, orgName, unread }: { user: SessionUser; orgName: string; unread: number }) {
  const dept = user.primaryDepartment;
  return (
    <header className="sticky top-0 z-30 print:hidden border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
      <div className="flex h-16 items-center gap-2 px-3 sm:px-5">
        <MobileNav permissions={user.permissions} roleKey={user.roleKey} orgName={orgName} />

        <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5 lg:hidden">
          <BrandMark className="bg-primary text-primary-foreground" />
          <span className="hidden truncate text-sm font-semibold sm:block">Paper Trail Management System</span>
        </Link>
        <p className="hidden truncate text-sm font-semibold text-primary lg:block">{orgName} Paper Trail Management System</p>

        <form action="/document-registry" role="search" className="ml-auto hidden max-w-md flex-1 md:block">
          <label htmlFor="global-search" className="sr-only">Search documents</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="global-search" name="q" type="search" placeholder="Search tracking number, title, sender…" className="pl-9" />
          </div>
        </form>

        <div className="ml-auto flex items-center gap-1 md:ml-2">
          <Link
            href="/document-registry"
            aria-label="Search documents"
            className="inline-flex size-11 items-center justify-center rounded-md hover:bg-accent md:hidden"
          >
            <Search className="size-5" />
          </Link>

          {dept && (
            <span
              className="hidden items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground xl:inline-flex"
              title="Your current department"
            >
              <Building2 className="size-3.5" aria-hidden="true" /> {dept.name}
            </span>
          )}

          <Link
            href="/notifications"
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            className="relative inline-flex size-11 items-center justify-center rounded-md hover:bg-accent md:size-10"
          >
            <Bell className="size-5" />
            {unread > 0 && (
              <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-destructive-foreground">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Link>

          <UserMenu fullName={user.fullName} roleName={user.roleName} email={user.email} />
        </div>
      </div>
    </header>
  );
}
