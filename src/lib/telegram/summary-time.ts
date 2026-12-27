/** When the daily summary goes out. Pure, so it can be tested without a database. */

const DAY = 86_400_000;
/** India is UTC+5:30 all year. */
const IST = 330 * 60_000;
/** A summary missed by more than this (the site was down) is skipped. */
export const CATCH_UP_MS = 3 * 3600_000;

/** Calendar day in India, YYYY-MM-DD. */
export const istDay = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 10);

/** The latest moment, up to and including now, at which it was `time` ("HH:MM") in India. */
function lastSummaryAt(time: string, now: Date): Date {
  const today = new Date(`${istDay(now)}T${time}:00+05:30`);
  return today <= now ? today : new Date(today.getTime() - DAY);
}

export const nextSummaryAt = (time: string, now: Date) => new Date(lastSummaryAt(time, now).getTime() + DAY);

/** The planned moment of the summary that should go out now, or null. */
export function dueSummary(s: { enabled: boolean; time: string; since?: string }, now: Date): Date | null {
  if (!s.enabled) return null;
  const at = lastSummaryAt(s.time, now);
  if (now.getTime() - at.getTime() >= CATCH_UP_MS) return null;
  return s.since && at < new Date(s.since) ? null : at;
}

/** "20:00" as "8:00 pm". */
export function timeLabel(time: string): string {
  const [h, m] = time.split(":");
  return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? "am" : "pm"}`;
}
