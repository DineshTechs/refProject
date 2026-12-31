import {
  BadgeIndianRupee,
  BarChart3,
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
  Inbox,
  KeyRound,
  LayoutDashboard,
  Link2,
  Package,
  Rocket,
  ScanSearch,
  Search,
  Send,
  Settings,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  UserCog,
  Users,
  WandSparkles,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { canOpenPath, type Permission, type Role } from "@/lib/auth/permissions";

/** Who is looking at the menu: links they may not open are hidden. */
export type NavAccess = { role: Role; permissions: Permission[] };

export type NavPage = { href: string; label: string; icon: LucideIcon };
/** One line in the menu. With `tabs`, it opens the first tab and the tabs show at the top of those pages. */
export type NavEntry = NavPage & { tabs?: NavPage[] };
export type NavSection = { title: string | null; entries: NavEntry[] };

const ADD_TABS: NavPage[] = [
  { href: "/admin/import", label: "Import Product", icon: DownloadCloud },
  { href: "/admin/import/bulk", label: "Bulk Import", icon: Files },
  { href: "/admin/scraper", label: "Product Scraper", icon: ScanSearch },
  { href: "/admin/ai-scraper", label: "AI Bulk Scraper", icon: Sparkles },
  { href: "/admin/import-history", label: "Import History", icon: History },
];

const GUIDE_TABS: NavPage[] = [
  { href: "/admin/guides", label: "Buying Guides", icon: BookOpen },
  { href: "/admin/guides?kind=gift", label: "Gift Ideas", icon: Gift },
  { href: "/admin/guides/auto", label: "Auto-create Guides", icon: WandSparkles },
];

const STORE_TABS: NavPage[] = [
  { href: "/admin/settings/amazon", label: "Amazon", icon: ShoppingCart },
  { href: "/admin/settings/flipkart", label: "Flipkart", icon: ShoppingBag },
  { href: "/admin/settings/myntra", label: "Myntra", icon: Shirt },
  { href: "/admin/settings/cuelinks", label: "Cuelinks", icon: Link2 },
];

const AI_TABS: NavPage[] = [
  { href: "/admin/settings/ai", label: "AI Settings", icon: Bot },
  { href: "/admin/ai-usage", label: "AI Usage", icon: Gauge },
];

export const ADMIN_NAV: NavSection[] = [
  {
    title: null,
    entries: [
      { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
      { href: "/admin/quick", label: "Quick Controls", icon: Zap },
    ],
  },
  {
    title: "Products",
    entries: [
      { href: "/admin/products", label: "All Products", icon: Package },
      { href: "/admin/import", label: "Add Products", icon: DownloadCloud, tabs: ADD_TABS },
      { href: "/admin/autopilot", label: "Autopilot", icon: Rocket },
      { href: "/admin/categories", label: "Categories", icon: FolderTree },
    ],
  },
  {
    title: "Content",
    entries: [
      { href: "/admin/guides", label: "Guides & Gifts", icon: BookOpen, tabs: GUIDE_TABS },
      { href: "/admin/comparisons", label: "Comparisons", icon: Columns3 },
      { href: "/admin/pages", label: "Pages", icon: FileText },
      { href: "/admin/pages/inbox", label: "Inbox", icon: Inbox },
    ],
  },
  {
    title: "Traffic & earnings",
    entries: [
      { href: "/admin/analytics", label: "Affiliate Analytics", icon: BarChart3 },
      { href: "/admin/seo", label: "SEO Manager", icon: Search },
      { href: "/admin/affiliate-ids", label: "Affiliate IDs", icon: BadgeIndianRupee },
      { href: "/admin/settings/amazon", label: "Stores", icon: Store, tabs: STORE_TABS },
    ],
  },
  {
    title: "Settings",
    entries: [
      { href: "/admin/settings/website", label: "Website Settings", icon: Settings },
      { href: "/admin/settings/ai", label: "AI", icon: Bot, tabs: AI_TABS },
      { href: "/admin/settings/telegram", label: "Telegram Bot", icon: Send },
      { href: "/admin/api-keys", label: "Product API", icon: KeyRound },
      { href: "/admin/team", label: "Team", icon: Users },
      { href: "/admin/account", label: "My Account", icon: UserCog },
    ],
  },
];

/** The menu for this account: closed pages, and sections left empty by that, are dropped. */
export function visibleNav(access: NavAccess): NavSection[] {
  return ADMIN_NAV.map((section) => ({
    ...section,
    entries: section.entries.flatMap((entry): NavEntry[] => {
      if (!entry.tabs) return canOpenPath(access, entry.href) ? [entry] : [];
      const tabs = entry.tabs.filter((t) => canOpenPath(access, t.href));
      return tabs.length ? [{ ...entry, href: tabs[0].href, tabs }] : [];
    }),
  })).filter((section) => section.entries.length);
}

/** Every page as its own link, for screens that show them all at once. */
export function entryPages(entry: NavEntry): NavPage[] {
  return entry.tabs ?? [entry];
}

/** The menu line a page belongs to: the one with the longest matching address. */
export function activeEntry(sections: NavSection[], pathname: string): NavEntry | null {
  let best: { entry: NavEntry; length: number } | null = null;
  for (const entry of sections.flatMap((s) => s.entries)) {
    for (const page of entryPages(entry)) {
      const path = page.href.split("?")[0];
      // Every admin page starts with /admin, so the dashboard only matches itself.
      const matches = pathname === path || (path !== "/admin" && pathname.startsWith(`${path}/`));
      if (matches && (!best || path.length > best.length)) best = { entry, length: path.length };
    }
  }
  return best?.entry ?? null;
}

/** The open tab, or null on pages below a tab (such as one guide's editor), where the tabs are not shown. */
export function activeTab(entry: NavEntry | null, pathname: string, kind: string | null): NavPage | null {
  const here = entry?.tabs?.filter((t) => t.href.split("?")[0] === pathname) ?? [];
  return here.find((t) => t.href === `${pathname}?kind=${kind}`) ?? here.find((t) => !t.href.includes("?")) ?? null;
}
