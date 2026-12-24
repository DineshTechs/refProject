import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { samplePixels, smallImageUrl } from "@/lib/accent-auto";
import { dominantColor } from "@/lib/color";

describe("automatic accent color", () => {
  it("asks the store CDNs for a small image", () => {
    expect(smallImageUrl("https://m.media-amazon.com/images/I/71abcXYZ._AC_SL1500_.jpg")).toBe("https://m.media-amazon.com/images/I/71abcXYZ._SL160_.jpg");
    expect(smallImageUrl("https://m.media-amazon.com/images/I/71abcXYZ.jpg")).toBe("https://m.media-amazon.com/images/I/71abcXYZ._SL160_.jpg");
    expect(smallImageUrl("https://rukminim2.flixcart.com/image/832/832/xif0q/mobile/x.jpeg?q=70")).toBe("https://rukminim2.flixcart.com/image/128/128/xif0q/mobile/x.jpeg?q=70");
  });
  for (const f of ["blue-product.jpg", "blue-product.png"]) {
    it(`reads the product color from a ${f.split(".")[1]}`, () => {
      const px = samplePixels(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)))!;
      expect(px.length).toBe(64 * 64 * 4);
      const c = dominantColor(px)!;
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
      expect(b).toBeGreaterThan(150);
      expect(r).toBeLessThan(90);
      expect(g).toBeLessThan(140);
    });
  }
  it("ignores files that are not JPEG or PNG", () => {
    expect(samplePixels(Buffer.from("RIFF....WEBPVP8 "))).toBeNull();
  });
});
