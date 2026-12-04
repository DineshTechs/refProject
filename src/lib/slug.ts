/** URL-safe slug from arbitrary text (ASCII only; non-Latin text is dropped). */
export function slugify(input: string, maxLength = 80): string {
  const base = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/₹/g, " rs ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
  if (base.length <= maxLength) return base;
  const cut = base.slice(0, maxLength);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash > maxLength * 0.6 ? cut.slice(0, lastDash) : cut).replace(/-+$/g, "");
}

/** Builds a short product slug: drops filler words and long spec tails. */
export function productSlugBase(title: string, brand?: string | null): string {
  // Amazon titles often contain "| 8GB RAM | 256GB ..." tails; keep the head.
  const head = title.split(/[|,(\[]/)[0] ?? title;
  const words = slugify(head, 120)
    .split("-")
    .filter((w) => w && !["with", "for", "the", "and", "a", "an", "of", "in", "new", "latest"].includes(w));
  let slug = words.slice(0, 8).join("-");
  if (brand) {
    const b = slugify(brand);
    if (b && !slug.startsWith(b)) slug = `${b}-${slug}`;
  }
  return slugify(slug, 70);
}

/**
 * Returns a slug not used yet, appending -2, -3 ... as needed.
 * `exists` should check the relevant table (and ignore the current record).
 */
export async function uniqueSlug(base: string, exists: (slug: string) => Promise<boolean>, fallback = "item") {
  const root = base || fallback;
  if (!(await exists(root))) return root;
  for (let i = 2; i < 500; i++) {
    const candidate = `${root}-${i}`;
    if (!(await exists(candidate))) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`;
}
