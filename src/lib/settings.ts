import "server-only";
import { cache } from "react";
import { z } from "zod";
import { db } from "@/lib/db";
import { parseCuelinksId } from "@/lib/affiliate/route";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/crypto";

// ---------------------------------------------------------------------------
// Setting groups. Non-secret values live in one JSON row per group; secret
// values live in separate encrypted rows ("secret:<group>.<field>").
// ---------------------------------------------------------------------------

const optionalUrl = z.union([z.literal(""), z.string().url()]).default("");

export const siteSettingsSchema = z.object({
  name: z.string().min(1).max(80).default("Smart Buy Guide"),
  tagline: z.string().max(160).default("Honest product research and buying guides for India"),
  url: optionalUrl,
  logoUrl: optionalUrl,
  faviconUrl: optionalUrl,
  organizationName: z.string().max(120).default(""),
  contactEmail: z.union([z.literal(""), z.string().email()]).default(""),
  defaultLanguage: z.enum(["en", "hi"]).default("en"),
  gaMeasurementId: z.union([z.literal(""), z.string().regex(/^G-[A-Z0-9]+$/)]).default(""),
  /** Google Tag Manager container ID. Always in the page HTML; Consent Mode keeps it cookie-free until Accept. */
  gtmContainerId: z.union([z.literal(""), z.string().trim().toUpperCase().regex(/^GTM-[A-Z0-9]+$/, "Use the form GTM-XXXXXXX")]).default("GTM-NS2NJ3HV"),
  /** Meta (Facebook) Pixel ID: digits only. Same consent rules as GA4. */
  metaPixelId: z.union([z.literal(""), z.string().trim().regex(/^\d{6,20}$/, "The Pixel ID is a number, e.g. 123456789012345")]).default(""),
  /** Microsoft Clarity project ID. Same consent rules as GA4. */
  clarityProjectId: z.union([z.literal(""), z.string().trim().regex(/^[a-z0-9]{6,20}$/i, "Letters and numbers only, e.g. abcd1234ef")]).default(""),
  gscVerification: z.string().max(200).default(""),
  bingVerification: z.string().max(200).default(""),
  social: z
    .object({
      twitter: optionalUrl,
      facebook: optionalUrl,
      instagram: optionalUrl,
      youtube: optionalUrl,
      linkedin: optionalUrl,
    })
    .default({ twitter: "", facebook: "", instagram: "", youtube: "", linkedin: "" }),
});

export const amazonSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  marketplace: z.enum(["IN"]).default("IN"),
  partnerTag: z.string().max(64).default(""),
  additionalPartnerTags: z.array(z.string().max(64)).default([]),
  credentialId: z.string().max(200).default(""),
  credentialVersion: z.enum(["3.1", "3.2", "3.3"]).default("3.2"),
  showPrices: z.boolean().default(true),
  offerCacheMinutes: z.number().int().min(5).max(60).default(60),
  itemCacheHours: z.number().int().min(1).max(24).default(24),
  maxRequestsPerSecond: z.number().min(0.1).max(10).default(1),
});

/** Flipkart Affiliate Program. The API token is a secret stored separately. */
export const flipkartSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  /** Flipkart affiliate tracking ID (affid), added to Flipkart links that have none. */
  affiliateId: z.string().trim().max(64).regex(/^[A-Za-z0-9_.-]*$/, "Letters, numbers, dot, dash and underscore only").default(""),
  /** Other site Flipkart affiliate IDs, used to recognise your own links. */
  additionalAffiliateIds: z.array(z.string().trim().max(64).regex(/^[A-Za-z0-9_.-]+$/)).max(20).default([]),
  showPrices: z.boolean().default(true),
  /** A Flipkart price is shown only if fetched within this many hours. */
  priceCacheHours: z.number().int().min(1).max(24).default(6),
});

