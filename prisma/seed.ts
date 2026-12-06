/**
 * Seeds starter content and the first admin account.
 *   npm run db:seed
 * Admin credentials come from ADMIN_EMAIL / ADMIN_PASSWORD (only used when no
 * admin exists yet). Safe to run repeatedly: existing records are kept.
 */
import "dotenv/config";
import { hash } from "@node-rs/argon2";
import type { HomepageSectionType, MenuLocation, PageType } from "@prisma/client";
import { createClient } from "../src/lib/prisma-client";
import { CATEGORY_TREE, GIFT_PAGES, HOMEPAGE_SECTIONS, LEGAL_PAGES, MENU_ITEMS } from "./seed-content";

const db = createClient();

async function main() {
  // Admin
  const adminCount = await db.admin.count();
  if (adminCount === 0) {
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    if (!email || !password || password.length < 12) {
      console.warn("No admin created: set ADMIN_EMAIL and ADMIN_PASSWORD (12+ chars) and re-run, or use `npm run admin:create`.");
    } else {
      await db.admin.create({
        data: {
          email,
          name: process.env.ADMIN_NAME || "Site Owner",
          role: "OWNER",
          passwordHash: await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 }),
        },
      });
      console.log(`Created owner admin ${email}`);
    }
  }

  // Categories
  let pos = 0;
  for (const cat of CATEGORY_TREE) {
    const parent = await db.category.upsert({
      where: { slug: cat.slug },
      update: {},
      create: {
        name: cat.name,
        slug: cat.slug,
        description: cat.description,
        keywords: cat.keywords,
        isFeatured: cat.featured ?? false,
        position: pos++,
      },
    });
    let childPos = 0;
    for (const child of cat.children ?? []) {
      await db.category.upsert({
        where: { slug: child.slug },
        update: {},
        create: { ...child, parentId: parent.id, position: childPos++ },
      });
    }
  }

  // Homepage sections
  if ((await db.homepageSection.count()) === 0) {
    for (const s of HOMEPAGE_SECTIONS) {
      await db.homepageSection.create({
        data: { type: s.type as HomepageSectionType, title: s.title, subtitle: s.subtitle, position: s.position, limit: s.limit },
      });
    }
  }

  // Menus
  if ((await db.menuItem.count()) === 0) {
    for (const m of MENU_ITEMS) {
      await db.menuItem.create({ data: { ...m, location: m.location as MenuLocation } });
    }
  }

  // Footer link to the editorial policy page (added after the first release)
  if (!(await db.menuItem.findFirst({ where: { href: "/how-we-research" } }))) {
    const last = await db.menuItem.findFirst({ where: { location: "FOOTER" }, orderBy: { position: "desc" }, select: { position: true } });
    await db.menuItem.create({ data: { location: "FOOTER", label: "How We Research", href: "/how-we-research", position: (last?.position ?? -1) + 1 } });
  }

  // Guides created before gift pages existed have no "kind": mark them as buying guides.
  await db.$runCommandRaw({
    update: "BuyingGuide",
    updates: [{ q: { kind: { $exists: false } }, u: { $set: { kind: "BUYING", giftType: null } }, multi: true }],
  });

  // Gift ideas: header link and starter drafts (existing pages are kept as they are)
  if (!(await db.menuItem.findFirst({ where: { href: "/gifts" } }))) {
    const last = await db.menuItem.findFirst({ where: { location: "HEADER" }, orderBy: { position: "desc" }, select: { position: true } });
    await db.menuItem.create({ data: { location: "HEADER", label: "Gift Ideas", href: "/gifts", position: (last?.position ?? -1) + 1 } });
  }
  for (const g of GIFT_PAGES) {
    await db.buyingGuide.upsert({
      where: { slug: g.slug },
      update: {},
      create: { title: g.title, slug: g.slug, kind: "GIFT", giftType: g.giftType, status: "DRAFT" },
    });
  }

  // Legal pages
  for (const p of LEGAL_PAGES) {
    await db.page.upsert({
      where: { slug: p.slug },
      update: {},
      create: {
        slug: p.slug,
        title: p.title,
        type: p.type as PageType,
        content: p.content,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
  }

  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
