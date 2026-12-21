import { after } from "next/server";
import { z } from "zod";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { AmazonUrlError } from "@/lib/amazon/url";
import { enqueueImport, processImportJobById } from "@/lib/jobs/queue";
import { getSettings } from "@/lib/settings";
import { rateLimit } from "@/lib/rate-limit";

const schema = z.object({
  input: z.string().trim().min(1).max(2048),
  mode: z.enum(["DEFAULT", "DRAFT", "PUBLISH"]).default("DEFAULT"),
  manual: z
    .object({
      title: z.string().trim().max(250).optional(),
      brand: z.string().trim().max(120).optional(),
      description: z.string().trim().max(2000).optional(),
      features: z.array(z.string().trim().max(500)).max(20).optional(),
      categoryId: z.string().optional(),
      imageUrl: z.union([z.literal(""), z.string().url().startsWith("https://")]).optional(),
      imageAlt: z.string().trim().max(200).optional(),
      images: z.array(z.string().url().startsWith("https://")).max(10).optional(),
      specs: z.array(z.object({ name: z.string().trim().max(80), value: z.string().trim().max(400) })).max(40).optional(),
    })
    .optional(),
});

/** POST /api/admin/import — validate input, queue an import job and start it. */
export const POST = adminRoute(async (req, _ctx, admin) => {
  const limit = await rateLimit(`import:${admin.id}`, 60, 60);
  if (!limit.ok) return apiError("Too many imports. Wait a minute and try again.", 429);
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const { input, mode, manual } = parsed.data;
  const publishing = await getSettings("publishing");
  const publishMode = mode === "DEFAULT" ? publishing.defaultImportMode : mode;
  try {
    const { job, duplicateOf, existingProductId } = await enqueueImport({
      input,
      publishMode,
      adminId: admin.id,
      manual: manual ? { ...manual, features: manual.features?.filter(Boolean) } : undefined,
    });
    if (!duplicateOf) after(() => processImportJobById(job.id));
    return json({ jobId: job.id, asin: job.asin, duplicateOf: duplicateOf ?? null, existingProductId: existingProductId ?? null }, 202);
  } catch (e) {
    if (e instanceof AmazonUrlError) return apiError(e.message, 422);
    throw e;
  }
}, "products");
