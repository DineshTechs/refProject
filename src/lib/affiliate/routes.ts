import "server-only";
import { cache } from "react";
import type { LinkRoutes } from "@/lib/affiliate/route";
import { getSettings } from "@/lib/settings";

/** How Flipkart and Myntra links earn right now (see lib/affiliate/route). */
export const getLinkRoutes = cache(async (): Promise<LinkRoutes> => {
  const [c, fk, my] = await Promise.all([getSettings("cuelinks"), getSettings("flipkart"), getSettings("myntra")]);
  return {
    cuelinksId: c.enabled ? c.publisherId : "",
    flipkart: c.flipkart,
    myntra: c.myntra,
    flipkartId: fk.affiliateId,
    myntraParams: my.linkParams,
    subId: c.subId,
    myntraButtons: my.showButtons,
  };
});
