/**
 * Seeds starter content and the first admin account.
 *   npm run db:seed
 * Admin credentials come from ADMIN_EMAIL / ADMIN_PASSWORD (only used when no
 * admin exists yet). Safe to run repeatedly: existing records are kept.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import { PrismaClient, type HomepageSectionType, type MenuLocation, type PageType } from "../src/generated/prisma/client";
import { CATEGORY_TREE, HOMEPAGE_SECTIONS, LEGAL_PAGES, MENU_ITEMS } from "./seed-content";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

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
