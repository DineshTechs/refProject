import "server-only";
import { drainGuideJobs } from "@/lib/guides/auto";
import { drainAutopilot } from "@/lib/autopilot/run";
import { sendDueSummaries } from "@/lib/telegram/daily-summary";
import { drainQueue, recoverStaleJobs } from "@/lib/jobs/queue";
import { refreshStaleProducts } from "@/lib/amazon/sync";
import { refreshStaleFlipkartOffers } from "@/lib/flipkart/api";
import { cleanupRateLimits } from "@/lib/rate-limit";
import { purgeExpiredSessions } from "@/lib/auth/session";
import { purgeExpiredChallenges } from "@/lib/auth/login-challenge";
import { purgeExpiredResets } from "@/lib/auth/password-reset";
import { purgeOldAnalytics } from "@/lib/analytics/retention";
import { checkAffiliateLinks } from "@/lib/amazon/link-check";
import { addAudioGuideDrafts } from "@/lib/content/audio-guides";
import { fixStarterTexts } from "@/lib/content/starter-text-fixes";
import { autoAccentBatch } from "@/lib/accent-auto";

let started = false;

/**
 * Background loop: import queue every few seconds, Amazon data refresh every
 * 10 minutes, housekeeping hourly. Safe to run in several processes because
 * jobs are claimed with FOR UPDATE SKIP LOCKED.
 */
export function startWorker(opts: { label: string }) {
  if (started) return;
  started = true;
  console.log(`[worker] started (${opts.label})`);

  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await drainQueue(5);
    } catch (e) {
      console.error("[worker] queue error", e);
    } finally {
      busy = false;
    }
  };
  setInterval(tick, 4000).unref?.();

  // Separate from the import queue: a guide waits for its imports, so it must not hold them up.
  let writing = false;
  const guides = async () => {
    if (writing) return;
    writing = true;
    try {
      await drainGuideJobs();
    } catch (e) {
      console.error("[worker] guides error", e);
    } finally {
      writing = false;
    }
  };
  setInterval(guides, 5000).unref?.();

  // Starts the Autopilot runs that are due and takes them further. Also waits for imports.
  let flying = false;
  const autopilot = async () => {
    if (flying) return;
    flying = true;
    try {
      await drainAutopilot();
    } catch (e) {
      console.error("[worker] autopilot error", e);
    } finally {
      flying = false;
    }
  };
  setInterval(autopilot, 10_000).unref?.();

  // The daily Telegram summary: looks once a minute whether its time has come.
  let summing = false;
  const summary = async () => {
    if (summing) return;
    summing = true;
    try {
      const n = await sendDueSummaries();
      if (n) console.log(`[worker] daily summary sent to ${n}`);
    } catch (e) {
      console.error("[worker] daily summary error", e);
    } finally {
      summing = false;
    }
  };
  setInterval(summary, 60_000).unref?.();

  const refresh = async () => {
    try {
      const r = await refreshStaleProducts(50);
      if (r.checked) console.log(`[worker] amazon refresh: ${r.refreshed}/${r.checked}${r.errors.length ? `, ${r.errors.length} errors` : ""}`);
      const f = await refreshStaleFlipkartOffers(50);
      if (f.checked) console.log(`[worker] flipkart refresh: ${f.refreshed}/${f.checked}${f.errors.length ? `, ${f.errors.length} errors` : ""}`);
    } catch (e) {
      console.error("[worker] refresh error", e);
    }
  };
  setInterval(refresh, 10 * 60_000).unref?.();

  const housekeeping = async () => {
    try {
      await recoverStaleJobs();
      await cleanupRateLimits();
      await purgeExpiredSessions();
      await purgeExpiredChallenges();
      await purgeExpiredResets();
      await purgeOldAnalytics();
      await checkAffiliateLinks({ limit: 500 });
    } catch (e) {
      console.error("[worker] housekeeping error", e);
    }
  };
  setInterval(housekeeping, 60 * 60_000).unref?.();

  // Product page colors from product images (on by default; see Website Settings > Publishing).
  const accents = async () => {
    try {
      const n = await autoAccentBatch(200);
      if (n) console.log(`[worker] accent colors picked: ${n}`);
    } catch (e) {
      console.error("[worker] accent error", e);
    }
  };
  setInterval(accents, 60 * 60_000).unref?.();
  setTimeout(() => void accents(), 90_000).unref?.();
  setTimeout(() => void housekeeping(), 15_000).unref?.();
  setTimeout(() => {
    fixStarterTexts()
      .then((n) => n && console.log(`[worker] corrected starter texts: ${n}`))
      .catch((e) => console.error("[worker] starter text error", e));
    addAudioGuideDrafts()
      .then((n) => n && console.log(`[worker] audio guide drafts added: ${n}`))
      .catch((e) => console.error("[worker] audio guide error", e));
  }, 5_000).unref?.();
  setTimeout(() => void refresh(), 60_000).unref?.();
}
