import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { canOpenPath, ALL_PERMISSIONS } from "@/lib/auth/permissions";
import { storeQuerySchema } from "@/lib/scraper/query-schema";
import { STORES } from "@/lib/scraper/stores";
import { INIT_DATA_TTL_MS, safeAdminPath, verifyInitData } from "@/lib/telegram/init-data";
import { choiceQuery, decodeChoice, encodeChoice, FIND_COUNTS, readProductText } from "@/lib/telegram/parse";

const TOKEN = "123456789:test-token";
const NOW = 1_790_000_000_000;

function signed(fields: Record<string, string>, token = TOKEN) {
  const check = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const hash = crypto.createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}
const fields = (over: Record<string, string> = {}) => ({
  auth_date: String(NOW / 1000),
  query_id: "AAE",
  signature: "abc_-",
  user: JSON.stringify({ id: 42, first_name: "A & B = ü" }),
  ...over,
});

describe("mini app sign-in data", () => {
  it("accepts data signed with the bot's token", () => {
    expect(verifyInitData(signed(fields()), TOKEN, NOW)).toBe("42");
  });
  it("refuses data that is changed, signed by another bot, or unsigned", () => {
    expect(verifyInitData(signed(fields()).replace("42", "43"), TOKEN, NOW)).toBeNull();
    expect(verifyInitData(signed(fields(), "other"), TOKEN, NOW)).toBeNull();
    expect(verifyInitData(new URLSearchParams(fields()).toString(), TOKEN, NOW)).toBeNull();
    expect(verifyInitData(signed(fields(), ""), "", NOW)).toBeNull();
  });
  it("refuses old data, data from the future, and data without a date or user", () => {
    expect(verifyInitData(signed(fields()), TOKEN, NOW + INIT_DATA_TTL_MS + 1000)).toBeNull();
    expect(verifyInitData(signed(fields()), TOKEN, NOW - 120_000)).toBeNull();
    expect(verifyInitData(signed(fields({ auth_date: "x" })), TOKEN, NOW)).toBeNull();
    expect(verifyInitData(signed(fields({ user: "{}" })), TOKEN, NOW)).toBeNull();
    expect(verifyInitData(signed(fields({ user: "{" })), TOKEN, NOW)).toBeNull();
  });
});

describe("mini app start page", () => {
  it("only opens admin pages", () => {
    expect(safeAdminPath("/admin/products/abc?tab=seo")).toBe("/admin/products/abc?tab=seo");
    expect(safeAdminPath("/admin")).toBe("/admin");
    for (const bad of ["", null, "https://evil.com", "//evil.com", "/administrator", "/admin/../go/1", "/admin/\\evil", "javascript:alert(1)"]) {
      expect(safeAdminPath(bad)).toBe("/admin/quick");
    }
  });
});

describe("product links in messages", () => {
  it("reads a link and the name the store app shares with it", () => {
    expect(readProductText("Check this out: boAt Airdopes 141 Bluetooth Earbuds https://amzn.in/d/abc123")).toEqual({
      inputs: ["https://amzn.in/d/abc123"],
      title: "boAt Airdopes 141 Bluetooth Earbuds",
    });
    expect(readProductText("Take a look at this Prestige Electric Kettle 1.5 L on Flipkart\nhttps://dl.flipkart.com/s/abc")).toEqual({
      inputs: ["https://dl.flipkart.com/s/abc"],
      title: "Prestige Electric Kettle 1.5 L",
    });
  });
  it("reads several links and ASINs, without repeats or names", () => {
    expect(readProductText("https://www.amazon.in/dp/B0ABCDEFGH, https://www.amazon.in/dp/B0ABCDEFGH\nB0ZZZZZZZ1")).toEqual({
      inputs: ["https://www.amazon.in/dp/B0ABCDEFGH", "B0ZZZZZZZ1"],
    });
  });
  it("keeps the affiliate tag and ignores other sites and plain words", () => {
    expect(readProductText("http://www.amazon.in/dp/B0ABCDEFGH?tag=me-21").inputs).toEqual(["https://www.amazon.in/dp/B0ABCDEFGH?tag=me-21"]);
    expect(readProductText("https://example.com/dp/B0ABCDEFGH wireless earbuds").inputs).toEqual([]);
    expect(readProductText("https://amazon.in.evil.com/dp/B0ABCDEFGH").inputs).toEqual([]);
  });
});

describe("find choices in buttons", () => {
  it("survives the round trip, fits in a button and makes a valid search for every option", () => {
    for (const store of ["amazon", "flipkart"] as const)
      for (const count of FIND_COUNTS)
        for (let trend = 0; trend < STORES[store].trends.length; trend++)
          for (let dept = 0; dept < STORES[store].departments.length; dept++)
            for (const kind of ["q", "t"] as const) {
              const c = { kind, store, count, publish: true, trend, dept };
              expect(`fo:${encodeChoice(c)}`.length).toBeLessThanOrEqual(64);
              expect(decodeChoice(encodeChoice(c))).toEqual(c);
              expect(storeQuerySchema.safeParse(choiceQuery(c, "earbuds")).success).toBe(true);
            }
  });
  it("refuses made-up data", () => {
    expect(decodeChoice("q.x.10.d.0.0")).toBeNull();
    expect(decodeChoice("t.f.99.d.98.99")).toEqual({ kind: "t", store: "flipkart", count: 10, publish: false, trend: 0, dept: 0 });
  });
});

it("shows the Telegram Bot page to owners only", () => {
  expect(canOpenPath({ role: "OWNER", permissions: ALL_PERMISSIONS }, "/admin/settings/telegram")).toBe(true);
  expect(canOpenPath({ role: "ADMIN", permissions: ALL_PERMISSIONS }, "/admin/settings/telegram")).toBe(false);
});
