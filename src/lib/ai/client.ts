import "server-only";
import OpenAI from "openai";
import { db } from "@/lib/db";
import { getSecret, getSettings, type Settings } from "@/lib/settings";

export class AIError extends Error {
  constructor(message: string, public readonly retryable = false) {
    super(message);
    this.name = "AIError";
  }
}

export type AIContext = { client: OpenAI; settings: Settings<"ai"> };

export async function getAIContext(): Promise<AIContext> {
  const settings = await getSettings("ai");
  const apiKey = await getSecret("ai", "apiKey");
  if (!apiKey) throw new AIError("AI is not configured: add an API key in AI Settings.");
  const client = new OpenAI({
    apiKey,
    baseURL: settings.provider === "openai-compatible" && settings.baseUrl ? settings.baseUrl : undefined,
    timeout: 120_000,
    maxRetries: 2,
  });
  return { client, settings };
}

export async function aiConfigured() {
  return !!(await getSecret("ai", "apiKey"));
}

async function log(entry: { operation: string; success: boolean; durationMs: number; statusCode?: number; error?: string; meta?: object }) {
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

/**
 * Requests a JSON object that matches `jsonSchema`. Uses structured outputs
 * when the provider supports them, falling back to JSON mode.
 */
export async function generateJson<T>(opts: {
  ctx: AIContext;
  operation: string;
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  maxTokens?: number;
}): Promise<{ data: T; usage: { prompt: number; completion: number }; model: string }> {
  const { client, settings } = opts.ctx;
  const started = Date.now();
  const base = {
    model: settings.model,
    messages: [
      { role: "system" as const, content: opts.system },
      { role: "user" as const, content: opts.user },
    ],
    max_completion_tokens: opts.maxTokens ?? settings.maxOutputTokens,
  };
  // Some reasoning models only accept the default temperature.
  const withTemp = /^(o\d|gpt-5)/i.test(settings.model) ? {} : { temperature: settings.temperature };

  const attempt = async (mode: "schema" | "json") => {
    return client.chat.completions.create({
      ...base,
      ...withTemp,
      response_format:
        mode === "schema"
          ? { type: "json_schema", json_schema: { name: opts.schemaName, schema: opts.jsonSchema, strict: true } }
          : { type: "json_object" },
    });
  };

  let completion: OpenAI.Chat.Completions.ChatCompletion;
  try {
    try {
      completion = await attempt("schema");
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 400) {
        // Provider without json_schema support: retry in JSON mode with the schema in the prompt.
        base.messages[1].content += `\n\nReturn ONLY a JSON object matching this JSON Schema:\n${JSON.stringify(opts.jsonSchema)}`;
        completion = await attempt("json");
      } else throw e;
    }
  } catch (e) {
    const status = (e as { status?: number }).status;
    await log({ operation: opts.operation, success: false, durationMs: Date.now() - started, statusCode: status, error: (e as Error).message });
    const retryable = status === 429 || (status !== undefined && status >= 500) || status === undefined;
    throw new AIError(`AI request failed: ${(e as Error).message}`, retryable);
  }

  const choice = completion.choices[0];
  const content = choice?.message?.content ?? "";
  const usage = { prompt: completion.usage?.prompt_tokens ?? 0, completion: completion.usage?.completion_tokens ?? 0 };
  await log({
    operation: opts.operation,
    success: !!content,
    durationMs: Date.now() - started,
    statusCode: 200,
    meta: { model: completion.model, ...usage, finish: choice?.finish_reason },
  });
  if (choice?.finish_reason === "length") {
    throw new AIError("AI output was cut off. Increase 'Maximum output tokens' in AI Settings.", false);
  }
  if (choice?.message?.refusal) throw new AIError(`AI refused: ${choice.message.refusal}`);
  try {
    return { data: JSON.parse(content) as T, usage, model: completion.model };
  } catch {
    throw new AIError("AI returned invalid JSON.", true);
  }
}

export async function testAIConnection() {
  try {
    const ctx = await getAIContext();
    const res = await generateJson<{ ok: boolean }>({
      ctx,
      operation: "test",
      system: "You reply with JSON.",
      user: 'Reply with {"ok": true}.',
      schemaName: "ping",
      jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
      maxTokens: 200,
    });
    return { ok: true as const, message: `Connected to ${res.model}.` };
  } catch (e) {
    return { ok: false as const, message: (e as Error).message };
  }
}
