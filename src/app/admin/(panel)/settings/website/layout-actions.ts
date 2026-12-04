"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { audit } from "@/lib/audit";

const sectionSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string().trim().max(120),
    subtitle: z.string().trim().max(300),
    enabled: z.boolean(),
    position: z.number().int().min(0).max(100),
    limit: z.number().int().min(0).max(48),
  }),
);

export async function saveHomepageSections(input: z.infer<typeof sectionSchema>) {
  const admin = await requireAdmin(["OWNER", "ADMIN"]);
  const data = sectionSchema.parse(input);
  await db.$transaction(
    data.map((s) =>
      db.homepageSection.update({
        where: { id: s.id },
        data: { title: s.title || null, subtitle: s.subtitle || null, enabled: s.enabled, position: s.position, limit: s.limit },
      }),
    ),
  );
  await audit({ adminId: admin.id, action: "homepage.update", entityType: "HomepageSection" });
  revalidatePath("/");
  return { ok: true as const };
}

const menuSchema = z.array(
  z.object({
    location: z.enum(["HEADER", "FOOTER"]),
    label: z.string().trim().min(1).max(60),
    href: z
      .string()
      .trim()
      .max(300)
      .refine((h) => h.startsWith("/") || h.startsWith("https://"), "Links must start with / or https://"),
    position: z.number().int().min(0).max(100),
  }),
);

export async function saveMenu(input: z.infer<typeof menuSchema>) {
  const admin = await requireAdmin(["OWNER", "ADMIN"]);
  const parsed = menuSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0].message };
  await db.$transaction([db.menuItem.deleteMany({}), db.menuItem.createMany({ data: parsed.data })]);
  await audit({ adminId: admin.id, action: "menu.update", entityType: "MenuItem" });
  revalidatePath("/", "layout");
  return { ok: true as const };
}
