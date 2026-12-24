"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const noSubscription = () => () => {};

/** Phones and tablets, including iPads that identify as a Mac. */
function isMobileDevice() {
  const ua = navigator.userAgent;
  return /android|iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

/** Records the click on /go without following its redirect. */
function recordClick(goUrl: string) {
  try {
    if (!navigator.sendBeacon?.(goUrl)) void fetch(goUrl, { method: "POST", keepalive: true }).catch(() => {});
  } catch {
    // Never block the visitor from reaching the store.
  }
}

/**
 * Link behind a store button. Computers use /go, which records the click and
 * redirects. On phones the link is the store's own URL, because that is what
 * lets the store's app open, and the click is recorded alongside. Until the
 * page's JavaScript has loaded, phones use /go too.
 */
export function StoreLink({ goUrl, appUrl, className, children }: { goUrl: string; appUrl: string | null; className?: string; children: ReactNode }) {
  const mobile = useSyncExternalStore(noSubscription, isMobileDevice, () => false);
  const direct = mobile ? appUrl : null;
  return (
    <a href={direct ?? goUrl} target="_blank" rel="sponsored nofollow noopener" className={className} onClick={direct ? () => recordClick(goUrl) : undefined}>
      {children}
    </a>
  );
}