/** Link parameters of a direct partnership, e.g. "aff_id=me". */
const linkParams = z
  .string()
  .trim()
  .max(300)
  .regex(/^([A-Za-z0-9_.-]+=[^&=\s?#]+(&[A-Za-z0-9_.-]+=[^&=\s?#]+)*)?$/, "Write it as name=value, several joined with &")
  .default("");

/** Cuelinks (affiliate network) for stores without an own affiliate ID yet. */
export const cuelinksSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  /** Channel ID (cid) or publisher ID. A pasted Cuelinks link is reduced to its ID. */
  publisherId: z
    .string()
    .trim()
    .max(2048)
    .default("")
    .transform((v, ctx) => {
      if (!v) return "";
      const id = parseCuelinksId(v);
      if (!id) ctx.addIssue({ code: "custom", message: "Paste your Cuelinks channel ID (a number), or a linksredirect.com link made in Cuelinks. A short clnk.in link doesn't show the ID." });
      return id ?? "";
    }),
  flipkart: z.boolean().default(true),
  myntra: z.boolean().default(true),
  /** What Cuelinks shows next to a sale: the product's page name, also with the button that was pressed, or nothing. */
  subId: z.enum(["product", "button", "none"]).default("product"),
  /** Where the Myntra parameters were saved before Myntra had its own settings (see getSettings). */
  myntraParams: linkParams,
});

export const myntraSettingsSchema = z.object({
  /** "earning": only while Myntra links go through Cuelinks or carry the site's own parameters. */
  showButtons: z.enum(["always", "earning", "never"]).default("always"),
  /** Added to Myntra links that do not go through Cuelinks. */
  linkParams,
});

export const AI_PROVIDER_TYPES = ["openai", "anthropic", "gemini", "openai-compatible"] as const;
export type AIProviderType = (typeof AI_PROVIDER_TYPES)[number];

/** One AI provider in the fallback chain. Its API key is stored separately (encrypted). */
export const aiProviderSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  type: z.enum(AI_PROVIDER_TYPES),
  label: z.string().trim().max(60).default(""),
  model: z.string().trim().min(1).max(100),
  baseUrl: optionalUrl,
  enabled: z.boolean().default(true),
});
export type AIProvider = z.infer<typeof aiProviderSchema>;

export const aiSettingsSchema = z.object({
  /** Providers in priority order. Empty means the single legacy provider below. */
  providers: z.array(aiProviderSchema).max(6).default([]),
  provider: z.enum(["openai", "openai-compatible"]).default("openai"),
  baseUrl: optionalUrl,
  model: z.string().min(1).max(100).default("gpt-5-mini"),
  temperature: z.number().min(0).max(2).default(0.6),
  maxOutputTokens: z.number().int().min(500).max(32000).default(6000),
  writingStyle: z
    .string()
    .max(500)
    .default("Clear, helpful and neutral, like an experienced Indian tech and home-products editor."),
  language: z.enum(["en", "hi"]).default("en"),
  contentLength: z.enum(["short", "standard", "long"]).default("standard"),
  autoGenerateOnImport: z.boolean().default(true),
});

export const seoSettingsSchema = z.object({
  titleTemplate: z.string().max(80).default("%s | {site}"),
  defaultMetaDescription: z.string().max(200).default(""),
  defaultOgImage: optionalUrl,
  twitterHandle: z.string().max(40).default(""),
  noindexSite: z.boolean().default(false),
  productsPerSitemap: z.number().int().min(100).max(50000).default(5000),
});

export const publishingSettingsSchema = z.object({
  defaultImportMode: z.enum(["DRAFT", "PUBLISH"]).default("DRAFT"),
  allowPublishIncomplete: z.boolean().default(false),
  minSeoScoreToPublish: z.number().int().min(0).max(100).default(0),
  /** Product pages take their accent color from the product image when none was set by hand. */
  autoAccentColor: z.boolean().default(true),
});

export const complianceSettingsSchema = z.object({
  associateStatement: z.string().max(300).default("As an Amazon Associate I earn from qualifying purchases."),
  disclosureText: z
    .string()
    .max(600)
    .default(
      "This page contains affiliate links. If you buy through them, we may earn a commission at no extra cost to you.",
    ),
  independenceStatement: z
    .string()
    .max(400)
    .default("We are an independent website and are not owned, operated, sponsored or endorsed by Amazon."),
  flipkartStatement: z
    .string()
    .max(300)
    .default("We may also earn a commission from purchases made on Flipkart through our links."),
  myntraStatement: z
    .string()
    .max(300)
    .default("We may also earn a commission from purchases made on Myntra through our links."),
  priceDisclaimer: z
    .string()
    .max(300)
    .default("Product prices and availability are accurate as of the date/time indicated and are subject to change."),
  showCookieBanner: z.boolean().default(true),
  analyticsRequiresConsent: z.boolean().default(true),
  clickRetentionDays: z.number().int().min(30).max(1095).default(395),
});

export const smtpSettingsSchema = z.object({
  host: z.string().max(200).default(""),
  port: z.number().int().min(1).max(65535).default(587),
  secure: z.boolean().default(false),
  user: z.string().max(200).default(""),
  from: z.string().max(200).default(""),
  notifyEmail: z.union([z.literal(""), z.string().email()]).default(""),
});

export const googleSettingsSchema = z.object({
  searchConsoleProperty: z.string().max(200).default(""),
});

