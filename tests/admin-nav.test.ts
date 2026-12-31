import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ADMIN_NAV, activeEntry, activeTab, entryPages, visibleNav } from "@/components/admin/nav";
import { ALL_PERMISSIONS } from "@/lib/auth/permissions";

const owner = visibleNav({ role: "OWNER", permissions: ALL_PERMISSIONS });
const labelAt = (path: string) => activeEntry(owner, path)?.label;

describe("admin menu", () => {
  it("links only to pages that exist, each once", () => {
    const hrefs = ADMIN_NAV.flatMap((s) => s.entries.flatMap(entryPages)).map((p) => p.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const href of hrefs) {
      expect(existsSync(`src/app/admin/(panel)${href.split("?")[0].slice("/admin".length)}/page.tsx`), href).toBe(true);
    }
  });

  it("highlights the menu line a page belongs to", () => {
    expect(labelAt("/admin")).toBe("Dashboard");
    expect(labelAt("/admin/import/bulk")).toBe("Add Products");
    expect(labelAt("/admin/import-history/abc")).toBe("Add Products");
    expect(labelAt("/admin/pages/abc")).toBe("Pages");
    expect(labelAt("/admin/pages/inbox")).toBe("Inbox");
    expect(labelAt("/admin/settings/cuelinks")).toBe("Stores");
    expect(labelAt("/admin/ai-usage")).toBe("AI");
  });

  it("picks the open tab, and none on pages below it", () => {
    const guides = activeEntry(owner, "/admin/guides");
    expect(activeTab(guides, "/admin/guides", null)?.label).toBe("Buying Guides");
    expect(activeTab(guides, "/admin/guides", "gift")?.label).toBe("Gift Ideas");
    expect(activeTab(guides, "/admin/guides/auto", null)?.label).toBe("Auto-create Guides");
    expect(activeTab(guides, "/admin/guides/abc", null)).toBeNull();
  });

  it("hides closed pages and empty sections", () => {
    const nav = visibleNav({ role: "CUSTOM", permissions: ["inbox"] });
    expect(nav.flatMap((s) => s.entries.map((e) => e.label))).toEqual(["Dashboard", "Inbox", "My Account"]);
    expect(nav.map((s) => s.title)).toEqual([null, "Content", "Settings"]);
    const admin = visibleNav({ role: "ADMIN", permissions: ALL_PERMISSIONS }).flatMap((s) => s.entries.map((e) => e.label));
    expect(admin).toContain("Stores");
    expect(admin).not.toContain("Team");
  });
});
