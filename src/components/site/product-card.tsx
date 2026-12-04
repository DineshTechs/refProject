import Link from "next/link";
import { ImageOff } from "lucide-react";
import type { ProductCardData } from "@/lib/public/data";

export function ProductCard({ p, compareToggle }: { p: ProductCardData; compareToggle?: React.ReactNode }) {
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border bg-card transition hover:shadow-md">
      <Link href={`/product/${p.slug}`} className="flex aspect-square items-center justify-center bg-white p-4">
        {p.image ? (
          // Amazon images must be hotlinked from Amazon's CDN, so a plain <img> is used.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.image.url} alt={p.image.alt} loading="lazy" decoding="async" className="max-h-full max-w-full object-contain transition group-hover:scale-[1.02]" />
        ) : (
          <ImageOff className="size-10 text-muted-foreground/40" aria-label="No image" />
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        {p.category ? <span className="text-xs text-muted-foreground">{p.category.name}</span> : null}
        <h3 className="line-clamp-2 text-sm leading-snug font-medium">
          <Link href={`/product/${p.slug}`} className="after:absolute after:inset-0">
            {p.title}
          </Link>
        </h3>
        {p.shortDescription ? <p className="line-clamp-2 text-xs text-muted-foreground">{p.shortDescription}</p> : null}
        {compareToggle ? <div className="relative z-10 pt-2">{compareToggle}</div> : null}
      </div>
    </article>
  );
}

export function ProductGrid({ products, compare }: { products: ProductCardData[]; compare?: (p: ProductCardData) => React.ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
      {products.map((p) => (
        <ProductCard key={p.id} p={p} compareToggle={compare?.(p)} />
      ))}
    </div>
  );
}