/** Telegram bot that controls the site. The bot token is a secret stored separately; both are saved only by the Telegram settings page. */
export const telegramSettingsSchema = z.object({
  /** Username of the connected bot, without @. Empty when no bot is connected. */
  botUsername: z.string().max(64).default(""),
  /** What the button next to the message box does: open the mini app, or list the bot's commands. */
  menuButton: z.enum(["app", "commands"]).default("app"),
  /** One message a day with what happened on the site. */
  summary: z
    .object({
      enabled: z.boolean().default(true),
      /** Time of day in India, 24-hour "HH:MM". */
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("20:00"),
      /** owner: only owners get it. everyone: every admin connected to the bot does. */
      to: z.enum(["owner", "everyone"]).default("owner"),
      /** When these settings were saved. A time that had already passed then waits for the next day. */
      since: z.string().datetime().optional(),
    })
    .default({ enabled: true, time: "20:00", to: "owner" }),
});

/** AI usage page: what is left on each AI account (counted down from recorded use) and prices typed in by hand. */
export const aiUsageSettingsSchema = z.object({
  /** By account: "anthropic", "openai", "gemini", or the provider id of an OpenAI-compatible service. */
  budgets: z
    .record(
      z.string().max(40),
      z.object({
        /** credit: a prepaid balance, counted from `since`. monthly: a limit that starts again on the 1st (IST). */
        mode: z.enum(["credit", "monthly"]),
        amount: z.number().min(0).max(1_000_000),
        since: z.string().datetime(),
      }),
    )
    .default({}),
  /** US dollars per million tokens; replaces the list price of a model. */
  prices: z.array(z.object({ model: z.string().trim().min(1).max(100), input: z.number().min(0).max(10_000), output: z.number().min(0).max(10_000) })).max(50).default([]),
});

/** Autopilot: adds products on a schedule without anyone starting it. Saved only by the Autopilot page. */
const everyHours = z.union([z.literal(6), z.literal(12), z.literal(24), z.literal(72), z.literal(168)]).default(24);

/** Two parts with their own switch and schedule: adding new products, and fixing drafts. */
export const autopilotSettingsSchema = z.object({
  // ---- New products
  enabled: z.boolean().default(false),
  /** Who saved it last: the products are added in this person's name. */
  adminId: z.string().max(60).default(""),
  /** The schedule counts from this moment. */
  since: z.string().datetime().default("2026-01-01T00:00:00.000Z"),
  everyHours,
  /** Hour of the day in India. */
  hour: z.number().int().min(0).max(23).default(9),
  perRun: z.number().int().min(1).max(20).default(5),
  stores: z.array(z.enum(["amazon", "flipkart", "myntra"])).min(1, "Choose at least one store.").max(3).default(["amazon", "flipkart", "myntra"]),
  /** Tells settings saved since Myntra became a choice from older ones (see addMyntra). */
  myntraOffered: z.literal(true).default(true),
  keywords: z.array(z.string().trim().min(2).max(100)).max(50).default([]),
  trends: z.boolean().default(true),
  season: z.boolean().default(true),
  audience: z.boolean().default(false),
  /** Check the added products and publish the ones that pass. Off: they stay drafts. */
  publishNew: z.boolean().default(true),

  // ---- Fix drafts
  fixDrafts: z.boolean().default(false),
  fixSince: z.string().datetime().default("2026-01-01T00:00:00.000Z"),
  fixEveryHours: everyHours,
  fixHour: z.number().int().min(0).max(23).default(9),
  draftsPerRun: z.number().int().min(1).max(30).default(10),
  /** Publish the drafts that pass. Off: they are only fixed. */
  publishDrafts: z.boolean().default(true),
  /** Drafts (product ids) a person keeps back from it. */
  hold: z.array(z.string().max(60)).max(5000).default([]),
  /** Also improve products already on the site whose SEO is bad. */
  repairSeo: z.boolean().default(true),
  /** Delete drafts that Autopilot could not fix, this many days after its last try. */
  deleteDrafts: z.boolean().default(true),
  deleteAfterDays: z.number().int().min(1).max(365).default(7),
  /** The days count from this moment at the earliest, so nothing goes right after a change. Set by the first run. */
  deleteSince: z.string().datetime().nullable().default(null),

  // ---- Both
  /** Paid web search when a store blocks the server. */
  webSearch: z.boolean().default(true),
  telegram: z.boolean().default(true),
  /** No run while the site's estimated AI cost this month (US dollars) is at or above this. */
  monthlyLimit: z.number().min(1).max(10_000).default(10),
});

