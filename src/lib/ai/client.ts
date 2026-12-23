import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { db } from "@/lib/db";
import { pricedUsage, type AiUsage } from "@/lib/ai/pricing";
import { getProviderKey, getSettings, providerChain, type AIProvider, type Settings } from "@/lib/settings";

/**
 * AI access with priority-based fallback. Providers are tried in the order set
 * in AI Settings; when one fails (bad key, rate limit, outage, invalid output),
 * the next one is used. A provider that just failed is skipped for a short
 * cool-down so every request does not wait on it again.
 */

export class AIError extends Error {
  constructor(message: string, public readonly retryable = false) {
    super(message);
    this.name = "AIError";
  }
}

export type ResolvedProvider = AIProvider & { apiKey: string };
export type AIContext = { settings: Settings<"ai">; providers: ResolvedProvider[] };

const PROVIDER_NAMES: Record<AIProvider["type"], string> = {
  openai: "OpenAI",
  anthropic: "Anthropic Claude",
  gemini: "Google Gemini",
  "openai-compatible": "OpenAI-compatible",
};
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";

export function providerName(p: Pick<AIProvider, "type" | "label" | "model">) {
  return `${p.label || PROVIDER_NAMES[p.type]} (${p.model})`;
}

async function resolveProviders(settings: Settings<"ai">): Promise<ResolvedProvider[]> {
  const out: ResolvedProvider[] = [];
  for (const p of providerChain(settings)) {
    if (!p.enabled) continue;
    if (p.type === "openai-compatible" && !p.baseUrl) continue;
    const apiKey = await getProviderKey(p);
    if (apiKey) out.push({ ...p, apiKey });
  }
  return out;
}

export async function getAIContext(): Promise<AIContext> {
  const settings = await getSettings("ai");
  const providers = await resolveProviders(settings);
  if (!providers.length) throw new AIError("AI is not configured: add a provider and its API key in AI Settings.");
  return { settings, providers };
}

export async function aiConfigured() {
  return (await resolveProviders(await getSettings("ai"))).length > 0;
}

export async function logAiRequest(entry: { operation: string; success: boolean; durationMs: number; statusCode?: number; error?: string; meta?: object }) {
  await db.aPIRequestLog
    .create({
      data: {
        provider: "AI",
        operation: entry.operation,
        success: entry.success,
        durationMs: entry.durationMs,
        statusCode: entry.statusCode,
        errorMessage: entry.error?.slice(0, 1000),
        meta: entry.meta,
      },
    })
    .catch(() => undefined);
}

// ---------------------------------------------------------------- cool-down

const coolDown = new Map<string, number>();
const coolKey = (p: ResolvedProvider) => `${p.id}:${p.model}`;

function coolDownMs(status: number | undefined) {
  if (status === 401 || status === 403) return 15 * 60_000; // bad key: wait until it is fixed
  if (status === 404) return 15 * 60_000; // unknown model
  if (status === 429 || status === undefined || status >= 500) return 2 * 60_000;
  return 0;
}

// ---------------------------------------------------------------- one call

type CallResult = { content: string; usage: AiUsage; model: string; truncated: boolean; refusal?: string };
type JsonRequest = { system: string; user: string; schemaName: string; jsonSchema: Record<string, unknown>; maxTokens: number; temperature: number };

/** A failed call. `usage` is set when the provider answered, and so charged for it. */
export class ProviderError extends Error {
  constructor(message: string, public readonly status?: number, public readonly usage?: AiUsage) {
    super(message);
  }
}

