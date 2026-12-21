import Link from "next/link";
import { DownloadCloud, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/admin/page-header";
import { Pager } from "@/components/admin/pager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Prisma } from "@prisma/client";
import { ProductsTable } from "./products-table";
import { requirePermissionPage } from "@/lib/auth/session";
import { describeTag, getTagOwners } from "@/lib/affiliate/tag-owners";
import { inspectAffiliateUrl } from "@/lib/amazon/url";
import { BulkAccentButton } from "@/components/admin/accent";

export const metadata = { title: "All Products" };

const PAGE_SIZE = 25;
const STATUSES = ["DRAFT", "REVIEW", "PUBLISHED", "ARCHIVED"] as const;

export default async function ProductsPage({ searchParams }: PageProps<"/admin/products">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const status = typeof sp.status === "string" && (STATUSES as readonly string[]).includes(sp.status) ? sp.status : undefined;
  const completeness = sp.completeness === "PARTIAL" || sp.completeness === "COMPLETE" ? sp.completeness : undefined;
  const category = typeof sp.category === "string" ? sp.category : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const linkProblem = sp.link === "problem";
  const admin = await requirePermissionPage("products");
  // Whose affiliate tag a product carries is visible to owners and admins only.
  const staff = admin.permissions.includes("products.links");
  const owners = staff ? await getTagOwners() : new Map<string, { tag: string; owner: string }>();
  const knownTags = [...owners.values()].map((o) => o.tag);
  const tagFilter = staff && typeof sp.tag === "string" ? sp.tag.trim().slice(0, 64) : "";
  const addedBy = staff && typeof sp.by === "string" ? sp.by.trim().slice(0, 40) : "";
  const primaryLink = (extra: Prisma.AffiliateLinkWhereInput) => ({ affiliateLinks: { some: { isPrimary: true, ...extra } } });
  const tagWhere: Prisma.ProductWhereInput =
    tagFilter === "none"
      ? { OR: [{ affiliateLinks: { none: {} } }, primaryLink({ trackingTag: null })] }
      : tagFilter === "unknown"
        ? primaryLink({ AND: [{ trackingTag: { not: null } }, { trackingTag: { notIn: knownTags } }] })
        : tagFilter
          ? primaryLink({ trackingTag: tagFilter })
          : {};

  const where: Prisma.ProductWhereInput = {
    ...(status ? { status: status as (typeof STATUSES)[number] } : {}),
    ...(completeness ? { completeness } : {}),
    ...(linkProblem ? { affiliateLinks: { some: { status: { in: ["BROKEN", "MISSING_TAG"] } } } } : {}),
    ...(tagFilter ? { AND: [tagWhere] } : {}),
    ...(addedBy ? { importJobs: { some: { createdById: addedBy } } } : {}),
    ...(category ? { OR: [{ primaryCategoryId: category }, { categories: { some: { categoryId: category } } }] } : {}),
    ...(q
      ? {
          AND: [
            {
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { asin: { equals: q.toUpperCase() } },
                { brand: { contains: q, mode: "insensitive" } },
                { slug: { contains: q.toLowerCase() } },
              ],
            },
          ],
        }
      : {}),
  };

  const [total, products, categories, noAccent] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        title: true,
        slug: true,
        asin: true,
        status: true,
        completeness: true,
        dataSource: true,
        seoScore: true,
        isFeatured: true,
        isTrending: true,
        isRecommended: true,
        updatedAt: true,
        primaryCategory: { select: { name: true } },
        images: { where: { isPrimary: true }, take: 1, select: { url: true } },
        _count: { select: { clicks: true } },
        ...(staff
          ? {
              affiliateLinks: { where: { isPrimary: true }, take: 1, select: { url: true, trackingTag: true } },
              importJobs: { orderBy: { createdAt: "asc" as const }, take: 1, select: { createdBy: { select: { name: true } } } },
            }
          : {}),
      },
    }),
    db.category.findMany({ orderBy: [{ parentId: "asc" }, { position: "asc" }], select: { id: true, name: true } }),
    // Products whose page still uses the default accent color.
    db.product.findMany({
      where: { status: { not: "ARCHIVED" }, OR: [{ accentColor: null }, { accentColor: { isSet: false } }], images: { some: {} } },
      select: { id: true },
      take: 500,
    }),
  ]);
  const team = staff ? await db.admin.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];

  const params = { q, status, completeness, category, link: linkProblem ? "problem" : undefined, tag: tagFilter || undefined, by: addedBy || undefined };

  return (
    <>
      <PageHeader
        title="All Products"
        description={`${total} product${total === 1 ? "" : "s"}`}
        actions={
          <>
            <BulkAccentButton ids={noAccent.map((p) => p.id)} />
            <Button variant="outline" asChild>
              <Link href="/admin/products/new">
                <Plus /> Add manually
              </Link>
            </Button>
            <Button asChild>
              <Link href="/admin/import">
                <DownloadCloud /> Import product
              </Link>
            </Button>
          </>
        }
      />

      <form className="mb-4 flex flex-wrap items-center gap-2" action="/admin/products">
        <Input name="q" defaultValue={q} placeholder="Search title, brand, ASIN…" className="w-64" />
        <select name="status" defaultValue={status ?? ""} className="h-8 rounded-lg border bg-background px-2 text-sm">
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.toLowerCase()}
            </option>
          ))}
        </select>
        <select name="completeness" defaultValue={completeness ?? ""} className="h-8 rounded-lg border bg-background px-2 text-sm">
          <option value="">Any data state</option>
          <option value="COMPLETE">Complete</option>
          <option value="PARTIAL">Incomplete</option>
        </select>
        <select name="category" defaultValue={category ?? ""} className="h-8 rounded-lg border bg-background px-2 text-sm">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {staff ? (
          <>
            <select name="tag" defaultValue={tagFilter} className="h-8 rounded-lg border bg-background px-2 text-sm" aria-label="Affiliate tag">
              <option value="">Any affiliate tag</option>
              {[...owners.values()].map((o) => (
                <option key={o.tag} value={o.tag}>
                  {o.tag} ({o.owner})
                </option>
              ))}
              <option value="unknown">Unknown tag</option>
              <option value="none">No tag</option>
            </select>
            <select name="by" defaultValue={addedBy} className="h-8 rounded-lg border bg-background px-2 text-sm" aria-label="Added by">
              <option value="">Added by anyone</option>
              {team.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </>
        ) : null}
        <Button type="submit" variant="secondary" size="sm">
          Filter
        </Button>
        {(q || status || completeness || category || tagFilter || addedBy) && (
          <Button variant="ghost" size="sm" asChild>
            <Link href="/admin/products">Clear</Link>
          </Button>
        )}
      </form>

      {products.length === 0 ? (
        <EmptyState
          title={total === 0 && !q && !status ? "No products yet" : "No products match these filters"}
          description="Paste an Amazon product link on the Import page to create your first product page."
          action={
            <Button asChild>
              <Link href="/admin/import">Import product</Link>
            </Button>
          }
        />
      ) : (
        <ProductsTable
          products={products.map((p) => ({
            ...p,
            updatedAt: p.updatedAt.toISOString(),
            image: p.images[0]?.url ?? null,
            category: p.primaryCategory?.name ?? null,
            clicks: p._count.clicks,
            ...(staff
              ? (() => {
                  const l = (p as typeof p & { affiliateLinks?: { url: string; trackingTag: string | null }[] }).affiliateLinks?.[0];
                  const tag = l ? (l.trackingTag ?? inspectAffiliateUrl(l.url).tag) : null;
                  const jobs = (p as typeof p & { importJobs?: { createdBy: { name: string } | null }[] }).importJobs;
                  return { link: describeTag(tag, owners), addedBy: jobs?.[0]?.createdBy?.name ?? null };
                })()
              : {}),
            affiliateLinks: undefined,
            importJobs: undefined,
          }))}
          categories={categories}
          tagOptions={staff ? [...owners.values()] : undefined}
        />
      )}
      <Pager page={page} pageCount={Math.ceil(total / PAGE_SIZE)} basePath="/admin/products" params={params} />
    </>
  );
}
