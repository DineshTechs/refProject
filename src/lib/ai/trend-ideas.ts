import "server-only";
import { generateJson, getAIContext } from "@/lib/ai/client";
import { STORE_KEYS, STORES, type Store } from "@/lib/scraper/stores";

/**
 * Search phrases likely to be in demand in India at this time of year. These are
 * the model's suggestions, not live data; the products still come from the store.
 */
export async function suggestTrendIdeas(categories: string[], stores: readonly Store[] = STORE_KEYS): Promise<string[]> {
  const ctx = await getAIContext();
  const today = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });
  const { data } = await generateJson<{ ideas: string[] }>({
    ctx,
    operation: "trend_ideas",
    system: "You plan the product range of a shopping research site for buyers in India. You reply with JSON.",
    user: [
      `Today is ${today}.`,
      "Suggest 12 product searches that shoppers in India are likely to make in the next few weeks, given the season, upcoming festivals and events, and lasting demand.",
      stores.every((s) => s === "myntra")
        ? "Only things Myntra sells: clothing, shoes, bags, watches, jewellery, beauty and home textiles."
        : stores.includes("myntra")
          ? "Make about a third of them fashion, shoes, bags or beauty."
          : "",
      `Each is 2 to 4 words, as typed into ${stores.map((s) => STORES[s].label).join(" or ")} in India, naming a type of product (for example 'room heater'), with no brand names, prices or years.`,
      `Prefer ones that fit these site categories: ${categories.join(", ")}`,
    ].filter(Boolean).join("\n"),
    schemaName: "trend_ideas",
    jsonSchema: { type: "object", properties: { ideas: { type: "array", items: { type: "string" } } }, required: ["ideas"], additionalProperties: false },
  });
  const list = Array.isArray(data.ideas) ? data.ideas : [];
  return [...new Set(list.map((i) => String(i).trim()).filter((i) => i.length >= 2 && i.length <= 60))].slice(0, 12);
}