/** Settings saved when Autopilot was one switch: the drafts part starts out the way it worked then. */
export function splitAutopilot(stored: unknown): unknown {
  const old = stored as Record<string, unknown> | null | undefined;
  if (!old || typeof old !== "object" || !("enabled" in old) || "fixDrafts" in old) return stored;
  return {
    ...old,
    publishNew: old.publishDrafts,
    fixDrafts: old.enabled === true && (old.publishDrafts !== false || old.repairSeo !== false),
    fixSince: old.since,
    fixEveryHours: old.everyHours,
    fixHour: old.hour,
  };
}

/** "Amazon and Flipkart" meant every store before Dec 24, 2026, so it goes on meaning that with Myntra. */
export function addMyntra(stored: unknown): unknown {
  const old = stored as Record<string, unknown> | null | undefined;
  if (!old || typeof old !== "object" || "myntraOffered" in old || !Array.isArray(old.stores) || old.stores.length < 2) return stored;
  return { ...old, stores: [...old.stores, "myntra"] };
}

export const settingSchemas = {
  site: siteSettingsSchema,
  amazon: amazonSettingsSchema,
  flipkart: flipkartSettingsSchema,
  cuelinks: cuelinksSettingsSchema,
  myntra: myntraSettingsSchema,
  ai: aiSettingsSchema,
  seo: seoSettingsSchema,
  publishing: publishingSettingsSchema,
  compliance: complianceSettingsSchema,
  smtp: smtpSettingsSchema,
  google: googleSettingsSchema,
  telegram: telegramSettingsSchema,
  aiUsage: aiUsageSettingsSchema,
  autopilot: z.preprocess((v) => addMyntra(splitAutopilot(v)), autopilotSettingsSchema),
} as const;

export type SettingGroup = keyof typeof settingSchemas;
export type Settings<G extends SettingGroup> = z.infer<(typeof settingSchemas)[G]>;

/** Secret fields per group, and the environment variable used as fallback. */
export const secretFields = {
  amazon: { credentialSecret: "AMAZON_CREATORS_CREDENTIAL_SECRET" },
  flipkart: { apiToken: "FLIPKART_AFFILIATE_TOKEN" },
  ai: { apiKey: "OPENAI_API_KEY" },
  smtp: { password: "SMTP_PASSWORD" },
  google: { serviceAccountJson: "GOOGLE_SERVICE_ACCOUNT_JSON" },
  telegram: { botToken: "TELEGRAM_BOT_TOKEN" },
} as const;

type SecretGroup = keyof typeof secretFields;
type SecretName<G extends SecretGroup> = keyof (typeof secretFields)[G] & string;

/** Environment fallbacks for non-secret fields. */
const envDefaults: Partial<Record<SettingGroup, Record<string, string | undefined>>> = {
  amazon: {
    partnerTag: process.env.AMAZON_PARTNER_TAG,
    credentialId: process.env.AMAZON_CREATORS_CREDENTIAL_ID,
    credentialVersion: process.env.AMAZON_CREATORS_CREDENTIAL_VERSION,
  },
  flipkart: { affiliateId: process.env.FLIPKART_AFFILIATE_ID },
  ai: { model: process.env.OPENAI_MODEL, baseUrl: process.env.OPENAI_BASE_URL },
  site: { url: process.env.NEXT_PUBLIC_SITE_URL },
};

// One database read per settings group per request: the layout, page and metadata
// of a request all read the same groups. Outside a React render this is not cached.
const readSettingsRow = cache((key: string) => db.websiteSettings.findUnique({ where: { key } }));

export async function getSettings<G extends SettingGroup>(group: G): Promise<Settings<G>> {
  const row = await readSettingsRow(group as string);
  const fromEnv = Object.fromEntries(
    Object.entries(envDefaults[group] ?? {}).filter(([, v]) => v !== undefined && v !== ""),
  );
  let stored = (row?.value as Record<string, unknown> | undefined) ?? {};
  // Until Myntra settings are saved once, its parameters are still among the Cuelinks settings.
  if (group === "myntra" && !row) stored = { linkParams: (await getSettings("cuelinks")).myntraParams };
  const merged = { ...fromEnv, ...stored };
  const parsed = settingSchemas[group].safeParse(merged);
  if (parsed.success) return parsed.data as Settings<G>;
  // Fall back to defaults if stored data no longer matches the schema.
  console.warn(`[settings] invalid stored settings for "${group}", using defaults`, parsed.error.issues);
  return settingSchemas[group].parse(fromEnv) as Settings<G>;
}

export async function saveSettings<G extends SettingGroup>(group: G, value: Settings<G>) {
  const parsed = settingSchemas[group].parse(value);
  await db.websiteSettings.upsert({
    where: { key: group },
    create: { key: group, value: parsed as object },
    update: { value: parsed as object },
  });
}

