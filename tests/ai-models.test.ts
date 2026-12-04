import { describe, expect, it, vi } from "vitest";

const ids = ["gpt-5-mini", "text-embedding-3-small", "dall-e-3", "gpt-4o-realtime-preview", "o4-mini", "whisper-1", "models/gemini-3.8-flash", "models/text-embedding-004", "models/imagen-4"];

vi.mock("openai", () => ({
  default: class {
    models = {
      list: async function* () {
        for (const id of ids) yield { id };
      },
    };
  },
}));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    models = {
      list: async function* () {
        yield { id: "claude-opus-5-5", display_name: "Claude Opus 5.5" };
      },
    };
  },
}));

const { listProviderModels } = await import("@/lib/ai/models");

describe("provider model lists", () => {
  it("keeps only OpenAI chat models", async () => {
    const out = (await listProviderModels({ type: "openai", apiKey: "k" })).map((m) => m.id);
    expect(out).toEqual(["o4-mini", "gpt-5-mini"]);
  });
  it("keeps only Gemini text models and strips the models/ prefix", async () => {
    const out = (await listProviderModels({ type: "gemini", apiKey: "k" })).map((m) => m.id);
    expect(out).toEqual(["gemini-3.8-flash"]);
  });
  it("returns Claude models with their display names", async () => {
    expect(await listProviderModels({ type: "anthropic", apiKey: "k" })).toEqual([{ id: "claude-opus-5-5", label: "Claude Opus 5.5" }]);
  });
  it("does not filter an OpenAI-compatible service", async () => {
    expect((await listProviderModels({ type: "openai-compatible", baseUrl: "https://x.test/v1", apiKey: "k" })).length).toBe(ids.length);
  });
});
