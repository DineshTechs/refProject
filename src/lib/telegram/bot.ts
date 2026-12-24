import "server-only";
import { AIError, aiConfigured } from "@/lib/ai/client";
import { applyGeneratedContent, generateProductContent } from "@/lib/ai/product-content";
import { webResearchAvailable } from "@/lib/ai/web-research";
import { topProducts, totals } from "@/lib/analytics/report";
import { audit } from "@/lib/audit";
import type { Permission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { relativeTime } from "@/lib/format";
import { MAX_QUICK_ADD, quickAdd } from "@/lib/import/quick-add";
import type { ImportItem } from "@/lib/import/types";
import { drainQueue, processImportJobById, retryImportJob } from "@/lib/jobs/queue";
import { deleteProducts, refreshCompleteness, revalidatePublic, setProductsCategory, setProductStatus } from "@/lib/products/service";
import { rateLimit } from "@/lib/rate-limit";
import { FindLimitError, findProducts, importFoundProducts } from "@/lib/scraper/find-products";
import { listItemSchema, storeQuerySchema } from "@/lib/scraper/query-schema";
import { STORE_KEYS, STORES } from "@/lib/scraper/stores";
import { applySeoFixes } from "@/lib/seo/apply-autofix";
import { describeFix, fixAllSeo, fixProductSeoNow } from "@/lib/seo/fix-now";
import { appButton, botToken, callTelegram, editMessage, esc, sendMessage, siteBase, type Keyboard } from "@/lib/telegram/api";
import { MENU_ROW, productCard, shorten, STATUS_ICON, type Screen } from "@/lib/telegram/cards";
import { adminForTelegram, redeemLinkCode, type BotAdmin } from "@/lib/telegram/link";
import { reportWhenDone } from "@/lib/telegram/notify";
import { choiceQuery, decodeChoice, encodeChoice, FIND_COUNTS, readProductText, type FindChoice } from "@/lib/telegram/parse";
import type { Prisma, PublishStatus } from "@prisma/client";

// ---------------------------------------------------------------------------
// Updates from Telegram. Only linked admins get past handleUpdate, and every
// command and button checks the same permission as its admin page.
// The bot keeps no state: what a button needs is in the button (64 bytes) or in
// the message of the user it replies to.
// ---------------------------------------------------------------------------

type TgUser = { id: number; first_name?: string; last_name?: string; username?: string };
type TgEntity = { type: string; url?: string };
export type TgMessage = {
  message_id: number;
  date: number;
  from?: TgUser;
  chat: { id: number; type: string };
  text?: string;
  caption?: string;
  entities?: TgEntity[];
  caption_entities?: TgEntity[];
  reply_to_message?: TgMessage;
};
export type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; message?: TgMessage; data?: string };
};

type Ctx = {
  admin: BotAdmin;
  chatId: number;
  base: string;
  /** The user's message this is about: the one just sent, or the one the pressed button's message replies to. */
  source: TgMessage | null;
  /** Shows a screen: edits the message whose button was pressed, or sends a new one. */
  show: (s: Screen) => Promise<void>;
};

const FIND_PROMPT = "What should I look for? Reply with a product type, for example: wireless earbuds";
const PAGE = 8;

/** Text of a message, with the addresses behind any linked words. */
function messageText(m: TgMessage | null): string {
  if (!m) return "";
  const links = [...(m.entities ?? []), ...(m.caption_entities ?? [])].flatMap((e) => (e.type === "text_link" && e.url ? [e.url] : []));
  return [m.text ?? m.caption ?? "", ...links].join("\n");
}

const withoutCommand = (text: string) => text.replace(/^\/\w+(?:@\w+)?\s*/, "").trim();

const can = (admin: BotAdmin, perm: Permission) => admin.permissions.includes(perm);

