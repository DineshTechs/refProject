import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";

/** Deletes click/page-view records older than the configured retention period. */
export async function purgeOldAnalytics() {
  const { clickRetentionDays } = await getSettings("compliance");
  const cutoff = new Date(Date.now() - clickRetentionDays * 86400_000);
  const [clicks, views, searches] = await Promise.all([
    db.affiliateClick.deleteMany({ where: { createdAt: { lt: cutoff } } }),
    db.pageView.deleteMany({ where: { createdAt: { lt: cutoff } } }),
    db.searchQuery.deleteMany({ where: { createdAt: { lt: cutoff } } }),
  ]);
  const logCutoff = new Date(Date.now() - 90 * 86400_000);
  await db.aPIRequestLog.deleteMany({ where: { provider: { not: "AI" }, createdAt: { lt: logCutoff } } });
  // AI calls are kept longer: the AI Usage page reports up to a year.
  await db.aPIRequestLog.deleteMany({ where: { provider: "AI", createdAt: { lt: new Date(Date.now() - 400 * 86400_000) } } });
  return { clicks: clicks.count, views: views.count, searches: searches.count };
}
