import { describe, expect, it } from "vitest";
import { classifyPath, isBot, referrerHost, trafficSource, visitorHash } from "@/lib/analytics/track";
import { decryptSecret, encryptSecret, maskSecret, safeEqual } from "@/lib/crypto";

describe("analytics helpers", () => {
  it("classifies paths", () => {
    expect(classifyPath("/product/acme-x1")).toEqual({ pageType: "product", slug: "acme-x1" });
    expect(classifyPath("/guides/best-earbuds")).toEqual({ pageType: "guide", slug: "best-earbuds" });
    expect(classifyPath("/")).toEqual({ pageType: "home", slug: null });
  });
  it("classifies traffic sources and referrers", () => {
    expect(trafficSource(referrerHost("https://www.google.co.in/search?q=x"))).toBe("search");
    expect(trafficSource(referrerHost("https://t.co/abc"))).toBe("social");
    expect(trafficSource(null)).toBe("direct");
    expect(referrerHost("https://mysite.in/x", "mysite.in")).toBeNull();
  });
  it("detects bots", () => {
    expect(isBot("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBe(true);
    expect(isBot("Mozilla/5.0 (Windows NT 10.0) Chrome/130")).toBe(false);
  });
  it("creates a stable, non-reversible daily visitor hash", () => {
    const info = { ip: "203.0.113.5", userAgent: "UA", referer: null, country: null };
    expect(visitorHash(info)).toBe(visitorHash(info));
    expect(visitorHash(info)).not.toContain("203.0.113.5");
    expect(visitorHash({ ...info, ip: "203.0.113.6" })).not.toBe(visitorHash(info));
  });
});

describe("secret storage", () => {
  it("encrypts and decrypts secrets with AES-GCM", () => {
    const enc = encryptSecret("sk-test-123");
    expect(enc).not.toContain("sk-test-123");
    expect(decryptSecret(enc)).toBe("sk-test-123");
    expect(encryptSecret("a")).not.toBe(encryptSecret("a"));
  });
  it("rejects tampered ciphertext", () => {
    const enc = encryptSecret("value");
    const tampered = enc.slice(0, -4) + (enc.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(() => decryptSecret(tampered)).toThrow();
  });
  it("masks secrets and compares in constant time", () => {
    expect(maskSecret("sk-abcdefghijklmnop")).not.toContain("abcdefghijkl");
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
  });
});