/** Handles one update. Never throws: problems are told to the user. */
export async function handleUpdate(u: TgUpdate) {
  const cq = u.callback_query;
  const message = u.message ?? cq?.message;
  const from = cq?.from ?? u.message?.from;
  if (!message || !from || message.chat.type !== "private" || message.chat.id !== from.id) return;
  const chatId = message.chat.id;
  try {
    // Telegram repeats an update it is not sure about.
    if (!(await rateLimit(`telegram:update:${u.update_id}`, 1, 86_400)).ok) return;
    if (!(await rateLimit(`telegram:user:${from.id}`, 60, 60)).ok) return;

    const base = await siteBase();
    const text = u.message ? messageText(u.message) : "";
    const code = text.match(/^\/start\s+(\S+)$/)?.[1];
    let admin = await adminForTelegram(String(from.id));
    if (code) {
      const name = from.username ? `@${from.username}` : [from.first_name, from.last_name].filter(Boolean).join(" ") || String(from.id);
      const linked = await redeemLinkCode(code, String(from.id), name);
      if (linked) await sendMessage(chatId, `✅ Connected. You are now controlling the site as <b>${esc(linked.name)}</b>.`);
      else await sendMessage(chatId, "This connect link was already used or is older than 10 minutes. Make a new one in Admin > My Account.");
      admin = linked ?? admin;
    }
    if (!admin) {
      if (cq) await answer(cq.id, "This Telegram account is not connected.");
      else if (!code) await sendMessage(chatId, "This bot is private. To use it, sign in to the site's admin, open My Account and choose Connect Telegram.");
      return;
    }

    const ctx: Ctx = {
      admin,
      chatId,
      base,
      source: u.message ?? message.reply_to_message ?? null,
      show: (s) => (cq ? editMessage(chatId, message.message_id, s.text, s.keyboard) : sendMessage(chatId, s.text, s.keyboard).then(() => undefined)),
    };
    if (cq) await onButton(ctx, cq.id, cq.data ?? "");
    else await onMessage(ctx, code ? "/menu" : text, u.message!);
  } catch (e) {
    console.error("[telegram] update failed", (e as Error).message);
    await sendMessage(chatId, `⚠️ That didn't work: ${esc(shorten((e as Error).message, 300))}`).catch(() => undefined);
  }
}

async function answer(id: string, text?: string) {
  // Fails when the press is older than a few minutes; the action itself still counts.
  await callTelegram(await botToken(), "answerCallbackQuery", { callback_query_id: id, ...(text ? { text, show_alert: true } : {}) }).catch(() => undefined);
}

const NOT_ALLOWED = "Your account does not have access to that.";

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

const COMMANDS: Record<string, { perm?: Permission; run: (ctx: Ctx, arg: string) => Promise<void> }> = {
  start: { run: async (ctx) => ctx.show(menu(ctx)) },
  menu: { run: async (ctx) => ctx.show(menu(ctx)) },
  help: { run: async (ctx) => ctx.show({ text: HELP, keyboard: MENU_ROW }) },
  app: {
    run: async (ctx) => {
      const button = appButton(ctx.base, "🧩 Open the app", can(ctx.admin, "products") ? undefined : "/admin");
      await ctx.show({ text: button.length ? "The app has every admin section." : "The app needs an https:// website address.", keyboard: button.length ? [button] : [] });
    },
  },
  add: { perm: "products", run: (ctx, arg) => (arg ? offerAdd(ctx, arg) : ctx.show({ text: ADD_HELP, keyboard: MENU_ROW })) },
  find: { perm: "products", run: (ctx, arg) => (arg ? offerFind(ctx) : askFind(ctx)) },
  products: { perm: "products", run: async (ctx, arg) => (arg ? searchProducts(ctx, arg) : ctx.show(await productList(ctx, "a", 0))) },
  seo: { perm: "seo", run: async (ctx) => ctx.show(await seoScreen(ctx)) },
  stats: { run: async (ctx) => ctx.show(await statsScreen(ctx)) },
  imports: { perm: "products", run: async (ctx) => ctx.show(await importsScreen(ctx)) },
  inbox: { perm: "inbox", run: async (ctx) => ctx.show(await inboxScreen(ctx)) },
};

