import Link from "next/link";

/** Crawlable numbered pagination using plain links (?page=N). Page 1 has no parameter. */
export function Pagination({ page, pageCount, basePath, params = {} }: { page: number; pageCount: number; basePath: string; params?: Record<string, string | undefined> }) {
  if (pageCount <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const pages = new Set([1, pageCount, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pageCount));
  const sorted = [...pages].sort((a, b) => a - b);
  return (
    <nav aria-label="Pagination" className="mt-8 flex flex-wrap items-center justify-center gap-1 text-sm">
      {page > 1 ? (
        <Link href={href(page - 1)} rel="prev" className="rounded-lg border px-3 py-2 hover:bg-muted">
          Previous
        </Link>
      ) : null}
      {sorted.map((p, i) => (
        <span key={p} className="flex items-center gap-1">
          {i > 0 && p - sorted[i - 1] > 1 ? <span className="px-1 text-muted-foreground">…</span> : null}
          {p === page ? (
            <span aria-current="page" className="rounded-lg bg-primary px-3 py-2 text-primary-foreground">
              {p}
            </span>
          ) : (
            <Link href={href(p)} className="rounded-lg border px-3 py-2 hover:bg-muted">
              {p}
            </Link>
          )}
        </span>
      ))}
      {page < pageCount ? (
        <Link href={href(page + 1)} rel="next" className="rounded-lg border px-3 py-2 hover:bg-muted">
          Next
        </Link>
      ) : null}
    </nav>
  );
}
