import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, canOpenPath, cleanPermissions, effectivePermissions, permissionForPath } from "@/lib/auth/permissions";

describe("team permissions", () => {
  it("gives owners and admins everything, editors products only", () => {
    expect(effectivePermissions("OWNER", [])).toEqual(ALL_PERMISSIONS);
    expect(effectivePermissions("ADMIN", ["products"])).toEqual(ALL_PERMISSIONS);
    expect(effectivePermissions("EDITOR", ["settings"])).toEqual(["products"]);
  });

  it("uses only the stored, known permissions for custom accounts", () => {
    expect(effectivePermissions("CUSTOM", ["seo", "bogus", "categories", "seo"])).toEqual(["categories", "seo"]);
    expect(effectivePermissions("CUSTOM", [])).toEqual([]);
    expect(effectivePermissions("CUSTOM", null)).toEqual([]);
  });

  it("drops sub-permissions whose section is missing", () => {
    expect(cleanPermissions(["products.delete", "products.links", "imports.all"])).toEqual([]);
    expect(cleanPermissions(["products.delete", "products"])).toEqual(["products", "products.delete"]);
  });

  it("maps admin pages to the permission that opens them", () => {
    expect(permissionForPath("/admin/pages/inbox")).toBe("inbox");
    expect(permissionForPath("/admin/pages/abc")).toBe("pages");
    expect(permissionForPath("/admin/import/bulk")).toBe("products");
    expect(permissionForPath("/admin/import-history/1")).toBe("products");
    expect(permissionForPath("/admin/guides?kind=gift")).toBe("guides");
    expect(permissionForPath("/admin/settings/website")).toBe("settings");
    expect(permissionForPath("/admin")).toBeNull();
    expect(permissionForPath("/admin/account")).toBeNull();
  });

  it("shows the Team page to owners only", () => {
    expect(canOpenPath({ role: "OWNER", permissions: ALL_PERMISSIONS }, "/admin/team")).toBe(true);
    expect(canOpenPath({ role: "ADMIN", permissions: ALL_PERMISSIONS }, "/admin/team")).toBe(false);
    const custom = { role: "CUSTOM" as const, permissions: effectivePermissions("CUSTOM", ["guides"]) };
    expect(canOpenPath(custom, "/admin/guides")).toBe(true);
    expect(canOpenPath(custom, "/admin/products")).toBe(false);
    expect(canOpenPath(custom, "/admin/account")).toBe(true);
  });
});