async function onMessage(ctx: Ctx, text: string, m: TgMessage) {
  const name = text.match(/^\/(\w+)/)?.[1]?.toLowerCase();
  if (name) {
    const command = COMMANDS[name];
    if (!command) return ctx.show({ text: "I don't know that command.", keyboard: MENU_ROW });
    if (command.perm && !can(ctx.admin, command.perm)) return ctx.show({ text: NOT_ALLOWED, keyboard: MENU_ROW });
    return command.run(ctx, withoutCommand(text));
  }
  if (!text.trim()) return ctx.show({ text: "Send a product link, or some words to search your products.", keyboard: MENU_ROW });
  if (!can(ctx.admin, "products")) return ctx.show(menu(ctx));
  if (readProductText(text).inputs.length) return offerAdd(ctx, text);
  if (m.reply_to_message?.text === FIND_PROMPT) return offerFind(ctx);
  if (/https?:\/\//i.test(text)) return ctx.show({ text: "Only Amazon India, Flipkart and Myntra product links can be added.", keyboard: MENU_ROW });
  return searchProducts(ctx, text.trim());
}

const ADD_HELP =
  "Send me an Amazon India, Flipkart or Myntra product link. You can also share a product to this chat straight from the store's app. That works best, because the product's name comes along and helps when the store hides its page. Several links in one message work too.";

const HELP = [
  "<b>What you can do here</b>",
  "",
  `➕ <b>Add products</b>: ${ADD_HELP}`,
  "",
  "🔎 <b>Find products</b>: /find wireless earbuds, or use the menu for trending products.",
  "",
  "📦 <b>Search your products</b>: just type some words, then tap a product to publish it, fix its SEO, rewrite it with AI, change its category or delete it.",
  "",
  "🧩 <b>The app</b> has every admin section, including settings, guides and the full product editor.",
].join("\n");

function menu({ admin, base }: Ctx): Screen {
  const row = (...buttons: ([string, string, Permission?] | null)[]) =>
    buttons.flatMap((b) => (b && (!b[2] || can(admin, b[2])) ? [{ text: b[0], callback_data: b[1] }] : []));
  return {
    text: `<b>Site controls</b>\nSigned in as ${esc(admin.name)}. ${can(admin, "products") ? "Send a product link to add it, or choose:" : "Choose:"}`,
    keyboard: [
      appButton(base, "🧩 Open the app", can(admin, "products") ? undefined : "/admin"),
      row(["➕ Add product", "add", "products"], ["🔎 Find products", "find", "products"]),
      row(["📦 Products", "ls:a:0", "products"], ["📝 Drafts", "ls:d:0", "products"]),
      row(["🛠 SEO", "sx", "seo"], ["📊 Stats", "stats"]),
      row(["📥 Imports", "im", "products"], ["✉️ Inbox", "ib", "inbox"]),
    ].filter((r) => r.length),
  };
}

/** Sends a message that replies to the user's own, so its buttons can read that text later. */
async function replyWithButtons(ctx: Ctx, text: string, keyboard: Keyboard) {
  await sendMessage(ctx.chatId, text, keyboard, ctx.source ? { reply_parameters: { message_id: ctx.source.message_id } } : {});
}

async function offerAdd(ctx: Ctx, text: string) {
  const { inputs, title } = readProductText(text);
  if (!inputs.length) return ctx.show({ text: `I can't see a product link in that.\n\n${ADD_HELP}`, keyboard: MENU_ROW });
  const n = Math.min(inputs.length, MAX_QUICK_ADD);
  await replyWithButtons(
    ctx,
    [
      title ? `Add <b>${esc(shorten(title, 150))}</b>?` : `Add ${n === 1 ? "this product" : `these ${n} products`}?`,
      ...(inputs.length > n ? [`Only the first ${n} links are used.`] : []),
      "The details, content and SEO are done for you.",
    ].join("\n"),
    [[{ text: "📝 Save as draft", callback_data: "ad:d" }, { text: "🚀 Publish", callback_data: "ad:p" }]],
  );
}

async function askFind(ctx: Ctx) {
  await callTelegram(await botToken(), "sendMessage", {
    chat_id: ctx.chatId,
    text: FIND_PROMPT,
    reply_markup: { force_reply: true, input_field_placeholder: "wireless earbuds" },
  });
}

const DEFAULT_CHOICE: FindChoice = { kind: "q", store: "amazon", count: 10, publish: false, trend: 0, dept: 0 };

async function offerFind(ctx: Ctx) {
  const s = findScreen(ctx, DEFAULT_CHOICE);
  await replyWithButtons(ctx, s.text, s.keyboard);
}

async function searchProducts(ctx: Ctx, query: string) {
  const q = query.slice(0, 100);
  const found = await db.product.findMany({
    where: { OR: [{ title: { contains: q, mode: "insensitive" } }, { brand: { contains: q, mode: "insensitive" } }, { asin: q.toUpperCase() }] },
    orderBy: { updatedAt: "desc" },
    take: 10,
    select: { id: true, title: true, status: true },
  });
  await replyWithButtons(ctx, found.length ? `Products matching “${esc(q)}”:` : `No product on your site matches “${esc(q)}”.`, [
    ...found.map(productButton),
    [{ text: "🔎 Find new ones to import", callback_data: `fo:${encodeChoice(DEFAULT_CHOICE)}` }],
    ...MENU_ROW,
  ]);
}

const productButton = (p: { id: string; title: string; status: string }) => [
  { text: `${STATUS_ICON[p.status] ?? ""} ${shorten(p.title, 55)}`, callback_data: `p:${p.id}` },
];

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

const LISTS: Record<string, { title: string; where: Prisma.ProductWhereInput }> = {
  a: { title: "All products", where: {} },
  d: { title: "Drafts", where: { status: { in: ["DRAFT", "REVIEW"] } } },
  l: { title: "Live products", where: { status: "PUBLISHED" } },
  s: { title: "Lowest SEO scores", where: { status: { not: "ARCHIVED" }, seoScore: { lt: 80 } } },
};

async function productList(ctx: Ctx, key: string, page: number): Promise<Screen> {
  const { title, where } = LISTS[key] ?? LISTS.a;
  const [total, rows] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      orderBy: key === "s" ? { seoScore: "asc" } : { createdAt: "desc" },
      skip: page * PAGE,
      take: PAGE,
      select: { id: true, title: true, status: true, seoScore: true },
    }),
  ]);
  const nav = [
    ...(page > 0 ? [{ text: "‹ Newer", callback_data: `ls:${key}:${page - 1}` }] : []),
    ...((page + 1) * PAGE < total ? [{ text: "Older ›", callback_data: `ls:${key}:${page + 1}` }] : []),
  ];
  if (key === "s") nav.forEach((b) => (b.text = b.text.includes("Newer") ? "‹ Back" : "More ›"));
  return {
    text: total ? `<b>${title}</b>: ${total}\nTap one to control it, or type words to search.` : `<b>${title}</b>\nNothing here yet.`,
    keyboard: [
      ...rows.map((p) => productButton(key === "s" ? { ...p, title: `${p.seoScore} · ${p.title}` } : p)),
      ...(nav.length ? [nav] : []),
      [
        { text: "All", callback_data: "ls:a:0" },
        { text: "Drafts", callback_data: "ls:d:0" },
        { text: "Live", callback_data: "ls:l:0" },
      ],
      ...MENU_ROW,
    ],
  };
}

