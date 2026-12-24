"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Mobile-only bar with the store buttons. It appears once the main buy box
 * has scrolled out of view, and hides again near the bottom call to action.
 */
export function StickyBuyBar({ watchId, endId, title, image, buttons = 1, children }: { watchId: string; endId?: string; title: string; image?: string; /** Three store buttons leave no room for the title and picture on a phone. */ buttons?: number; children: React.ReactNode }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const box = document.getElementById(watchId);
    const end = endId ? document.getElementById(endId) : null;
    if (!box || typeof IntersectionObserver === "undefined") return;
    let pastBox = false;
    let atEnd = false;
    const update = () => setShow(pastBox && !atEnd);
    const boxObs = new IntersectionObserver(([e]) => {
      pastBox = !e.isIntersecting && e.boundingClientRect.top < 0;
      update();
    });
    const endObs = new IntersectionObserver(([e]) => {
      atEnd = e.isIntersecting;
      update();
    });
    boxObs.observe(box);
    if (end) endObs.observe(end);
    return () => {
      boxObs.disconnect();
      endObs.disconnect();
    };
  }, [watchId, endId]);
  return (
    <div
      aria-hidden={!show}
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 p-3 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur transition-transform duration-300 lg:hidden",
        show ? "translate-y-0" : "pointer-events-none translate-y-full",
      )}
    >
      <div className="mx-auto flex max-w-7xl items-center gap-3">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className={cn("size-10 shrink-0 rounded-md border bg-white object-contain p-0.5", buttons > 2 && "hidden sm:block")} />
        ) : null}
        <div className={cn("min-w-0 flex-1 text-xs font-medium", buttons > 2 ? "hidden sm:line-clamp-2" : "line-clamp-2")}>{title}</div>
        <div className="flex shrink-0 gap-2" inert={!show}>
          {children}
        </div>
      </div>
    </div>
  );
}
