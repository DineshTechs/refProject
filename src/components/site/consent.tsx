"use client";

import Link from "next/link";
import Script from "next/script";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Cookie consent + analytics.
 *  - GA4 is only loaded after the visitor accepts (when consent is required).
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
  listeners.forEach((l) => l());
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

export function ConsentAndAnalytics({ gaId, requireConsent, showBanner }: { gaId: string; requireConsent: boolean; showBanner: boolean }) {
  const consent = useConsent();
  const needsBanner = !!gaId && showBanner && requireConsent && consent === null;
  const gaAllowed = !!gaId && (consent === "granted" || (!requireConsent && consent !== "denied" && consent !== "unknown"));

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
      {needsBanner ? (
        <div role="dialog" aria-live="polite" aria-label="Cookie consent" className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-xl border bg-background p-4 shadow-lg">
          <p className="text-sm">
            We use Google Analytics cookies to understand which pages are useful. They are only set if you accept. See our{" "}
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