async function callOpenAIStyle(p: ResolvedProvider, req: JsonRequest): Promise<CallResult> {
  const client = new OpenAI({
    apiKey: p.apiKey,
    baseURL: p.type === "gemini" ? GEMINI_BASE_URL : p.type === "openai-compatible" ? p.baseUrl : undefined,
    timeout: 120_000,
    maxRetries: 1,
  });
  const messages = [
    { role: "system" as const, content: req.system },
    { role: "user" as const, content: req.user },
  ];
  // Some reasoning models only accept the default temperature.
  const withTemp = /^(o\d|gpt-5)/i.test(p.model) ? {} : { temperature: req.temperature };
  const attempt = (mode: "schema" | "json") =>
    client.chat.completions.create({
      model: p.model,
      messages,
      // Gemini counts its thinking towards this limit, so leave room for it on top of the JSON answer.
      max_completion_tokens: p.type === "gemini" ? Math.max(16000, req.maxTokens) : req.maxTokens,
      ...withTemp,
      response_format:
        mode === "schema"
          ? { type: "json_schema", json_schema: { name: req.schemaName, schema: req.jsonSchema, strict: true } }
          : { type: "json_object" },
    });
  let completion: OpenAI.Chat.Completions.ChatCompletion;
  try {
    try {
      completion = await attempt("schema");
    } catch (e) {
      if ((e as { status?: number }).status !== 400) throw e;
      // Provider without json_schema support: JSON mode with the schema in the prompt.
      messages[1] = { role: "user", content: `${req.user}\n\nReturn ONLY a JSON object matching this JSON Schema:\n${JSON.stringify(req.jsonSchema)}` };
      completion = await attempt("json");
    }
  } catch (e) {
    throw new ProviderError((e as Error).message, (e as { status?: number }).status);
  }
  const choice = completion.choices[0];
  const model = completion.model || p.model;
  const used = completion.usage;
  const prompt = used?.prompt_tokens ?? 0;
  return {
    content: choice?.message?.content ?? "",
    usage: pricedUsage(p.type, model, {
      prompt,
      // Gemini counts thinking tokens, which are charged as output, only in the total.
      completion: Math.max(used?.completion_tokens ?? 0, (used?.total_tokens ?? 0) - prompt),
      cached: used?.prompt_tokens_details?.cached_tokens ?? 0,
      cacheWrite: used?.prompt_tokens_details?.cache_write_tokens ?? 0,
    }),
    model,
    truncated: choice?.finish_reason === "length",
    refusal: choice?.message?.refusal ?? undefined,
  };
}

async function callAnthropic(p: ResolvedProvider, req: JsonRequest): Promise<CallResult> {
  const client = new Anthropic({ apiKey: p.apiKey, timeout: 120_000, maxRetries: 1 });
  let message: Anthropic.Message;
  try {
    message = await client.messages.create({
      model: p.model,
      // Leaves room for the model's thinking on top of the JSON answer.
      max_tokens: Math.max(16000, req.maxTokens),
      system: req.system,
      messages: [{ role: "user", content: req.user }],
      output_config: { format: { type: "json_schema", schema: req.jsonSchema } },
    });
  } catch (e) {
    if (e instanceof Anthropic.APIError) throw new ProviderError(e.message, e.status);
    throw new ProviderError((e as Error).message);
  }
  const content = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return {
    content,
    usage: claudeUsage(message.model, message.usage),
    model: message.model,
    truncated: message.stop_reason === "max_tokens",
    refusal: message.stop_reason === "refusal" ? "the model declined this request" : undefined,
  };
}

/** Claude reports cached tokens and searches next to the plain input tokens. */
export function claudeUsage(model: string, u: Anthropic.Usage): AiUsage {
  const cached = u.cache_read_input_tokens ?? 0;
  const cacheWrite = u.cache_creation_input_tokens ?? 0;
  return pricedUsage("anthropic", model, {
    prompt: u.input_tokens + cached + cacheWrite,
    completion: u.output_tokens,
    cached,
    cacheWrite,
    searches: u.server_tool_use?.web_search_requests ?? 0,
  });
}

function callProvider(p: ResolvedProvider, req: JsonRequest) {
  return p.type === "anthropic" ? callAnthropic(p, req) : callOpenAIStyle(p, req);
}

// ---------------------------------------------------------------- fallback chain

/**
 * Requests a JSON object that matches `jsonSchema`, trying each provider in
 * priority order until one returns valid JSON.
 */
