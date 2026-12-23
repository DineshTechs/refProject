"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

/** Set in sessionStorage when the admin was opened as a Telegram mini app. */
export const TELEGRAM_APP_FLAG = "telegram-app";

type WebApp = {
  ready(): void;
  expand(): void;
  openLink(url: string): void;
  isVersionAtLeast(v: string): boolean;
  disableVerticalSwipes?(): void;
  BackButton: { show(): void; hide(): void; onClick(f: () => void): void; offClick(f: () => void): void };
};
const webApp = () => (window as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp;

const HOME = "/admin/quick";

/** Makes the admin behave inside Telegram: back button, full height, and links that leave the site open in the browser. Does nothing elsewhere. */
export function TelegramShell() {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem(TELEGRAM_APP_FLAG) !== "1") return;
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-web-app.js";
    script.async = true;
    script.onload = () => {
      const app = webApp();
      if (!app) return;
      app.ready();
      app.expand();
      // Scrolling a long page down must not close the app.
      if (app.isVersionAtLeast("7.7")) app.disableVerticalSwipes?.();
      setReady(true);
    };
    document.head.appendChild(script);
    // New tabs don't exist in the app.
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[target=_blank]") as HTMLAnchorElement | null;
      const app = webApp();
      if (!link || !app || !link.href.startsWith("http")) return;
      e.preventDefault();
      app.openLink(link.href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    const app = ready ? webApp() : undefined;
    if (!app || !app.isVersionAtLeast("6.1")) return;
    if (pathname === HOME) {
      app.BackButton.hide();
      return;
    }
    const back = () => (window.history.length > 1 ? router.back() : router.push(HOME));
    app.BackButton.onClick(back);
    app.BackButton.show();
    return () => app.BackButton.offClick(back);
  }, [ready, pathname, router]);

  return null;
}
