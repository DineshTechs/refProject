import { describe, expect, it, vi } from "vitest";
import { AmazonUrlError, buildAffiliateUrl, extractAsinFromUrl, inspectAffiliateUrl, parseAmazonInput, resolveShortUrl } from "@/lib/amazon/url";
import { getMarketplace } from "@/lib/amazon/marketplaces";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as AmazonUrlError).code;
  }
  return null;
};

describe("ASIN extraction", () => {
  it("accepts a bare ASIN (case-insensitive)", () => {
    expect(parseAmazonInput(" b08n5wrwnw ")).toEqual({ kind: "asin", asin: "B08N5WRWNW" });
  });

  it.each([
    ["https://www.amazon.in/dp/B08N5WRWNW", "B08N5WRWNW"],
    ["https://www.amazon.in/Some-Product-Name/dp/B08N5WRWNW/ref=sr_1_1?keywords=x", "B08N5WRWNW"],
    ["https://amazon.in/gp/product/B08N5WRWNW?th=1", "B08N5WRWNW"],
    ["https://m.amazon.in/gp/aw/d/B08N5WRWNW", "B08N5WRWNW"],
    ["www.amazon.in/dp/B08N5WRWNW", "B08N5WRWNW"],
    ["https://www.amazon.in/product-reviews/B08N5WRWNW", "B08N5WRWNW"],
  ])("extracts the ASIN from %s", (input, asin) => {
    const r = parseAmazonInput(input);
    expect(r.kind).toBe("product-url");
    if (r.kind === "product-url") expect(r.asin).toBe(asin);
  });

  it("keeps the affiliate tracking tag from the URL", () => {
    const r = parseAmazonInput("https://www.amazon.in/dp/B08N5WRWNW?tag=mysite-21&linkCode=ll1");
    expect(r.kind === "product-url" && r.trackingTag).toBe("mysite-21");
  });

  it("reads an ASIN from the query string", () => {
    expect(extractAsinFromUrl(new URL("https://www.amazon.in/something?asin=B08N5WRWNW"))).toBe("B08N5WRWNW");
  });

  it("detects short links without resolving them", () => {
    expect(parseAmazonInput("https://amzn.to/3abcDEF").kind).toBe("short-url");
  });

  it("rejects non-Amazon hosts and look-alikes", () => {
    expect(code(() => parseAmazonInput("https://example.com/dp/B08N5WRWNW"))).toBe("UNSUPPORTED_HOST");
    expect(code(() => parseAmazonInput("https://amazon.in.evil.com/dp/B08N5WRWNW"))).toBe("UNSUPPORTED_HOST");
  });

  it("rejects other Amazon marketplaces for now", () => {
    expect(code(() => parseAmazonInput("https://www.amazon.com/dp/B08N5WRWNW"))).toBe("UNSUPPORTED_MARKETPLACE");
  });

  it("rejects credentials, odd ports and links without an ASIN", () => {
    expect(code(() => parseAmazonInput("https://user:pw@www.amazon.in/dp/B08N5WRWNW"))).toBe("INVALID_INPUT");
    expect(code(() => parseAmazonInput("https://www.amazon.in:8443/dp/B08N5WRWNW"))).toBe("INVALID_INPUT");
    expect(code(() => parseAmazonInput("https://www.amazon.in/s?k=earbuds"))).toBe("NO_ASIN");
    expect(code(() => parseAmazonInput(""))).toBe("INVALID_INPUT");
  });
});

describe("affiliate URLs", () => {
  it("builds a canonical tagged URL", () => {
    expect(buildAffiliateUrl(getMarketplace("IN"), "B08N5WRWNW", "mysite-21")).toBe("https://www.amazon.in/dp/B08N5WRWNW?tag=mysite-21");
  });

  it("inspects tags and short links", () => {
    expect(inspectAffiliateUrl("https://www.amazon.in/dp/B08N5WRWNW?tag=abc-21")).toMatchObject({ valid: true, asin: "B08N5WRWNW", tag: "abc-21" });
    expect(inspectAffiliateUrl("https://amzn.to/xyz")).toMatchObject({ valid: true, isShortLink: true });
    expect(inspectAffiliateUrl("https://evil.example/dp/B08N5WRWNW").valid).toBe(false);
  });
});

describe("short link resolution (SSRF protection)", () => {
  const redirect = (location: string, status = 301) => new Response(null, { status, headers: { location } });

  it("follows allow-listed Amazon redirects to the product page", async () => {
    const f = vi.fn().mockResolvedValueOnce(redirect("https://www.amazon.in/dp/B08N5WRWNW?tag=x-21"));
    const out = await resolveShortUrl(new URL("https://amzn.to/abc"), f as unknown as typeof fetch);
    expect(out.toString()).toBe("https://www.amazon.in/dp/B08N5WRWNW?tag=x-21");
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it("blocks redirects to internal or foreign hosts", async () => {
    for (const target of ["http://169.254.169.254/latest/meta-data", "https://localhost/admin", "https://evil.example/dp/B08N5WRWNW"]) {
      const f = vi.fn().mockResolvedValueOnce(redirect(target));
      await expect(resolveShortUrl(new URL("https://amzn.to/abc"), f as unknown as typeof fetch)).rejects.toMatchObject({ code: "RESOLVE_FAILED" });
    }
  });

  it("blocks downgrades to http", async () => {
    const f = vi.fn().mockResolvedValueOnce(redirect("http://www.amazon.in/dp/B08N5WRWNW"));
    await expect(resolveShortUrl(new URL("https://amzn.to/abc"), f as unknown as typeof fetch)).rejects.toThrow(/Unsafe/);
  });

  it("stops after too many hops", async () => {
    const f = vi.fn().mockImplementation(async () => redirect("https://amzn.to/loop"));
    await expect(resolveShortUrl(new URL("https://amzn.to/abc"), f as unknown as typeof fetch, 3)).rejects.toThrow(/Too many redirects/);
  });

  it("refuses to start from a non-Amazon host", async () => {
    const f = vi.fn();
    await expect(resolveShortUrl(new URL("https://bit.ly/abc"), f as unknown as typeof fetch)).rejects.toMatchObject({ code: "RESOLVE_FAILED" });
    expect(f).not.toHaveBeenCalled();
  });
});
