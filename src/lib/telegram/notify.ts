import "server-only";
import { randomToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { esc, sendMessage, siteBase, type Keyboard } from "@/lib/telegram/api";
import { MENU_ROW, productCard, shorten, STATUS_ICON } from "@/lib/telegram/cards";

/**
 * Asks for one report in a Telegram chat when all of these imports are done.
 * Set after queuing, so a fast import can't look like the whole batch.
 */
export async function reportWhenDone(jobIds: string[], chatId: number) {
  if (!jobIds.length) return;
  const telegramBatch = randomToken(9);
  await db.importJob.updateMany({ where: { id: { in: jobIds } }, data: { telegramChatId: String(chatId), telegramBatch } });
  await reportBatch(telegramBatch, String(chatId));
}

/** Called after every import: reports to Telegram when it was the last one of a batch. Never throws. */
export async function notifyImportFinished(jobId: string) {
  try {
    const job = await db.importJob.findUnique({ where: { id: jobId }, select: { telegramBatch: true, telegramChatId: true } });
    if (job?.telegramBatch && job.telegramChatId) await reportBatch(job.telegramBatch, job.telegramChatId);
  } catch (e) {
    console.error("[telegram] could not report an import", (e as Error).message);
  }
}

async function reportBatch(batch: string, chatId: string) {
  // Jobs waiting for a retry are QUEUED, so they are still counted as busy.
  if (await db.importJob.count({ where: { telegramBatch: batch, status: { in: ["QUEUED", "RUNNING"] } } })) return;
  // Two imports can finish at the same moment: only one sends the report.
  if (!(await rateLimit(`telegram:batch:${batch}`, 1, 86_400)).ok) return;
  const jobs = await db.importJob.findMany({
    where: { telegramBatch: batch },
    orderBy: { createdAt: "asc" },
    include: { product: { select: { id: true, title: true, status: true, seoScore: true } } },
  });
  if (!jobs.length) return;
  const base = await siteBase();

  if (jobs.length === 1) {
    const [job] = jobs;
    if (!job.product || job.status === "FAILED" || job.status === "CANCELLED") {
      await sendMessage(chatId, `❌ <b>Import did not finish</b>\n${esc(shorten(job.input, 200))}\n\n${esc(shorten(job.error ?? "It was cancelled.", 600))}`, [
        [{ text: "🔁 Try again", callback_data: `rt:${job.id}` }],
        ...MENU_ROW,
      ]);
      return;
    }
    const warnings = job.warnings.slice(-3).map((w) => `• ${esc(shorten(w, 300))}`);
    const note = [`✅ <b>Import finished</b>`, ...(warnings.length ? ["", ...warnings] : [])].join("\n");
    const card = await productCard(job.product.id, base, note);
    await sendMessage(chatId, card.text, card.keyboard);
    return;
  }

  const added = jobs.filter((j) => j.product && j.status !== "FAILED" && j.status !== "CANCELLED");
  const drafts = added.filter((j) => j.product!.status !== "PUBLISHED").length;
  const failed = jobs.length - added.length;
  const lines = added.slice(0, 25).map((j) => `${STATUS_ICON[j.product!.status] ?? ""} ${esc(shorten(j.product!.title, 80))} · SEO ${j.product!.seoScore ?? "–"}`);
  const keyboard: Keyboard = [
    ...(drafts ? [[{ text: `🚀 Publish all ${drafts} drafts`, callback_data: `bp:${batch}` }], [{ text: "📝 Review drafts", callback_data: "ls:d:0" }]] : []),
    ...(failed ? [[{ text: "📥 See what failed", callback_data: "im" }]] : []),
    ...MENU_ROW,
  ];
  await sendMessage(
    chatId,
    [`✅ <b>Import finished</b>: ${added.length} added${failed ? `, ${failed} failed` : ""}, ${added.length - drafts} live.`, "", ...lines, ...(added.length > 25 ? [`…and ${added.length - 25} more`] : [])].join("\n"),
    keyboard,
  );
}
