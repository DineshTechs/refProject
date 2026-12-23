import { describe, expect, it, vi } from "vitest";

const logged: { success: boolean; meta: Record<string, unknown> }[] = [];
vi.mock("@/lib/db", () => ({
  db: {
    aPIRequestLog: { create: ({ data }: { data: (typeof logged)[number] }) => Promise.resolve(logged.push(data)) },
    websiteSettings: { findUnique: () => Promise.resolve(null) },
  },
}));

const answers: (() => unknown)[] = [];
const next = async () => answers.shift()!();
vi.mock("openai", () => ({ default: class { chat = { completions: { create: next } }; responses = { create: next }; } }));
vi.mock("@anthropic-ai/sdk", () => {
  class Anthropic {
    static APIError = class extends Error {};
    messages = { create: next };
  }
  return { default: Anthropic };
});

const { listPrice, pricedUsage, requestCost } = await import("@/lib/ai/pricing");
const { generateJson } = await import("@/lib/ai/client");
const { dailySeries, groupCost, istStarts, remainingOf, sumBy, sumGroups } = await import("@/lib/ai/usage-report");
type Group = Parameters<typeof groupCost>[0];

const usage = (u: object) => ({ prompt: 0, completion: 0, cached: 0, cacheWrite: 0, searches: 0, ...u });
const group = (g: Partial<Group>): Group => ({ day: "2026-12-20", operation: "product_content", provider: "openai", providerId: "primary", model: "gpt-5-mini", requests: 1, failed: 0, costUsd: null, ...usage({}), ...g });

describe("AI prices", () => {
  it("prices tokens, cached tokens and searches", () => {
    expect(requestCost("anthropic", "claude-opus-5-5", usage({ prompt: 1_000_000, completion: 100_000 }))).toBeCloseTo(6);
    expect(requestCost("anthropic", "claude-opus-5-5", usage({ prompt: 1_000_000, cached: 500_000 }))).toBeCloseTo(2.1);
    expect(requestCost("anthropic", "claude-opus-5-5", usage({ searches: 5 }))).toBeCloseTo(0.05);
  });
  it("reads dated and prefixed model names, and never guesses an unknown one", () => {
    expect(listPrice("openai", "gpt-5-mini-2025-08-07")?.input).toBe(0.25);
    expect(listPrice("anthropic", "claude-haiku-4-5-20251001")?.output).toBe(5);
    expect(listPrice("gemini", "models/gemini-2.5-flash")?.output).toBe(2.5);
    expect(listPrice("openai", "gpt-9")).toBeNull();
    expect(listPrice("openai-compatible", "gpt-5-mini")).toBeNull();
    expect(listPrice("openai", "constructor")).toBeNull();
  });
  it("uses long-prompt and announced prices", () => {
    expect(requestCost("anthropic", "claude-haiku-5-5", usage({ prompt: 100_000 }))).toBeCloseTo(0.01);
    expect(requestCost("anthropic", "claude-haiku-5-5", usage({ prompt: 200_000 }))).toBeCloseTo(0.1);
    expect(listPrice("gemini", "gemini-3.8-flash", new Date("2026-12-31T12:00:00Z"))?.input).toBe(0.75);
    expect(listPrice("gemini", "gemini-3.8-flash", new Date("2027-01-02T12:00:00Z"))?.input).toBe(1.5);
  });
});

