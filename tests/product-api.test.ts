import { describe, expect, it } from "vitest";
import { canOpenPath, effectivePermissions } from "@/lib/auth/permissions";
import { keyFromHeaders } from "@/lib/public-api/keys";
import { importBody, listQuery, parseProductPatch } from "@/lib/public-api/schema";

const KEY = `pk_${"a".repeat(43)}`;

describe("product API: PATCH body", () => {
  it("returns only the fields that were sent, with no default values", () => {
    expect(parseProductPatch({ title: "  New title " })).toEqual({ ok: true, patch: { title: "New title" }, fields: ["title"] });
    expect(parseProductPatch({ seo: { metaTitle: "T" } })).toEqual({ ok: true, patch: { seo: { metaTitle: "T" } }, fields: ["seo"] });
  });
  it("ignores read-only fields but refuses unknown ones", () => {
    expect(parseProductPatch({ id: "x", price: 5, isFeatured: true })).toMatchObject({ ok: true, fields: ["isFeatured"] });
    expect(parseProductPatch({ titel: "x" })).toEqual({ ok: false, error: 'Unknown field "titel".' });
    expect(parseProductPatch({ constructor: "x" })).toMatchObject({ ok: false });
    expect(parseProductPatch({ seo: { nope: 1 } })).toEqual({ ok: false, error: 'Unknown field "seo.nope".' });
  });
  it("names the field that is wrong", () => {
    const r = parseProductPatch({ images: [{ url: "http://x.com/a.jpg" }] });
    expect(!r.ok && r.error).toMatch(/^images\.0\.url: /);
    expect(parseProductPatch({ status: "LIVE" })).toMatchObject({ ok: false });
  });
  it("needs an object with something to change", () => {
    for (const body of [null, [], "x", {}, { id: "x" }]) expect(parseProductPatch(body).ok).toBe(false);
  });
});

describe("product API: list query", () => {
  it("has defaults and caps the page size", () => {
    expect(listQuery.parse({})).toMatchObject({ page: 1, limit: 20, status: "published", view: "full" });
    expect(listQuery.parse({ limit: "500" }).limit).toBe(100);
    expect(listQuery.parse({ view: "ids" }).limit).toBe(1000);
  });
  it("refuses bad dates and unknown parameters", () => {
    expect(listQuery.safeParse({ updatedSince: "yesterday" }).success).toBe(false);
    expect(listQuery.safeParse({ pagee: "2" }).success).toBe(false);
  });
});

describe("product API: keys", () => {
  it("reads the key from either header", () => {
    expect(keyFromHeaders(new Headers({ authorization: `Bearer ${KEY}` }))).toBe(KEY);
    expect(keyFromHeaders(new Headers({ "x-api-key": KEY }))).toBe(KEY);
    expect(keyFromHeaders(new Headers({ authorization: "Bearer nope" }))).toBeNull();
    expect(keyFromHeaders(new Headers())).toBeNull();
  });
  it("shows the page to the owner only", () => {
    expect(canOpenPath({ role: "OWNER", permissions: effectivePermissions("OWNER", []) }, "/admin/api-keys")).toBe(true);
    expect(canOpenPath({ role: "ADMIN", permissions: effectivePermissions("ADMIN", []) }, "/admin/api-keys")).toBe(false);
  });
});

describe("product API: import body", () => {
  it("has defaults and a short search", () => {
    expect(importBody.parse({ keyword: " dehumidifier " })).toEqual({ keyword: "dehumidifier", store: "amazon", sort: "rated", limit: 1, reason: "" });
    expect(importBody.safeParse({ keyword: "x" }).success).toBe(false);
    expect(importBody.safeParse({ keyword: "fan", limit: 10 }).success).toBe(false);
  });
  it("refuses other stores and unknown fields", () => {
    expect(importBody.safeParse({ keyword: "fan", store: "ebay" }).success).toBe(false);
    expect(importBody.safeParse({ keyword: "fan", mode: "PUBLISH" }).success).toBe(false);
  });
});
