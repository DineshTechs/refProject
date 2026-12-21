"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminFetch } from "@/components/admin/csrf";
import { dominantColor, NEUTRAL_ACCENT } from "@/lib/color";

/**
 * Reads the product's primary image (through the admin accent route, so the
 * canvas can see its pixels) and returns its main color, or null when the
 * product is black, white or grey.
 */
export async function pickAccentFromImage(productId: string): Promise<string | null> {
  const res = await fetch(`/api/admin/products/${productId}/accent`, { cache: "no-store" });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? "The product image could not be loaded.");
  }
  const bitmap = await createImageBitmap(await res.blob());
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser cannot read images.");
  ctx.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();
  return dominantColor(ctx.getImageData(0, 0, size, size).data);
}

/** Products list button: picks and saves an accent color for every product that has none. */
export function BulkAccentButton({ ids }: { ids: string[] }) {
  const adminFetch = useAdminFetch();
  const router = useRouter();
  const [progress, setProgress] = useState<string | null>(null);
  if (!ids.length) return null;
  return (
    <Button
      variant="outline"
      disabled={!!progress}
      title="Picks a page accent color from each product's image, for products that have none yet."
      onClick={async () => {
        let done = 0;
        let colored = 0;
        let failed = 0;
        for (const id of ids) {
          setProgress(`${done}/${ids.length}`);
          try {
            const color = await pickAccentFromImage(id);
            if (color) colored++;
            await adminFetch(`/api/admin/products/${id}/accent`, { method: "PUT", json: { color: color ?? NEUTRAL_ACCENT } });
          } catch {
            failed++;
          }
          done++;
        }
        setProgress(null);
        toast.success(
          `Accent colors picked for ${colored} of ${ids.length} product(s).` +
            (ids.length - colored - failed ? ` ${ids.length - colored - failed} are black, white or grey and got a neutral slate accent.` : "") +
            (failed ? ` ${failed} image(s) could not be read.` : ""),
          { duration: 8000 },
        );
        router.refresh();
      }}
    >
      {progress ? <Loader2 className="animate-spin" /> : <Palette />} {progress ? `Picking colors ${progress}` : `Pick accent colors (${ids.length})`}
    </Button>
  );
}
