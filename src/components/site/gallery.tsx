"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";

export function Gallery({ images, title }: { images: { url: string; alt: string | null }[]; title: string }) {
  const [active, setActive] = useState(0);
  if (!images.length) {
    return (
      <div className="flex aspect-square items-center justify-center rounded-xl border bg-muted/40">
        <ImageOff className="size-12 text-muted-foreground/40" aria-label="No image available" />
      </div>
    );
  }
  const current = images[Math.min(active, images.length - 1)];
  return (
    <div className="space-y-3">
      <div className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl bg-white p-6">
        {/* Amazon images are hotlinked from Amazon's CDN as required. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.url} alt={current.alt || title} className="max-h-full max-w-full object-contain transition duration-500 hover:scale-105" fetchPriority="high" />
      </div>
      {images.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Product images">
          {images.map((img, i) => (
            <button
              key={img.url}
              type="button"
              role="tab"
              aria-selected={i === active}
              aria-label={`Show image ${i + 1}`}
              onClick={() => setActive(i)}
              className={cn("flex size-16 shrink-0 items-center justify-center rounded-xl border bg-white p-1 transition hover:border-[var(--pa,var(--primary))]", i === active && "ring-2 ring-[var(--pa,var(--primary))]")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