export async function generateJson<T>(opts: {
  ctx: AIContext;
  operation: string;
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  maxTokens?: number;
  /** Use only this provider (connection tests). */
  only?: ResolvedProvider;
}): Promise<{ data: T; usage: AiUsage; model: string; provider: string }> {
  const { settings } = opts.ctx;
  const req: JsonRequest = {
    system: opts.system,
    user: opts.user,
    schemaName: opts.schemaName,
    jsonSchema: opts.jsonSchema,
    maxTokens: opts.maxTokens ?? settings.maxOutputTokens,
    temperature: settings.temperature,
  };
  const all = opts.only ? [opts.only] : opts.ctx.providers;
  const now = Date.now();
  const ready = all.filter((p) => (coolDown.get(coolKey(p)) ?? 0) <= now);
  // If every provider is cooling down, try them all anyway rather than fail outright.
  const chain = ready.length ? ready : all;

  const failures: string[] = [];
  let retryable = false;
  for (const p of chain) {
    const name = providerName(p);
    const started = Date.now();
    let answeredBy = p.model;
    try {
      const res = await callProvider(p, req);
      answeredBy = res.model;
      const meta = { provider: p.type, providerId: p.id, model: res.model, ...res.usage };
      if (res.refusal) throw new ProviderError(`refused: ${res.refusal}`, 200, res.usage);
      if (res.truncated) throw new ProviderError("output was cut off (raise 'Maximum output tokens' in AI Settings)", 200, res.usage);
      let data: T;
      try {
        data = JSON.parse(res.content) as T;
      } catch {
        throw new ProviderError("returned invalid JSON", 200, res.usage);
      }
      await logAiRequest({ operation: opts.operation, success: true, durationMs: Date.now() - started, statusCode: 200, meta });
      coolDown.delete(coolKey(p));
      return { data, usage: res.usage, model: res.model, provider: name };
    } catch (e) {
      const status = e instanceof ProviderError ? e.status : undefined;
      const msg = (e as Error).message;
      failures.push(`${name}: ${msg}`);
      if (status === undefined || status === 429 || status >= 500 || status === 200) retryable = true;
      const wait = coolDownMs(status);
      if (wait) coolDown.set(coolKey(p), Date.now() + wait);
      await logAiRequest({
        operation: opts.operation,
        success: false,
        durationMs: Date.now() - started,
        statusCode: status,
        error: msg,
        meta: { provider: p.type, providerId: p.id, model: answeredBy, ...(e instanceof ProviderError ? e.usage : undefined) },
      });
      if (chain.length > 1) console.warn(`[ai] ${name} failed (${msg}); trying the next provider`);
    }
  }
  throw new AIError(
    chain.length > 1 ? `All AI providers failed. ${failures.join(" | ")}` : `AI request failed: ${failures[0] ?? "no provider"}`,
    retryable,
  );
}

/** Tests every enabled provider on its own; reports each result. */
export async function testAIConnection() {
  let ctx: AIContext;
  try {
    ctx = await getAIContext();
  } catch (e) {
    return { ok: false as const, message: (e as Error).message };
  }
  const lines: string[] = [];
  let okCount = 0;
  for (const [i, p] of ctx.providers.entries()) {
    try {
      const res = await generateJson<{ ok: boolean }>({
        ctx,
        only: p,
        operation: "test",
        system: "You reply with JSON.",
        user: 'Reply with {"ok": true}.',
        schemaName: "ping",
        jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
        maxTokens: 300,
      });
      okCount++;
      lines.push(`${i + 1}. ${providerName(p)}: connected (${res.model})`);
    } catch (e) {
      lines.push(`${i + 1}. ${providerName(p)}: ${(e as Error).message.replace(/^AI request failed: [^:]+: /, "")}`);
    }
  }
  return { ok: okCount > 0, message: `${okCount} of ${ctx.providers.length} working. ${lines.join(" · ")}` };
}
