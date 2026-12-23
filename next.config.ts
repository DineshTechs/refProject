import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

const securityHeaders = (extraScripts = "") => [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] : []),
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      // Next.js inline bootstrap + JSON-LD need inline scripts; GA4, Tag Manager, Meta Pixel and Clarity are optional.
      `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"} https://www.googletagmanager.com https://*.googletagmanager.com https://connect.facebook.net https://www.clarity.ms https://*.clarity.ms${extraScripts}`,
      "style-src 'self' 'unsafe-inline'",
      // Amazon images are hotlinked (the Associates licence does not allow storing them).
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://*.doubleclick.net https://www.google.com https://www.facebook.com https://connect.facebook.net https://*.clarity.ms https://c.bing.com",
      // Google Tag Manager preview/debug mode opens in a frame.
      "frame-src https://www.googletagmanager.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  // Pages read from MongoDB on each request (with targeted caching in code),
  // so the previous rendering model is used instead of Cache Components.
  cacheComponents: false,
  poweredByHeader: false,
  // Images are hotlinked from Amazon as they are; no on-server resizing (avoids sharp's worker threads).
  images: { unoptimized: true },
  serverExternalPackages: ["@node-rs/argon2"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders() },
      // The Telegram mini app script, only where the mini app runs. Later entries replace the same header.
      ...["/admin/:path*", "/telegram"].map((source) => ({ source, headers: securityHeaders(" https://telegram.org") })),
    ];
  },
};

export default nextConfig;
