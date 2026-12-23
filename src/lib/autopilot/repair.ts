/** Which products already on the site Autopilot tries to give better SEO. Pure, so the limits can be tested. */

/** A product scoring below this has bad SEO. */
export const BAD_SEO = 70;
/** Tries per product, ever. After that it is listed for a person. */
export const MAX_SEO_TRIES = 2;
/** Products per run. */
export const MAX_REPAIRS = 5;
/** Between two tries, so a short AI outage does not use up both. */
const REST_MS = 20 * 3600_000;

export type Tries = Map<string, { count: number; last: Date }>;

export const isBad = (score: number | null) => score !== null && score < BAD_SEO;
export const triesUsedUp = (tries: Tries, id: string) => (tries.get(id)?.count ?? 0) >= MAX_SEO_TRIES;

export const rested = (tries: Tries, id: string, now: Date) => now.getTime() - (tries.get(id)?.last.getTime() ?? 0) >= REST_MS;

/** Live products first, then the lowest scores. */
export function pickRepairs<P extends { id: string; seoScore: number | null; status: string }>(products: P[], tries: Tries, now: Date): P[] {
  const live = (p: P) => (p.status === "PUBLISHED" ? 0 : 1);
  return products
    .filter((p) => isBad(p.seoScore) && !triesUsedUp(tries, p.id) && rested(tries, p.id, now))
    .sort((a, b) => live(a) - live(b) || a.seoScore! - b.seoScore!)
    .slice(0, MAX_REPAIRS);
}
