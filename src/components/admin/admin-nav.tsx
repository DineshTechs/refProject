"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ScanSearch,
  BarChart3,
  BadgeIndianRupee,
  BookOpen,
  Bot,
  Columns3,
  DownloadCloud,
  FileText,
  Files,
  FolderTree,
  Gift,
  History,
  LayoutDashboard,
  Menu,
  Package,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  UserCog,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

export type NavRole = "OWNER" | "ADMIN" | "EDITOR";

// Pages a product editor may open; every other item needs an owner or admin.
const EDITOR_PAGES = new Set(["/admin", "/admin/import", "/admin/import/bulk", "/admin/scraper", "/admin/products", "/admin/import-history", "/admin/account"]);

export const ADMIN_NAV = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/admin/import", label: "Import Product", icon: DownloadCloud, exact: true },
  { href: "/admin/import/bulk", label: "Bulk Import", icon: Files },
  { href: "/admin/scraper", label: "Amazon Scraper", icon: ScanSearch },
  { href: "/admin/products", label: "All Products", icon: Package },
  { href: "/admin/categories", label: "Categories", icon: FolderTree },
  { href: "/admin/guides", label: "Buying Guides", icon: BookOpen },
  { href: "/admin/guides?kind=gift", label: "Gift Ideas", icon: Gift },
  { href: "/admin/comparisons", label: "Comparisons", icon: Columns3 },
  { href: "/admin/pages", label: "Pages", icon: FileText },
  { href: "/admin/analytics", label: "Affiliate Analytics", icon: BarChart3 },
  { href: "/admin/affiliate-ids", label: "Affiliate IDs", icon: BadgeIndianRupee },
  { href: "/admin/seo", label: "SEO Manager", icon: Search },
  { href: "/admin/import-history", label: "Import History", icon: History },
  { href: "/admin/settings/ai", label: "AI Settings", icon: Bot },
  { href: "/admin/settings/amazon", label: "Amazon API Settings", icon: ShoppingCart },
  { href: "/admin/settings/flipkart", label: "Flipkart Settings", icon: ShoppingBag },
  { href: "/admin/settings/website", label: "Website Settings", icon: Settings },
  { href: "/admin/team", label: "Team", icon: Users },
  { href: "/admin/account", label: "My Account", icon: UserCog },
] as const;

function visibleFor(role: NavRole) {
  return ADMIN_NAV.filter((item) => {
    if (item.href === "/admin/team") return role === "OWNER";
    return role !== "EDITOR" || EDITOR_PAGES.has(item.href);
  });
}

function NavLinks({ role, onNavigate }: { role: NavRole; onNavigate?: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const giftTab = pathname.startsWith("/admin/guides") && searchParams.get("kind") === "gift";
  return (
    <nav className="flex flex-col gap-0.5 p-2">
      {visibleFor(role).map((item) => {
        const active =
          item.href === "/admin/guides?kind=gift"
            ? giftTab
            : item.href === "/admin/guides"
              ? pathname.startsWith(item.href) && !giftTab
              : "exact" in item && item.exact
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors",
              active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AdminSidebar({ role }: { role: NavRole }) {
  return (
    <aside className="hidden w-60 shrink-0 border-r bg-background lg:block">
      <div className="sticky top-0 max-h-screen overflow-y-auto">
        <div className="flex h-14 items-center border-b px-5 font-semibold">Affiliate Admin</div>
        <NavLinks role={role} />
      </div>
    </aside>
  );
}

export function AdminMobileNav({ role }: { role: NavRole }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-64 p-0">
        <SheetTitle className="flex h-14 items-center border-b px-5">Affiliate Admin</SheetTitle>
        <NavLinks role={role} />
      </SheetContent>
    </Sheet>
  );
}