function findScreen(ctx: Ctx, c: FindChoice): Screen {
  const s = STORES[c.store];
  const set = (change: Partial<FindChoice>) => `fo:${encodeChoice({ ...c, ...change })}`;
  const count = FIND_COUNTS[(FIND_COUNTS.indexOf(c.count) + 1) % FIND_COUNTS.length];
  const keyword = withoutCommand(messageText(ctx.source));
  return {
    text: c.kind === "q" ? `Find new products for “${esc(shorten(keyword, 100))}”` : "Find trending products",
    keyboard: [
      [
        { text: `Store: ${s.label}`, callback_data: set({ store: STORE_KEYS[(STORE_KEYS.indexOf(c.store) + 1) % STORE_KEYS.length], trend: 0, dept: 0 }) },
        { text: `How many: ${c.count}`, callback_data: set({ count }) },
      ],
      ...(c.kind === "t"
        ? [
            [{ text: `List: ${s.trends[c.trend].label}`, callback_data: set({ trend: (c.trend + 1) % s.trends.length }) }],
            [{ text: `In: ${s.departments[c.dept].label}`, callback_data: `fd:${encodeChoice(c)}` }],
          ]
        : []),
      [{ text: c.publish ? "Then: publish if complete" : "Then: save as drafts", callback_data: set({ publish: !c.publish }) }],
      [{ text: "🔎 Find and import", callback_data: `fg:${encodeChoice(c)}` }],
      ...MENU_ROW,
    ],
  };
}

function departmentScreen(c: FindChoice): Screen {
  const buttons = STORES[c.store].departments.map((d, dept) => ({ text: d.label, callback_data: `fo:${encodeChoice({ ...c, dept })}` }));
  const keyboard: Keyboard = [];
  for (let i = 0; i < buttons.length; i += 2) keyboard.push(buttons.slice(i, i + 2));
  return { text: `Which ${STORES[c.store].label} department?`, keyboard };
}

async function seoScreen(ctx: Ctx, note?: string): Promise<Screen> {
  const where = { status: { not: "ARCHIVED" as PublishStatus } };
  const [good, fair, poor, unscored] = await Promise.all([
    db.product.count({ where: { ...where, seoScore: { gte: 80 } } }),
    db.product.count({ where: { ...where, seoScore: { gte: 50, lt: 80 } } }),
    db.product.count({ where: { ...where, seoScore: { lt: 50 } } }),
    db.product.count({ where: { ...where, seoScore: null } }),
  ]);
  return {
    text: [...(note ? [note, ""] : []), "<b>SEO health</b>", `🟢 Good (80 or more): ${good}`, `🟡 Fair (50 to 79): ${fair}`, `🔴 Needs work: ${poor}`, `⚪ Not scored: ${unscored}`].join("\n"),
    keyboard: [
      [{ text: "🛠 Fix SEO for all products", callback_data: "sa" }],
      ...(can(ctx.admin, "products") ? [[{ text: "📉 Lowest scores", callback_data: "ls:s:0" }]] : []),
      appButton(ctx.base, "Open SEO Manager", "/admin/seo"),
      ...MENU_ROW,
    ].filter((r) => r.length),
  };
}

