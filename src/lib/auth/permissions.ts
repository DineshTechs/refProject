/**
 * What each admin account may do. Pure (no database, no server-only), so the
 * sidebar, the Team page and unit tests share the same rules as the server.
 *
 * Owner: everything, including the Team page (which is never a permission).
 * Admin: every permission below.
 * Product editor: products only (a fixed preset, kept for older accounts).
 * Custom: exactly the permissions the owner ticked on the Team page.
 */

export const PERMISSIONS = [
  { key: "products", label: "Products", text: "Import (single, bulk, scraper), add and edit products, and see their own imports." },
  { key: "products.delete", label: "Delete products", text: "Delete products from the All Products list.", needs: "products" },
  { key: "products.links", label: "Affiliate links on products", text: "See and change the Amazon, Flipkart and Myntra links of products, and whose tracking ID each carries.", needs: "products" },
  { key: "imports.all", label: "Everyone's imports", text: "See imports made by everyone, not just their own.", needs: "products" },
  { key: "categories", label: "Categories", text: "Add, edit and delete categories." },
  { key: "guides", label: "Buying guides and gift ideas", text: "Write, publish and delete guides." },
  { key: "comparisons", label: "Comparisons", text: "Write, publish and delete comparisons." },
  { key: "pages", label: "Pages", text: "Edit site pages such as About and Privacy." },
  { key: "inbox", label: "Inbox and subscribers", text: "Read contact messages and export newsletter subscribers." },
  { key: "analytics", label: "Affiliate analytics", text: "See clicks and earnings reports and export them." },
  { key: "affiliateIds", label: "Affiliate IDs", text: "Manage the site's Amazon and Flipkart affiliate IDs." },
  { key: "seo", label: "SEO manager", text: "SEO fixes, redirects and sitemaps." },
  { key: "settings", label: "Settings", text: "AI, Amazon, Flipkart, Myntra, Cuelinks and Website settings, including tracking tags and email, and AI usage." },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];
export type Role = "OWNER" | "ADMIN" | "EDITOR" | "CUSTOM";

export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.key);
const KNOWN = new Set<string>(ALL_PERMISSIONS);

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  EDITOR: "Product editor",
  CUSTOM: "Custom",
};

export const ROLE_TEXT: Record<Role, string> = {
  OWNER: "Everything, including the team.",
  ADMIN: "Everything except the team.",
  EDITOR: "Imports and edits products. Cannot delete products, see affiliate links, change settings or see analytics.",
  CUSTOM: "Only the sections you tick.",
};

/** Keeps known keys only, drops duplicates, and drops a sub-permission whose parent is missing. */
export function cleanPermissions(raw: readonly string[]): Permission[] {
  const set = new Set(raw.filter((k) => KNOWN.has(k)) as Permission[]);
  for (const p of PERMISSIONS) {
    if ("needs" in p && set.has(p.key) && !set.has(p.needs)) set.delete(p.key);
  }
  return ALL_PERMISSIONS.filter((k) => set.has(k));
}

/** The permissions an account actually has. */
export function effectivePermissions(role: Role, stored: readonly string[] | null | undefined): Permission[] {
  switch (role) {
    case "OWNER":
    case "ADMIN":
      return [...ALL_PERMISSIONS];
    case "EDITOR":
      return ["products"];
    case "CUSTOM":
      return cleanPermissions(stored ?? []);
    default:
      return [];
  }
}

export function hasPermission(admin: { permissions: readonly Permission[] }, perm: Permission): boolean {
  return admin.permissions.includes(perm);
}

/** Which permission opens each admin page (longest matching prefix wins). Pages not listed are open to everyone signed in. */
const PAGE_PERMISSIONS: [prefix: string, perm: Permission][] = [
  ["/admin/quick", "products"],
  ["/admin/import", "products"],
  ["/admin/scraper", "products"],
  ["/admin/ai-scraper", "products"],
  ["/admin/autopilot", "products"],
  ["/admin/products", "products"],
  ["/admin/import-history", "products"],
  ["/admin/categories", "categories"],
  ["/admin/guides", "guides"],
  ["/admin/comparisons", "comparisons"],
  ["/admin/pages/inbox", "inbox"],
  ["/admin/pages", "pages"],
  ["/admin/analytics", "analytics"],
  ["/admin/affiliate-ids", "affiliateIds"],
  ["/admin/seo", "seo"],
  ["/admin/settings", "settings"],
  ["/admin/ai-usage", "settings"],
];

export function permissionForPath(href: string): Permission | null {
  const path = href.split("?")[0];
  let best: [string, Permission] | null = null;
  for (const entry of PAGE_PERMISSIONS) {
    const [prefix] = entry;
    if ((path === prefix || path.startsWith(`${prefix}/`)) && (!best || prefix.length > best[0].length)) best = entry;
  }
  return best ? best[1] : null;
}

/** Pages that are never a permission: only the owner opens them. */
const OWNER_PAGES = ["/admin/team", "/admin/settings/telegram", "/admin/api-keys"];

/** Whether a sidebar link should show for this account. */
export function canOpenPath(admin: { role: Role; permissions: readonly Permission[] }, href: string): boolean {
  if (OWNER_PAGES.includes(href.split("?")[0])) return admin.role === "OWNER";
  const perm = permissionForPath(href);
  return perm === null || admin.permissions.includes(perm);
}
