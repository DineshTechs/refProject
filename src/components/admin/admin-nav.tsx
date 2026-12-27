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
  Gauge,
  Gift,
  History,
  KeyRound,
  LayoutDashboard,
  Menu,
  Package,
  Rocket,
  Search,
  Send,
  Settings,
  ShoppingBag,
  Shirt,
  ShoppingCart,
  Sparkles,
  UserCog,
  Users,
  Zap,
  Link2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { canOpenPath, type Permission, type Role } from "@/lib/auth/permissions";

/** Who is looking at the sidebar: links they may not open are hidden. */
export type NavAccess = { role: Role; permissions: Permission[] };

export const ADMIN_NAV = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/admin/quick", label: "Quick Controls", icon: Zap },
  { href: "/admin/import", label: "Import Product", icon: DownloadCloud, exact: true },
  { href: "/admin/import/bulk", label: "Bulk Import", icon: Files },
  { href: "/admin/scraper", label: "Product Scraper", icon: ScanSearch },
  { href: "/admin/ai-scraper", label: "AI Bulk Scraper", icon: Sparkles },
  { href: "/admin/autopilot", label: "Autopilot", icon: Rocket },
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
  { href: "/admin/ai-usage", label: "AI Usage", icon: Gauge },
  { href: "/admin/settings/amazon", label: "Amazon API Settings", icon: ShoppingCart },
  { href: "/admin/settings/flipkart", label: "Flipkart Settings", icon: ShoppingBag },
  { href: "/admin/settings/myntra", label: "Myntra Settings", icon: Shirt },
  { href: "/admin/settings/cuelinks", label: "Cuelinks Settings", icon: Link2 },
  { href: "/admin/settings/website", label: "Website Settings", icon: Settings },
  { href: "/admin/settings/telegram", label: "Telegram Bot", icon: Send },
  { href: "/admin/api-keys", label: "Product API", icon: KeyRound },
  { href: "/admin/team", label: "Team", icon: Users },
  { href: "/admin/account", label: "My Account", icon: UserCog },
] as const;

export function visibleNav(access: NavAccess) {
  return ADMIN_NAV.filter((item) => canOpenPath(access, item.href));
}

function NavLinks({ access, onNavigate }: { access: NavAccess; onNavigate?: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const giftTab = pathname.startsWith("/admin/guides") && searchParams.get("kind") === "gift";
  return (
    <nav className="flex flex-col gap-0.5 p-2">
      {visibleNav(access).map((item) => {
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

export function AdminSidebar({ access }: { access: NavAccess }) {
  return (
    <aside className="hidden w-60 shrink-0 border-r bg-background lg:block">
      <div className="sticky top-0 max-h-screen overflow-y-auto">
        <div className="flex h-14 items-center border-b px-5 font-semibold">Affiliate Admin</div>
        <NavLinks access={access} />
      </div>
    </aside>
  );
}

export function AdminMobileNav({ access }: { access: NavAccess }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-64 p-0">
        <SheetTitle className="flex h-14 items-center border-b px-5">Affiliate Admin</SheetTitle>
        <NavLinks access={access} />
      </SheetContent>
    </Sheet>
  );
}
