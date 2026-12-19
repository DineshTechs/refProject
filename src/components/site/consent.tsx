"use client";

import Link from "next/link";
import Script from "next/script";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Cookie consent + analytics. (Google Tag Manager itself is rendered server-side by
 * gtm.tsx with Consent Mode; this banner sends it the consent update.)
 *  - GA4, Google Tag Manager, Meta Pixel and Microsoft Clarity are only loaded after the visitor accepts (when consent is required).
 *  - First-party page views are cookieless (server-side daily hashed visitor id)
 *    and are recorded via sendBeacon to /api/track/view.
 */

const KEY = "cookie-consent";
type Consent = "granted" | "denied" | null;
const listeners = new Set<() => void>();

function readConsent(): Consent {
  try {
    const v = localStorage.getItem(KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
}
function setConsent(v: Exclude<Consent, null>) {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    // ignore
  }
  updateGoogleConsent(v);
  listeners.forEach((l) => l());
}

/** Tells Google Tag Manager (Consent Mode v2) about the visitor's choice. */
function updateGoogleConsent(v: Exclude<Consent, null>) {
  const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...a: unknown[]) => void };
  if (!w.gtag) return; // GTM not on this page
  w.gtag("consent", "update", { ad_storage: v, ad_user_data: v, ad_personalization: v, analytics_storage: v });
  w.dataLayer?.push({ event: "cookie_consent_update", cookie_consent: v });
}
function useConsent(): Consent | "unknown" {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    readConsent,
    () => "unknown" as const,
  );
}

export function openCookieSettings() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
  listeners.forEach((l) => l());
}

export function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={openCookieSettings}>
      Cookie settings
    </button>
  );
}

export function ConsentAndAnalytics({
  gaId,
  gtmId,
  metaPixelId,
  clarityId,
  requireConsent,
  showBanner,
}: {
  gaId: string;
  gtmId: string;
  metaPixelId: string;
  clarityId: string;
  requireConsent: boolean;
  showBanner: boolean;
}) {
  const consent = useConsent();
  const hasTags = !!gaId || !!gtmId || !!metaPixelId || !!clarityId;
  const needsBanner = hasTags && showBanner && requireConsent && consent === null;
  const allowed = hasTags && (consent === "granted" || (!requireConsent && consent !== "denied" && consent !== "unknown"));
  const gaAllowed = allowed && !!gaId;
  const pixelAllowed = allowed && !!metaPixelId;
  const clarityAllowed = allowed && !!clarityId;

  return (
    <>
      <PageViewBeacon />
      {gaAllowed ? (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`} strategy="afterInteractive" />
          <Script id="ga4" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config',${JSON.stringify(gaId)},{anonymize_ip:true});`}
          </Script>
        </>
      ) : null}
      {pixelAllowed ? <MetaPixel id={metaPixelId} /> : null}
      {clarityAllowed ? (
        <Script id="clarity" strategy="afterInteractive">
          {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script",${JSON.stringify(clarityId)});`}
        </Script>
      ) : null}
      {needsBanner ? (
        <div role="dialog" aria-live="polite" aria-label="Cookie consent" className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-xl border bg-background p-4 shadow-lg">
          <p className="text-sm">
            We use analytics cookies to understand which pages are useful. They are only set if you accept. See our{" "}
            <Link href="/privacy-policy" className="underline">
              privacy policy
            </Link>
            .
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="h-9 rounded-lg border px-4 text-sm" onClick={() => setConsent("denied")}>
              Decline
            </button>
            <button type="button" className="h-9 rounded-lg bg-primary px-4 text-sm text-primary-foreground" onClick={() => setConsent("granted")}>
              Accept
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Meta Pixel: base code once, then a PageView on every client-side navigation. */
function MetaPixel({ id }: { id: string }) {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return; // the base code below sends the first PageView
    }
    (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq?.("track", "PageView");
  }, [pathname]);
  return (
    <Script id="meta-pixel" strategy="afterInteractive">
      {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(id)});fbq('track','PageView');`}
    </Script>
  );
}

function PageViewBeacon() {
  const pathname = usePathname();
  const search = useSearchParams();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!pathname || pathname === last.current) return;
    last.current = pathname;
    const body = JSON.stringify({ path: pathname, referrer: document.referrer || null, q: search.get("q") });
    try {
      if (!navigator.sendBeacon?.("/api/track/view", new Blob([body], { type: "application/json" }))) {
        void fetch("/api/track/view", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true });
      }
    } catch {
      // ignore
    }
  }, [pathname, search]);
  return null;
}