export async function getSecret<G extends SecretGroup>(group: G, name: SecretName<G>): Promise<string> {
  const row = await db.websiteSettings.findUnique({ where: { key: `secret:${group}.${name}` } });
  if (row && typeof row.value === "string" && row.value) {
    try {
      return decryptSecret(row.value);
    } catch (err) {
      console.error(`[settings] could not decrypt secret ${group}.${name}`, err);
      return "";
    }
  }
  const envName = (secretFields[group] as Record<string, string>)[name];
  return (envName && process.env[envName]) || "";
}

/** Sets a secret. An empty string removes the stored secret (env fallback applies). */
export async function setSecret<G extends SecretGroup>(group: G, name: SecretName<G>, value: string) {
  const key = `secret:${group}.${name}`;
  if (!value) {
    await db.websiteSettings.deleteMany({ where: { key } });
    return;
  }
  const encrypted = encryptSecret(value);
  await db.websiteSettings.upsert({
    where: { key },
    create: { key, value: encrypted, isSecret: true },
    update: { value: encrypted, isSecret: true },
  });
}

/** Masked secret state for admin UI (never returns the secret itself). */
export async function secretStatus<G extends SecretGroup>(group: G, name: SecretName<G>) {
  const row = await db.websiteSettings.findUnique({ where: { key: `secret:${group}.${name}` } });
  const envName = (secretFields[group] as Record<string, string>)[name];
  if (row) {
    let masked = "••••••••";
    try {
      masked = maskSecret(decryptSecret(row.value as string));
    } catch {
      /* keep generic mask */
    }
    return { configured: true, source: "database" as const, masked };
  }
  if (envName && process.env[envName]) {
    return { configured: true, source: "environment" as const, masked: maskSecret(process.env[envName]) };
  }
  return { configured: false, source: null, masked: "" };
}

// ---------------------------------------------------------------------------
// AI provider keys. The provider with id "primary" uses the original ai.apiKey
// secret (so existing setups keep working); others use "secret:ai.provider.<id>".
// ---------------------------------------------------------------------------

const providerEnvKey: Record<AIProviderType, string | undefined> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
  "openai-compatible": undefined,
};

const providerSecretKey = (id: string) => `secret:ai.provider.${id}`;

export async function getProviderKey(p: { id: string; type: AIProviderType }): Promise<string> {
  if (p.id === "primary") {
    const k = await getSecret("ai", "apiKey");
    if (k || p.type === "openai") return k;
  } else {
    const row = await db.websiteSettings.findUnique({ where: { key: providerSecretKey(p.id) } });
    if (row && typeof row.value === "string" && row.value) {
      try {
        return decryptSecret(row.value);
      } catch (err) {
        console.error(`[settings] could not decrypt key for AI provider ${p.id}`, err);
        return "";
      }
    }
  }
  const env = providerEnvKey[p.type];
  return (env && process.env[env]) || "";
}

/** Sets an AI provider key. An empty string removes it. */
export async function setProviderKey(id: string, value: string) {
  if (id === "primary") return setSecret("ai", "apiKey", value);
  const key = providerSecretKey(id);
  if (!value) {
    await db.websiteSettings.deleteMany({ where: { key } });
    return;
  }
  const encrypted = encryptSecret(value);
  await db.websiteSettings.upsert({ where: { key }, create: { key, value: encrypted, isSecret: true }, update: { value: encrypted, isSecret: true } });
}

/** Masked key state for the admin UI (never returns the key itself). */
export async function providerKeyStatus(p: { id: string; type: AIProviderType }) {
  if (p.id === "primary") {
    const s = await secretStatus("ai", "apiKey");
    if (s.configured) return s;
  } else {
    const row = await db.websiteSettings.findUnique({ where: { key: providerSecretKey(p.id) } });
    if (row) {
      let masked = "••••••••";
      try {
        masked = maskSecret(decryptSecret(row.value as string));
      } catch {
        /* keep generic mask */
      }
      return { configured: true, source: "database" as const, masked };
    }
  }
  const env = providerEnvKey[p.type];
  if (env && process.env[env]) return { configured: true, source: "environment" as const, masked: maskSecret(process.env[env]) };
  return { configured: false, source: null, masked: "" };
}

/** The provider chain in priority order; the legacy single provider when none are set up. */
export function providerChain(ai: Settings<"ai">): AIProvider[] {
  if (ai.providers.length) return ai.providers;
  return [{ id: "primary", type: ai.provider, label: "", model: ai.model, baseUrl: ai.baseUrl, enabled: true }];
}
