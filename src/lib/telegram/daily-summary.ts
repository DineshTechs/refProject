import "server-only";
import { sumGroups, usageGroups } from "@/lib/ai/usage-report";
import { topProducts, totals } from "@/lib/analytics/report";
import { db } from "@/lib/db";
import { formatDate, formatNumber } from "@/lib/format";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { appButton, botToken, esc, sendMessage, siteBase, type Button } from "@/lib/telegram/api";
import { MENU_ROW, shorten, type Screen } from "@/lib/telegram/cards";
import { adminForTelegram, type BotAdmin } from "@/lib/telegram/link";
import { dueSummary } from "@/lib/telegram/summary-time";

/** One Telegram message a day with what happened on the site. The worker checks every minute. */

const DAY = 86_400_000;
const MAX_TRIES = 3;

const count = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;

/** The 24 hours before `at`, limited to what this admin may see. Null when that is nothing. */
async function summaryFor(admin: BotAdmin, at: Date): Promise<Screen | null> {
  const can = (p: BotAdmin["permissions"][number]) => admin.permissions.includes(p);
  const base = await siteBase();
  const range = { from: new Date(at.getTime() - DAY), to: at };
  const during = { gte: range.from, lte: range.to };
  const sections: string[][] = [];
  const buttons: Button[][] = [];

  if (can("analytics")) {
    const [now, before, top] = await Promise.all([totals(range), totals({ from: new Date(at.getTime() - 2 * DAY), to: range.from }), topProducts(range, 5)]);
    const clicked = top.filter((p) => p.clicks);
    sections.push([
      `👀 Page views: <b>${formatNumber(now.views)}</b> (day before: ${formatNumber(before.views)})`,
      `🛒 Store clicks: <b>${formatNumber(now.clicks)}</b> (day before: ${formatNumber(before.clicks)})`,
    ]);
    if (clicked.length) sections.push(["<b>Most clicked products</b>", ...clicked.map((p, i) => `${i + 1}. ${esc(shorten(p.title, 60))}: ${count(p.clicks, "click")}`)]);
    const report = appButton(base, "📊 Full report", "/admin/analytics");
    if (report.length) buttons.push(report);
  }

  if (can("products")) {
    const [added, published, drafts, failed] = await Promise.all([
      db.product.count({ where: { createdAt: during } }),
      db.product.count({ where: { status: "PUBLISHED", publishedAt: during } }),
      db.product.count({ where: { status: { in: ["DRAFT", "REVIEW"] } } }),
      db.importJob.count({ where: { status: "FAILED", createdAt: during, ...(can("imports.all") ? {} : { createdById: admin.id }) } }),
    ]);
    sections.push([
      `📦 New products: ${formatNumber(added)}, published: ${formatNumber(published)}`,
      ...(drafts ? [`📝 Drafts waiting: ${formatNumber(drafts)}`] : []),
      ...(failed ? [`❌ Failed imports: ${formatNumber(failed)}`] : []),
    ]);
    const row = [...(drafts ? [{ text: "📝 Drafts", callback_data: "ls:d:0" }] : []), ...(failed ? [{ text: "📥 Imports", callback_data: "im" }] : [])];
    if (row.length) buttons.push(row);
  }

  if (can("inbox")) {
    const unread = await db.contactMessage.count({ where: { isRead: false } });
    if (unread) {
      sections.push([`✉️ Unread messages: ${formatNumber(unread)}`]);
      buttons.push([{ text: "✉️ Inbox", callback_data: "ib" }]);
    }
  }

  if (can("settings")) {
    const used = sumGroups(await usageGroups(range), (await getSettings("aiUsage")).prices);
    if (used.requests) {
      const cost = used.unpriced && !used.cost ? "price not known" : `about $${used.cost.toFixed(2)}${used.unpriced ? " or more" : ""}`;
      sections.push([`🤖 AI: ${cost}, ${count(used.requests, "request")}`]);
    }
  }

  if (!sections.length) return null;
  return {
    text: [`<b>Daily summary, ${formatDate(at)}</b>\nThe last 24 hours on your site`, ...sections.map((s) => s.join("\n"))].join("\n\n"),
    keyboard: [...buttons, ...MENU_ROW],
  };
}

async function send(telegramId: string, at: Date): Promise<boolean> {
  const admin = await adminForTelegram(telegramId);
  const screen = admin && (await summaryFor(admin, at));
  if (!screen) return false;
  await sendMessage(telegramId, screen.text, screen.keyboard);
  return true;
}

/** Sends the last 24 hours to one admin now. False when they have no Telegram account connected. */
export async function sendSummaryTo(adminId: string): Promise<boolean> {
  const admin = await db.admin.findUnique({ where: { id: adminId }, select: { telegramId: true } });
  return admin?.telegramId ? send(admin.telegramId, new Date()) : false;
}

/** Sends the summaries whose time has come. Each goes out once, also when several processes look. */
export async function sendDueSummaries(now = new Date()): Promise<number> {
  const { summary, botUsername } = await getSettings("telegram");
  const at = dueSummary(summary, now);
  if (!at || !botUsername || !(await botToken())) return 0;
  const admins = await db.admin.findMany({
    where: { isActive: true, ...(summary.to === "owner" ? { role: "OWNER" as const } : {}) },
    select: { id: true, telegramId: true },
  });
  let sent = 0;
  for (const { id, telegramId } of admins) {
    if (!telegramId) continue;
    const key = `telegram:summary:${at.toISOString()}:${id}`;
    if (!(await rateLimit(key, 1, 86_400)).ok) continue;
    try {
      if (await send(telegramId, at)) sent++;
    } catch (e) {
      console.error("[telegram] could not send a daily summary", (e as Error).message);
      // Give it back, so the next check tries again.
      if ((await rateLimit(`${key}:failed`, MAX_TRIES - 1, 86_400)).ok) await db.rateLimitBucket.deleteMany({ where: { key } });
    }
  }
  return sent;
}
