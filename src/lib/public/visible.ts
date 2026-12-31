/** Pure rules for hiding parts of the public site that have no content yet. */

/** Adds every parent of the given categories. */
export function withAncestors(cats: { id: string; parentId: string | null }[], ids: string[]) {
  const parentOf = new Map(cats.map((c) => [c.id, c.parentId]));
  const out = new Set(ids);
  for (const id of ids) {
    for (let p = parentOf.get(id); p && !out.has(p); p = parentOf.get(p)) out.add(p);
  }
  return out;
}

/** Drops links to empty sections. An item that still has links under it stays. */
export function withoutEmptySections<T extends { id: string; href: string; parentId: string | null }>(items: T[], empty: string[]) {
  const isEmpty = (i: T) => empty.includes(i.href.replace(/^https?:\/\/[^/]+/, "").replace(/[/?#]+$/, ""));
  const kept = items.filter((i) => !isEmpty(i));
  return items.filter((i) => kept.includes(i) || kept.some((c) => c.parentId === i.id));
}

/** Home page categories: the featured ones that hold products, topped up with other main categories. */
export function homeCategories<T extends { isFeatured: boolean; parentId: string | null }>(shown: T[], limit: number) {
  const featured = shown.filter((c) => c.isFeatured);
  return [...featured, ...shown.filter((c) => !c.isFeatured && !c.parentId)].slice(0, limit);
}
