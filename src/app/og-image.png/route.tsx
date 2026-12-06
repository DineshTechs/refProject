import { ImageResponse } from "next/og";
import { getSiteConfig } from "@/lib/public/data";

/**
 * Default social share image (1200×630) with the site name and tagline.
 * Used for pages without their own image when no default image URL is set
 * in Website Settings → SEO defaults.
 */
export async function GET() {
  const { site } = await getSiteConfig();
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%)",
          color: "#ffffff",
        }}
      >
        <div style={{ fontSize: 88, fontWeight: 700, letterSpacing: -2 }}>{site.name}</div>
        <div style={{ marginTop: 24, fontSize: 40, color: "#cbd5e1", maxWidth: 1000 }}>{site.tagline}</div>
        <div style={{ marginTop: 48, fontSize: 28, color: "#fbbf24" }}>{(site.url || "").replace(/^https?:\/\//, "").replace(/\/$/, "")}</div>
      </div>
    ),
    { headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
