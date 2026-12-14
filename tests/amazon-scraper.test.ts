import { describe, expect, it } from "vitest";
import { fetchAmazonProductHtml, fullSizeImage, isBlockedPage, parseAmazonProductHtml, ScrapeBlockedError } from "@/lib/scraper/amazon-page";

// Trimmed copy of the structure of an amazon.in product page.
const PAGE = `<!doctype html><html><head>
<meta name="description" content="Buy boAt Rockerz 450 online">
<link rel="canonical" href="https://www.amazon.in/boAt-Rockerz-450/dp/B07PR1CL3S">
<meta property="og:image" content="https://m.media-amazon.com/images/I/og._SL500_.jpg">
</head><body>
<input type="hidden" id="ASIN" name="ASIN" value="B07PR1CL3S">
<div id="wayfinding-breadcrumbs_feature_div"><ul><li><a> Electronics </a></li><li><a>Headphones</a></li></ul></div>
<span id="productTitle" class="a-size-large">   boAt Rockerz 450 Bluetooth On Ear Headphones &amp; Mic   </span>
<a id="bylineInfo" href="/stores/boAt">Visit the boAt Store</a>
<div class="a-price"><span class="a-price-whole">1,499</span></div>
<div id="imgTagWrapperId"><img id="landingImage" src="https://m.media-amazon.com/images/I/61u1VALn6JL._SX300_SY300_QL70_FMwebp_.jpg"
  data-old-hires="https://m.media-amazon.com/images/I/61u1VALn6JL._SL1500_.jpg"
  data-a-dynamic-image="{&quot;https://m.media-amazon.com/images/I/61u1VALn6JL._SX679_.jpg&quot;:[679,679]}"></div>
<div id="altImages"><ul><li><img src="https://m.media-amazon.com/images/I/41abc._SS40_.jpg"></li>
<li><img src="https://images-na.ssl-images-amazon.com/images/G/31/sprites/x.png"></li></ul></div>
<script>var data = { 'colorImages': { 'initial': [{"hiRes":"https://m.media-amazon.com/images/I/61u1VALn6JL._SL1500_.jpg","large":"https://m.media-amazon.com/images/I/61u1VALn6JL._SL500_.jpg"},{"hiRes":null,"large":"https://m.media-amazon.com/images/I/71xyz._SL500_.jpg"}]}, 'colorToAsin': {}};</script>
<div id="productOverview_feature_div"><table>
<tr><td><span>Brand</span></td><td><span>boAt</span></td></tr>
<tr><td><span>Colour</span></td><td><span>Luscious Black</span></td></tr></table></div>
<div id="feature-bullets"><ul>
<li><span class="a-list-item"> Playback: 15 hours of music </span></li>
<li><span class="a-list-item">Drivers: 40mm dynamic drivers</span></li>
<li class="aok-hidden"><span class="a-list-item">hidden</span></li></ul></div>
<div id="productDescription"><p><span>Lightweight on-ear headphones.</span></p></div>
<table id="productDetails_techSpec_section_1">
<tr><th> Manufacturer </th><td> Imagine Marketing Ltd </td></tr>
<tr><th>Item Weight</th><td>&lrm;180 g</td></tr>
<tr><th>Customer Reviews</th><td>4.1 stars</td></tr></table>
<div id="detailBullets_feature_div"><ul><li><span class="a-list-item"><span>Country of Origin :</span><span>India</span></span></li></ul></div>
</body></html>`;

describe("Amazon page scraper", () => {
  it("reads details from a product page and never the price", () => {
    const p = parseAmazonProductHtml(PAGE);
    expect(p.asin).toBe("B07PR1CL3S");
    expect(p.title).toBe("boAt Rockerz 450 Bluetooth On Ear Headphones & Mic");
    expect(p.brand).toBe("boAt");
    expect(p.features).toEqual(["Playback: 15 hours of music", "Drivers: 40mm dynamic drivers"]);
    expect(p.description).toBe("Lightweight on-ear headphones.");
    expect(p.breadcrumb).toEqual(["Electronics", "Headphones"]);
    expect(p.images[0]).toBe("https://m.media-amazon.com/images/I/61u1VALn6JL.jpg");
    expect(p.images).toContain("https://m.media-amazon.com/images/I/71xyz.jpg");
    expect(p.images.some((u) => u.includes("sprites"))).toBe(false);
    expect(new Set(p.images).size).toBe(p.images.length);
    expect(p.specs).toEqual([
      { name: "Brand", value: "boAt" },
      { name: "Colour", value: "Luscious Black" },
      { name: "Manufacturer", value: "Imagine Marketing Ltd" },
      { name: "Item Weight", value: "180 g" },
      { name: "Country of Origin", value: "India" },
    ]);
    expect(JSON.stringify(p)).not.toContain("1,499");
  });

  it("detects Amazon's robot check", () => {
    const captcha = `<html><body><form action="/errors/validateCaptcha"><h4>Type the characters you see in this image:</h4></form></body></html>`;
    expect(isBlockedPage(captcha)).toBe(true);
    expect(isBlockedPage(PAGE)).toBe(false);
    expect(() => parseAmazonProductHtml(captcha)).toThrow(ScrapeBlockedError);
  });

  it("strips Amazon size codes from image URLs", () => {
    expect(fullSizeImage("https://m.media-amazon.com/images/I/61u1VALn6JL._AC_SX300_SY300_QL70_FMwebp_.jpg")).toBe("https://m.media-amazon.com/images/I/61u1VALn6JL.jpg");
  });

  it("downloads the /dp/ page and reports blocking", async () => {
    let calledUrl = "";
    const ok = (async (url: string) => {
      calledUrl = url;
      return new Response(PAGE, { status: 200 });
    }) as unknown as typeof fetch;
    expect(await fetchAmazonProductHtml("www.amazon.in", "B07PR1CL3S", ok)).toBe(PAGE);
    expect(calledUrl).toBe("https://www.amazon.in/dp/B07PR1CL3S");
    const refused = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    await expect(fetchAmazonProductHtml("www.amazon.in", "B07PR1CL3S", refused)).rejects.toBeInstanceOf(ScrapeBlockedError);
  });
});