async function statsScreen(ctx: Ctx): Promise<Screen> {
  const lines = ["<b>Your site</b>"];
  if (can(ctx.admin, "products")) {
    const [live, drafts, failed] = await Promise.all([
      db.product.count({ where: { status: "PUBLISHED" } }),
      db.product.count({ where: { status: { in: ["DRAFT", "REVIEW"] } } }),
      db.importJob.count({ where: { status: "FAILED" } }),
    ]);
    lines.push(`Products: ${live} live, ${drafts} drafts`, ...(failed ? [`Failed imports: ${failed}`] : []));
  }
  if (can(ctx.admin, "analytics")) {
    const now = new Date();
    const back = (days: number) => ({ from: new Date(now.getTime() - days * 86_400_000), to: now });
    const [day, week, month, top] = await Promise.all([totals(back(1)), totals(back(7)), totals(back(30)), topProducts(back(30), 5)]);
    const line = (label: string, t: typeof day) => `${label}: ${t.clicks} store clicks, ${t.views} page views`;
    lines.push("", line("Last 24 hours", day), line("Last 7 days", week), line("Last 30 days", month));
    if (top.length) lines.push("", "<b>Top products, 30 days</b>", ...top.map((p, i) => `${i + 1}. ${esc(shorten(p.title, 60))}: ${p.clicks} clicks`));
    lines.push("", "Clicks are not purchases.");
  }
  if (lines.length === 1) lines.push(NOT_ALLOWED);
  return {
    text: lines.join("\n"),
    keyboard: [[{ text: "🔄 Refresh", callback_data: "stats" }, ...(can(ctx.admin, "analytics") ? appButton(ctx.base, "Full report", "/admin/analytics") : [])], ...MENU_ROW],
  };
}

const JOB_ICON: Record<string, string> = { QUEUED: "⏳", RUNNING: "⚙️", COMPLETED: "✅", PARTIAL: "🟡", FAILED: "❌", CANCELLED: "🚫" };
const ownImports = (admin: BotAdmin) => (can(admin, "imports.all") ? {} : { createdById: admin.id });

async function importsScreen(ctx: Ctx): Promise<Screen> {
  const jobs = await db.importJob.findMany({
    where: ownImports(ctx.admin),
    orderBy: { createdAt: "desc" },
    take: 8,
    include: { product: { select: { title: true } } },
  });
  const name = (j: (typeof jobs)[number]) => j.product?.title ?? j.asin ?? j.input;
  return {
    text: jobs.length
      ? [
          "<b>Recent imports</b>",
          ...jobs.map((j) => `${JOB_ICON[j.status] ?? ""} ${esc(shorten(name(j), 70))} · ${relativeTime(j.createdAt)}${j.status === "FAILED" && j.error ? `\n   ${esc(shorten(j.error, 120))}` : ""}`),
        ].join("\n")
      : "No imports yet.",
    keyboard: [
      ...jobs.filter((j) => j.status === "FAILED").map((j) => [{ text: `🔁 Retry ${shorten(name(j), 40)}`, callback_data: `rt:${j.id}` }]),
      [{ text: "🔄 Refresh", callback_data: "im" }, ...appButton(ctx.base, "Import history", "/admin/import-history")],
      ...MENU_ROW,
    ],
  };
}

