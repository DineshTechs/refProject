import { beforeEach, describe, expect, it, vi } from "vitest";

// Each fake provider's behaviour for the current test, keyed by API key.
const behaviour = new Map<string, (req?: { max_completion_tokens?: number }) => unknown>();

vi.mock("@/lib/db", () => ({ db: { aPIRequestLog: { create: () => Promise.resolve() } } }));

vi.mock("openai", () => {
  class OpenAI {
    apiKey: string;
    chat = {
      completions: {
        create: async (req: { max_completion_tokens?: number }) => {
          const fn = behaviour.get(this.apiKey);
          if (!fn) throw new Error("no behaviour");
          return fn(req);
        },
      },
    };
    constructor(opts: { apiKey: string }) {
      this.apiKey = opts.apiKey;
    }
  }
  return { default: OpenAI };
});

vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  }
  class Anthropic {
    static APIError = APIError;
    apiKey: string;
    messages = {
      create: async () => {
        const fn = behaviour.get(this.apiKey);
        if (!fn) throw new Error("no behaviour");
        return fn();
      },
    };
    constructor(opts: { apiKey: string }) {
      this.apiKey = opts.apiKey;
    }
  }
  return { default: Anthropic };
});

const { generateJson, AIError } = await import("@/lib/ai/client");
const AnthropicMock = (await import("@anthropic-ai/sdk")).default as unknown as { APIError: new (s: number, m: string) => Error };

const settings = { temperature: 0.5, maxOutputTokens: 2000 } as never;
const provider = (id: string, type: "openai" | "anthropic" | "gemini" = "openai") => ({
  id,
  type,
  label: "",
  model: `${id}-model`,
  baseUrl: "",
  enabled: true,
  apiKey: `key-${id}`,
});
const okOpenAI = (json: object) => () => ({
  model: "served",
  choices: [{ finish_reason: "stop", message: { content: JSON.stringify(json) } }],
  usage: { prompt_tokens: 1, completion_tokens: 2 },
});
const call = (providers: ReturnType<typeof provider>[]) =>
  generateJson<{ ok: boolean }>({
    ctx: { settings, providers },
    operation: "test",
    system: "s",
    user: "u",
    schemaName: "x",
    jsonSchema: { type: "object" },
  });

describe("AI provider fallback", () => {
  beforeEach(() => behaviour.clear());

  it("uses the first provider when it works", async () => {
    behaviour.set("key-a", okOpenAI({ ok: true }));
    behaviour.set("key-b", () => {
      throw new Error("should not be called");
    });
    const res = await call([provider("a"), provider("b")]);
    expect(res.data).toEqual({ ok: true });
    expect(res.provider).toContain("a-model");
  });

  it("falls back to the next provider on an error", async () => {
    behaviour.set("key-c", () => {
      throw Object.assign(new Error("rate limited"), { status: 429 });
    });
    behaviour.set("key-d", () => ({
      model: "claude",
      content: [{ type: "text", text: '{"ok":true}' }],
      stop_reason: "end_turn",
      usage: { input_tokens: 1, output_tokens: 1 },
    }));
    const res = await call([provider("c"), provider("d", "anthropic")]);
    expect(res.data).toEqual({ ok: true });
    expect(res.provider).toContain("Anthropic");
  });

  it("falls back when a provider returns invalid JSON or refuses", async () => {
    behaviour.set("key-e", () => ({ model: "m", choices: [{ finish_reason: "stop", message: { content: "not json" } }] }));
    behaviour.set("key-f", () => ({ model: "c", content: [], stop_reason: "refusal", usage: { input_tokens: 0, output_tokens: 0 } }));
    behaviour.set("key-g", okOpenAI({ ok: true }));
    const res = await call([provider("e"), provider("f", "anthropic"), provider("g", "gemini")]);
    expect(res.provider).toContain("Gemini");
  });

  it("leaves Gemini room to think on top of the answer", async () => {
    const limits: (number | undefined)[] = [];
    for (const id of ["gem", "oai"])
      behaviour.set(`key-${id}`, (req) => {
        limits.push(req?.max_completion_tokens);
        return okOpenAI({ ok: true })();
      });
    await call([provider("gem", "gemini")]);
    await call([provider("oai")]);
    expect(limits).toEqual([16000, 2000]);
  });

  it("reports every failure when all providers fail", async () => {
    behaviour.set("key-h", () => {
      throw new AnthropicMock.APIError(401, "invalid x-api-key");
    });
    behaviour.set("key-i", () => {
      throw Object.assign(new Error("server error"), { status: 500 });
    });
    const err = await call([provider("h", "anthropic"), provider("i")]).catch((e) => e);
    expect(err).toBeInstanceOf(AIError);
    expect(err.message).toMatch(/All AI providers failed/);
    expect(err.message).toMatch(/invalid x-api-key/);
    expect(err.message).toMatch(/server error/);
  });

  it("skips a provider that just failed, but still tries it when it is the only one left", async () => {
    behaviour.set("key-j", () => {
      throw Object.assign(new Error("down"), { status: 503 });
    });
    behaviour.set("key-k", okOpenAI({ ok: true }));
    await call([provider("j"), provider("k")]);
    let jCalled = false;
    behaviour.set("key-j", () => {
      jCalled = true;
      return okOpenAI({ ok: true })();
    });
    await call([provider("j"), provider("k")]);
    expect(jCalled).toBe(false);
    const res = await call([provider("j")]);
    expect(jCalled).toBe(true);
    expect(res.data).toEqual({ ok: true });
  });
});