describe("AI usage report", () => {
  it("prefers a typed-in price, then the stored cost, then the list price", () => {
    const g = group({ prompt: 1_000_000, costUsd: 9 });
    expect(groupCost(g, [{ model: "gpt-5-mini", input: 3, output: 1 }])).toBeCloseTo(3);
    expect(groupCost(g, [])).toBe(9);
    expect(groupCost({ ...g, costUsd: null }, [])).toBeCloseTo(0.25);
    expect(groupCost(group({ model: "mystery", prompt: 5 }), [])).toBeNull();
    expect(groupCost(group({ model: "mystery", failed: 1 }), [])).toBe(0);
  });
  it("does not apply the long-prompt price to many short calls added up", () => {
    const g = group({ provider: "anthropic", model: "claude-haiku-5-5", prompt: 1_000_000, requests: 100 });
    expect(groupCost(g, [])).toBeCloseTo(0.1);
  });
  it("reports tokens without a price apart from the cost", () => {
    const s = sumGroups([group({ prompt: 100, completion: 50, costUsd: 1 }), group({ model: "mystery", prompt: 10 })], []);
    expect(s).toMatchObject({ tokens: 160, cost: 1, unpriced: 10, requests: 2 });
    expect(sumBy([group({ costUsd: 1 }), group({ operation: "test", costUsd: 2 })], [], (g) => g.operation).map((x) => x.key)).toEqual(["test", "product_content"]);
  });
  it("fills empty IST days", () => {
    const days = dailySeries([group({ prompt: 7 })], [], { from: new Date("2026-12-18T19:00:00Z"), to: new Date("2026-12-20T19:00:00Z") });
    expect(days.map((d) => [d.day, d.sum.tokens])).toEqual([["2026-12-19", 0], ["2026-12-20", 7], ["2026-12-21", 0]]);
    expect(istStarts(new Date("2026-12-31T20:00:00Z")).month.toISOString()).toBe("2026-12-31T18:30:00.000Z");
  });
  it("counts a balance down and never below zero", () => {
    const b = { mode: "credit" as const, amount: 10, since: "2026-12-20T00:00:00.000Z" };
    const r = remainingOf(b, new Date(b.since), sumGroups([group({ prompt: 1000, costUsd: 4 })], []));
    expect(r).toMatchObject({ left: 6, used: 4, tokensLeft: 1500 });
    expect(remainingOf(b, new Date(b.since), sumGroups([group({ costUsd: 40 })], [])).left).toBe(0);
  });
});

describe("AI call logging", () => {
  const provider = (id: string, type: "openai" | "anthropic" | "gemini", model: string) => ({ id, type, model, label: "", baseUrl: "", enabled: true, apiKey: `key-${id}` });
  const call = (...providers: ReturnType<typeof provider>[]) =>
    generateJson({ ctx: { settings: { temperature: 0.5, maxOutputTokens: 2000 } as never, providers }, operation: "test", system: "s", user: "u", schemaName: "x", jsonSchema: {} });

  it("records the tokens of a failed answer, which is charged too", async () => {
    logged.length = 0;
    answers.push(
      () => ({ model: "gpt-5-mini-2025-08-07", choices: [{ finish_reason: "length", message: { content: "{" } }], usage: { prompt_tokens: 1000, completion_tokens: 2000, total_tokens: 3000 } }),
      () => ({ model: "claude-opus-5-5", content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 90 } }),
    );
    await call(provider("a", "openai", "gpt-5-mini"), provider("b", "anthropic", "claude-opus-5-5"));
    expect(logged[0]).toMatchObject({ success: false, meta: { prompt: 1000, completion: 2000, searches: 0 } });
    expect(logged[0].meta.costUsd).toBeCloseTo(0.00425);
    expect(logged[1]).toMatchObject({ success: true, meta: { prompt: 100, cached: 90, completion: 5 } });
  });
  it("counts Gemini thinking tokens as output", async () => {
    logged.length = 0;
    answers.push(() => ({ model: "gemini-2.5-flash", choices: [{ finish_reason: "stop", message: { content: "{}" } }], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 500 } }));
    await call(provider("c", "gemini", "gemini-2.5-flash"));
    expect(logged[0].meta).toMatchObject({ prompt: 100, completion: 400 });
  });
  it("keeps an unknown cost unknown", () => {
    expect(pricedUsage("openai", "gpt-9", { prompt: 5 }).costUsd).toBeNull();
  });
});