async function inboxScreen(ctx: Ctx): Promise<Screen> {
  const [unread, messages] = await Promise.all([
    db.contactMessage.count({ where: { isRead: false } }),
    db.contactMessage.findMany({ orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  return {
    text: messages.length
      ? [`<b>Inbox</b>: ${unread} unread`, ...messages.map((m) => `\n${m.isRead ? "" : "🔵 "}<b>${esc(shorten(m.name, 60))}</b> (${esc(m.email)}), ${relativeTime(m.createdAt)}\n${esc(shorten(m.message, 300))}`)].join("\n")
      : "No messages yet.",
    keyboard: [appButton(ctx.base, "Open inbox", "/admin/pages/inbox"), ...MENU_ROW].filter((r) => r.length),
  };
}

async function categoryScreen(productId: string, page: number): Promise<Screen> {
  const size = 16;
  const all = await db.category.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const buttons = all.slice(page * size, (page + 1) * size).map((c) => ({ text: shorten(c.name, 30), callback_data: `cs:${productId}:${c.id}` }));
  const keyboard: Keyboard = [];
  for (let i = 0; i < buttons.length; i += 2) keyboard.push(buttons.slice(i, i + 2));
  const nav = [
    ...(page > 0 ? [{ text: "‹ Back", callback_data: `ca:${page - 1}:${productId}` }] : []),
    ...((page + 1) * size < all.length ? [{ text: "More ›", callback_data: `ca:${page + 1}:${productId}` }] : []),
  ];
  return { text: all.length ? "Choose the main category:" : "There are no categories yet.", keyboard: [...keyboard, ...(nav.length ? [nav] : []), [{ text: "« Product", callback_data: `p:${productId}` }]] };
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

const BUTTONS: Record<string, { perm?: Permission; run: (ctx: Ctx, args: string[]) => Promise<void> }> = {
  menu: { run: async (ctx) => ctx.show(menu(ctx)) },
  add: { perm: "products", run: (ctx) => ctx.show({ text: ADD_HELP, keyboard: MENU_ROW }) },
  find: {
    perm: "products",
    run: (ctx) =>
      ctx.show({
        text: "Find products that are not on your site yet and import them with content and SEO done.",
        keyboard: [
          [{ text: "🔤 By product type", callback_data: "fq" }],
          [{ text: "🔥 Trending and best sellers", callback_data: `fo:${encodeChoice({ ...DEFAULT_CHOICE, kind: "t" })}` }],
          ...MENU_ROW,
        ],
      }),
  },
  fq: { perm: "products", run: (ctx) => askFind(ctx) },
  fo: { perm: "products", run: async (ctx, [c]) => withChoice(ctx, c, (choice) => ctx.show(findScreen(ctx, choice))) },
  fd: { perm: "products", run: async (ctx, [c]) => withChoice(ctx, c, (choice) => ctx.show(departmentScreen(choice))) },
  fg: { perm: "products", run: async (ctx, [c]) => withChoice(ctx, c, (choice) => runFind(ctx, choice)) },
  ad: { perm: "products", run: (ctx, [mode]) => runAdd(ctx, mode === "p" ? "PUBLISH" : "DRAFT") },
  ls: { perm: "products", run: async (ctx, [key, page]) => ctx.show(await productList(ctx, key, Math.max(0, Number(page) || 0))) },
  p: { perm: "products", run: async (ctx, [id]) => ctx.show(await productCard(id, ctx.base)) },
  st: {
    perm: "products",
    run: async (ctx, [to, id]) => {
      const [res] = await setProductStatus([id], to === "p" ? "PUBLISHED" : "DRAFT", ctx.admin.id);
      const note = res.ok ? (to === "p" ? "🚀 <b>Published.</b>" : "⏸ <b>Taken off the site and saved as a draft.</b>") : `⚠️ <b>Not published.</b> ${esc(res.reason ?? "")}`;
      await ctx.show(await productCard(id, ctx.base, note));
    },
  },
  seo: {
    perm: "products",
    run: async (ctx, [id]) => {
      if (!(await rateLimit(`ai:${ctx.admin.id}`, 30, 300)).ok) return ctx.show(await productCard(id, ctx.base, "⚠️ Too many fixes at once. Try again in a few minutes."));
      await ctx.show({ text: "🛠 Fixing SEO… filling missing details and writing thin texts can take a minute or two.", keyboard: [] });
      const r = await fixProductSeoNow(id);
      await audit({ adminId: ctx.admin.id, action: "seo.autofix", entityType: "Product", entityId: id, details: { fixes: r.fixed.length, before: r.before, after: r.after } });
      const note = `🛠 ${esc(shorten(describeFix(r, 3), 900))}`;
      await ctx.show(await productCard(id, ctx.base, note));
    },
  },
  ai: {
    perm: "products",
    run: (ctx, [id]) =>
      ctx.show({
        text: "Rewrite this product's title, text, pros, cons and FAQs with AI? The current text is replaced, also on the live page.",
        keyboard: [[{ text: "✨ Yes, rewrite", callback_data: `aiy:${id}` }, { text: "Cancel", callback_data: `p:${id}` }]],
      }),
  },
  aiy: { perm: "products", run: (ctx, [id]) => runRewrite(ctx, id) },
  ca: { perm: "products", run: async (ctx, [page, id]) => ctx.show(await categoryScreen(id, Math.max(0, Number(page) || 0))) },
  cs: {
    perm: "products",
    run: async (ctx, [id, categoryId]) => {
      const cat = await setProductsCategory([id], categoryId, ctx.admin.id);
      await ctx.show(await productCard(id, ctx.base, cat ? `🗂 Moved to <b>${esc(cat.name)}</b>.` : "That category no longer exists."));
    },
  },
  fl: {
    perm: "products",
    run: async (ctx, [which, id]) => {
      const flag = which === "F" ? "isFeatured" : which === "T" ? "isTrending" : "isRecommended";
      const p = await db.product.findUnique({ where: { id } });
      if (p) {
        await db.product.update({ where: { id }, data: { [flag]: !p[flag] } });
        await audit({ adminId: ctx.admin.id, action: "product.bulk_flag", entityType: "Product", details: { ids: [id], flag, value: !p[flag] } });
        if (p.status === "PUBLISHED") revalidatePublic(p.slug);
      }
      await ctx.show(await productCard(id, ctx.base));
    },
  },
  del: {
    perm: "products.delete",
    run: async (ctx, [id]) => {
      const p = await db.product.findUnique({ where: { id }, select: { title: true } });
      if (!p) return ctx.show(await productCard(id, ctx.base));
      await ctx.show({
        text: `Delete <b>${esc(shorten(p.title, 200))}</b>? This can't be undone.`,
        keyboard: [[{ text: "🗑 Yes, delete", callback_data: `dly:${id}` }, { text: "Cancel", callback_data: `p:${id}` }]],
      });
    },
  },
  dly: {
    perm: "products.delete",
    run: async (ctx, [id]) => {
      const n = await deleteProducts([id], ctx.admin.id);
      await ctx.show({ text: n ? "🗑 Deleted." : "It was already deleted.", keyboard: [[{ text: "📦 Products", callback_data: "ls:a:0" }], ...MENU_ROW] });
    },
  },
  sx: { perm: "seo", run: async (ctx) => ctx.show(await seoScreen(ctx)) },
  sa: {
    perm: "seo",
    run: async (ctx) => {
      if (!(await rateLimit("telegram:seo-all", 1, 60)).ok) return ctx.show(await seoScreen(ctx, "This was just started. Try again in a minute."));
      await ctx.show({ text: "🛠 Fixing SEO for all products. This can take a few minutes; I'll update this message.", keyboard: [] });
      const { message, background } = await fixAllSeo(ctx.admin.id);
      await ctx.show(await seoScreen(ctx, `⏳ ${esc(message)}`));
      // This already runs after the webhook answered, so the writing can simply be awaited here.
      await background();
      await ctx.show(await seoScreen(ctx, "✅ SEO fixes and AI writing finished. Scores are updated."));
    },
  },
  stats: { run: async (ctx) => ctx.show(await statsScreen(ctx)) },
  im: { perm: "products", run: async (ctx) => ctx.show(await importsScreen(ctx)) },
  ib: { perm: "inbox", run: async (ctx) => ctx.show(await inboxScreen(ctx)) },
  rt: {
    perm: "products",
    run: async (ctx, [id]) => {
      const own = await db.importJob.findFirst({ where: { id, ...ownImports(ctx.admin) }, select: { id: true } });
      const job = own && (await retryImportJob(id));
      if (!job) return ctx.show({ text: "That import can't be retried any more.", keyboard: MENU_ROW });
      await audit({ adminId: ctx.admin.id, action: "import.retry", entityType: "ImportJob", entityId: id });
      await ctx.show({ text: "⏳ Trying again. I'll message you when it is done.", keyboard: MENU_ROW });
      await reportWhenDone([id], ctx.chatId);
      await processImportJobById(id);
    },
  },
  bp: {
    perm: "products",
    run: async (ctx, [batch]) => {
      const jobs = await db.importJob.findMany({
        where: { telegramBatch: batch, telegramChatId: String(ctx.chatId), productId: { not: null } },
        select: { product: { select: { id: true, status: true, title: true } } },
      });
      const drafts = jobs.flatMap((j) => (j.product && j.product.status !== "PUBLISHED" ? [j.product] : []));
      const results = await setProductStatus([...new Set(drafts.map((p) => p.id))], "PUBLISHED", ctx.admin.id);
      const blocked = results.filter((r) => !r.ok);
      await ctx.show({
        text: [
          `🚀 Published ${results.length - blocked.length} of ${results.length}.`,
          ...blocked.slice(0, 15).map((b) => `• ${esc(shorten(drafts.find((p) => p.id === b.id)?.title ?? "", 60))}: ${esc(b.reason ?? "")}`),
        ].join("\n"),
        keyboard: [[{ text: "📝 Drafts", callback_data: "ls:d:0" }], ...MENU_ROW],
      });
    },
  },
};

async function onButton(ctx: Ctx, queryId: string, data: string) {
  const [name, ...args] = data.split(":");
  const button = Object.hasOwn(BUTTONS, name) ? BUTTONS[name] : undefined;
  if (button?.perm && !can(ctx.admin, button.perm)) return answer(queryId, NOT_ALLOWED);
  await answer(queryId);
  if (button) await button.run(ctx, args);
}

// ---------------------------------------------------------------------------
// Longer actions
// ---------------------------------------------------------------------------

async function withChoice(ctx: Ctx, raw: string, run: (c: FindChoice) => Promise<void>) {
  const c = decodeChoice(raw ?? "");
  // A search needs the words from the user's message; Telegram drops them when that message was deleted.
  if (!c || (c.kind === "q" && withoutCommand(messageText(ctx.source)).length < 2)) {
    return ctx.show({ text: "I can't see what to look for any more. Send it again with /find.", keyboard: MENU_ROW });
  }
  return run(c);
}

/** Starts queued imports and asks for one report when they are all done. */
async function startImports(ctx: Ctx, results: ImportItem[]) {
  const ids = results.flatMap((r) => (r.jobId ? [r.jobId] : []));
  await reportWhenDone(ids, ctx.chatId);
  // The background worker does the rest; this just starts the first ones sooner.
  if (ids.length === 1) await processImportJobById(ids[0]);
  else if (ids.length) await drainQueue(2);
}

async function runAdd(ctx: Ctx, mode: "DRAFT" | "PUBLISH") {
  const text = messageText(ctx.source);
  if (!readProductText(text).inputs.length) return ctx.show({ text: "I can't see your link any more. Send it again.", keyboard: MENU_ROW });
  if (!(await rateLimit(`import:${ctx.admin.id}`, 60, 60)).ok) return ctx.show({ text: "Too many imports. Wait a minute and try again.", keyboard: MENU_ROW });
  await ctx.show({ text: "⏳ Checking the link…", keyboard: [] });
  const results = await quickAdd(text, { mode, adminId: ctx.admin.id });
  const queued = results.filter((r) => r.jobId);
  const exists = results.filter((r) => r.result === "exists");
  if (results.length === 1 && exists.length) return ctx.show(await productCard(exists[0].productId!, ctx.base, "This product is already on your site."));
  const bad = results.filter((r) => r.result === "invalid");
  await ctx.show({
    text: [
      ...(queued.length ? [`⏳ Importing ${queued.length} product${queued.length === 1 ? "" : "s"}. I'll message you when ${queued.length === 1 ? "it is" : "they are"} done.`] : ["Nothing to import."]),
      ...(exists.length ? [`${exists.length} already on your site.`] : []),
      ...bad.map((b) => `⚠️ ${esc(shorten(b.input, 80))}: ${esc(b.error ?? "not a product link")}`),
    ].join("\n"),
    keyboard: MENU_ROW,
  });
  await startImports(ctx, queued);
}

async function runFind(ctx: Ctx, c: FindChoice) {
  const parsed = storeQuerySchema.safeParse(choiceQuery(c, withoutCommand(messageText(ctx.source)).slice(0, 100)));
  if (!parsed.success) return ctx.show({ text: esc(parsed.error.issues[0].message), keyboard: MENU_ROW });
  if (!(await rateLimit(`import-bulk:${ctx.admin.id}`, 10, 600)).ok) return ctx.show({ text: "Too many bulk imports. Wait a few minutes and try again.", keyboard: MENU_ROW });
  const { label } = STORES[c.store];
  await ctx.show({ text: `🔎 Looking on ${label}…`, keyboard: [] });
  let found;
  try {
    found = await findProducts(parsed.data, c.count, ctx.admin.id);
  } catch (e) {
    if (!(e instanceof FindLimitError)) throw e;
    return ctx.show({ text: esc(e.message), keyboard: [[{ text: "🔁 Try again", callback_data: `fg:${encodeChoice(c)}` }], ...MENU_ROW] });
  }
  if (!found.items) {
    return ctx.show({
      text: `⚠️ ${esc(found.error)}\n\n${label} is refusing this server right now. Try another store or try later. On a computer, the AI Bulk Scraper page can read a list you copy from ${label}. Adding single links here may still work.`,
      keyboard: [[{ text: "« Change search", callback_data: `fo:${encodeChoice(c)}` }], ...MENU_ROW],
    });
  }
  const items = found.items.flatMap((i) => {
    const ok = listItemSchema.safeParse(i);
    return ok.success ? [ok.data] : [];
  });
  if (!items.length) return ctx.show({ text: found.existing ? `All ${found.existing} products found are already on your site.` : "No products found.", keyboard: MENU_ROW });
  const results = await importFoundProducts(items, { mode: c.publish ? "PUBLISH" : "DRAFT", research: await webResearchAvailable(), adminId: ctx.admin.id });
  const queued = results.filter((r) => r.jobId);
  await ctx.show({
    text: [`⏳ Importing ${queued.length} products from ${label}. I'll message you when they are all done.`, "", ...items.slice(0, 20).map((i) => `• ${esc(shorten(i.title, 70))}`), ...(items.length > 20 ? [`…and ${items.length - 20} more`] : [])].join("\n"),
    keyboard: MENU_ROW,
  });
  await startImports(ctx, queued);
}

async function runRewrite(ctx: Ctx, id: string) {
  if (!(await aiConfigured())) return ctx.show(await productCard(id, ctx.base, "⚠️ Add an AI key in AI Settings first."));
  if (!(await rateLimit(`ai:${ctx.admin.id}`, 30, 300)).ok) return ctx.show(await productCard(id, ctx.base, "⚠️ AI limit reached. Try again in a few minutes."));
  await ctx.show({ text: "✨ Writing… this takes up to a minute or two.", keyboard: [] });
  let note: string;
  try {
    const gen = await generateProductContent(id, "all");
    await applyGeneratedContent(id, gen.values);
    await db.aIContentJob.create({
      data: { kind: "product_full", status: "COMPLETED", productId: id, model: gen.model, promptTokens: gen.usage.prompt, completionTokens: gen.usage.completion, validation: { warnings: gen.warnings }, finishedAt: new Date() },
    });
    await refreshCompleteness(id);
    const { published, slug } = await applySeoFixes(id);
    if (published) revalidatePublic(slug);
    await audit({ adminId: ctx.admin.id, action: "product.ai_rewrite", entityType: "Product", entityId: id });
    note = `✨ <b>Rewritten and SEO checked.</b>${gen.warnings.length ? `\n${esc(shorten(gen.warnings.join(" "), 400))}` : ""}`;
  } catch (e) {
    if (!(e instanceof AIError)) throw e;
    note = `⚠️ ${esc(e.message)}`;
  }
  await ctx.show(await productCard(id, ctx.base, note));
}
