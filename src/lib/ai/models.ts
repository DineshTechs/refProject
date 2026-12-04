import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { AIProviderType } from "@/lib/settings";

/**
 * Lists the models a provider offers for this API key, straight from the
 * provider's own models endpoint, so the list never goes stale.
 */

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";

// Models that cannot write text (embeddings, images, speech, moderation…).
const NOT_CHAT = /(embed|tts|whisper|dall-e|image|imagen|audio|realtime|moderation|transcribe|search|aqa|veo|computer-use|davinci|babbage)/i;

export type ModelOption = { id: string; label?: string };

export async function listProviderModels(p: { type: AIProviderType; baseUrl?: string; apiKey: string }): Promise<ModelOption[]> {
  if (p.type === "anthropic") {
    const client = new Anthropic({ apiKey: p.apiKey, timeout: 20_000, maxRetries: 1 });
    const out: ModelOption[] = [];
    for await (const m of client.models.list()) {
      out.push({ id: m.id, label: m.display_name });
      if (out.length >= 200) break;
    }
    return out;
  }

  const client = new OpenAI({
    apiKey: p.apiKey,
    baseURL: p.type === "gemini" ? GEMINI_BASE_URL : p.type === "openai-compatible" ? p.baseUrl : undefined,
    timeout: 20_000,
    maxRetries: 1,
  });
  const ids: string[] = [];
  for await (const m of client.models.list()) {
    ids.push(m.id.replace(/^models\//, ""));
    if (ids.length >= 500) break;
  }
  let filtered = ids;
  if (p.type === "openai") filtered = ids.filter((id) => /^(gpt|o\d|chatgpt)/i.test(id) && !NOT_CHAT.test(id));
  if (p.type === "gemini") filtered = ids.filter((id) => /^gemini/i.test(id) && !NOT_CHAT.test(id));
  return [...new Set(filtered)].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map((id) => ({ id }));
}
