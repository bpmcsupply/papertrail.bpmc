"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { visibleNav } from "./nav-config";
import { logoutAction } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";

export function SidebarNav({ permissions, roleKey, onNavigate }: { permissions: string[]; roleKey: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  const sections = visibleNav(permissions, roleKey);

  return (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 pb-4">
      {sections.map((section) => (
        <div key={section.heading} className="mt-5 first:mt-2">
          <p className="px-3 pb-1.5 text-xs font-medium text-sidebar-muted">{section.heading}</p>
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                      active
                        ? "bg-sidebar-active font-medium text-white"
                        : "text-sidebar-foreground/85 hover:bg-sidebar-active/60 hover:text-white",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <form action={logoutAction} className="mt-5">
        <button
          type="submit"
          className="flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/85 transition-colors hover:bg-sidebar-active/60 hover:text-white"
        >
          <LogOut className="size-4 shrink-0" aria-hidden="true" />
          Logout
        </button>
      </form>
    </nav>
  );
}
