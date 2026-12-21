import { z } from "zod";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { AIError } from "@/lib/ai/client";
import { generateProductContent, PRODUCT_SECTIONS, toEditorValues } from "@/lib/ai/product-content";
import { getSettings } from "@/lib/settings";

type Ctx = { params: Promise<{ id: string }> };

const schema = z.object({
  sections: z.union([z.literal("all"), z.array(z.enum(PRODUCT_SECTIONS)).min(1)]),
  current: z
    .object({
      images: z.array(z.object({ id: z.string().optional(), url: z.string(), alt: z.string(), isPrimary: z.boolean(), source: z.string() })).optional(),
    })
    .passthrough()
    .optional(),
});

/**
 * POST /api/admin/products/:id/regenerate — generates content for the given
 * sections and returns it to the editor. Nothing is saved until the admin
 * reviews and clicks Save.
 */
export const POST = adminRoute<Ctx>(async (req, { params }, admin) => {
  const { id } = await params;
  const limit = await rateLimit(`ai:${admin.id}`, 30, 300);
  if (!limit.ok) return apiError("AI generation limit reached. Try again in a few minutes.", 429);
  const parsed = schema.safeParse(await readJson(req, 2_000_000));
  if (!parsed.success) return apiError("Invalid request");
  const product = await db.product.findUnique({ where: { id }, select: { id: true } });
  if (!product) return apiError("Product not found", 404);

  const ai = await getSettings("ai");
  const job = await db.aIContentJob.create({
    data: {
      kind: parsed.data.sections === "all" ? "product_full" : "product_sections",
      sections: parsed.data.sections === "all" ? [] : parsed.data.sections,
      status: "RUNNING",
      productId: id,
      provider: ai.provider,
      model: ai.model,
      language: ai.language,
    },
  });
  try {
    const gen = await generateProductContent(id, parsed.data.sections);
    await db.aIContentJob.update({
      where: { id: job.id },
      data: {
        status: "COMPLETED",
        model: gen.model,
        promptTokens: gen.usage.prompt,
        completionTokens: gen.usage.completion,
        output: gen.values as object,
        validation: { warnings: gen.warnings },
        finishedAt: new Date(),
      },
    });
    const values = toEditorValues(gen.values, (parsed.data.current?.images ?? []) as never);
    if (gen.values.suggestedCategory) {
      const cat = await db.category.findFirst({ where: { name: { equals: gen.values.suggestedCategory, mode: "insensitive" } } });
      if (cat) values.primaryCategoryId = cat.id;
    }
    return json({ ok: true, values, warnings: gen.warnings });
  } catch (e) {
    await db.aIContentJob.update({ where: { id: job.id }, data: { status: "FAILED", error: (e as Error).message, finishedAt: new Date() } });
    if (e instanceof AIError) return apiError(e.message, 422);
    throw e;
  }
}, "products");
