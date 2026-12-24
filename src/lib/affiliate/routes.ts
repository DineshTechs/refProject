import "server-only";
import { cache } from "react";
import type { LinkRoutes } from "@/lib/affiliate/route";
import { getSettings } from "@/lib/settings";

/** How Flipkart and Myntra links earn right now (see lib/affiliate/route). */
export const getLinkRoutes = cache(async (): Promise<LinkRoutes> => {
  const [c, fk] = await Promise.all([getSettings("cuelinks"), getSettings("flipkart")]);
  return { cuelinksId: c.publisherId, flipkart: c.flipkart, myntra: c.myntra, flipkartId: fk.affiliateId, myntraParams: c.myntraParams };
});
