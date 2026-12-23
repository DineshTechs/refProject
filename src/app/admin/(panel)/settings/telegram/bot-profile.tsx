"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ImageUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Field } from "@/components/admin/form-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setBotNameAction, setBotPhotoAction } from "./actions";

const SIZE = 640;
/** Below this, the favicon looks blurred as a profile picture. */
const SHARP = 256;

/** Draws the site's favicon as a square picture. Returns its own width (0 for an SVG without one, which is always sharp). */
async function drawFavicon(canvas: HTMLCanvasElement, custom: boolean): Promise<{ width: number; svg: boolean }> {
  const res = await fetch(custom ? "/api/admin/telegram/favicon" : "/favicon.ico", { cache: "no-store" });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The favicon could not be loaded.");
  const type = res.headers.get("x-image-type") ?? res.headers.get("content-type") ?? "";
  const url = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error("This browser cannot read the favicon.");
    });
    const [w, h] = [img.naturalWidth || SIZE, img.naturalHeight || SIZE];
    const scale = SIZE / Math.max(w, h);
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot read images.");
    // JPG has no transparency.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (SIZE - w * scale) / 2, (SIZE - h * scale) / 2, w * scale, h * scale);
    return { width: Math.max(img.naturalWidth, img.naturalHeight), svg: type.includes("svg") };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function BotProfile({ name: current, customFavicon }: { name: string; customFavicon: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [favicon, setFavicon] = useState<{ width: number; svg: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState<"name" | "photo" | null>(null);

  useEffect(() => {
    if (!canvas.current) return;
    drawFavicon(canvas.current, customFavicon).then(setFavicon, (e: Error) => setProblem(e.message));
  }, [customFavicon]);

  const run = async (key: "name" | "photo", fn: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(key);
    try {
      const r = await fn();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const setPhoto = () =>
    run("photo", async () => {
      const jpg = await new Promise<Blob | null>((done) => canvas.current!.toBlob(done, "image/jpeg", 0.92));
      if (!jpg) throw new Error("The favicon could not be turned into a picture.");
      const fd = new FormData();
      fd.set("picture", jpg, "picture.jpg");
      return setBotPhotoAction(fd);
    });

  const settingsLink = (
    <Link href="/admin/settings/website" className="font-medium text-primary underline underline-offset-2">
      Website Settings
    </Link>
  );

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="flex items-start gap-4">
        <canvas ref={canvas} role="img" aria-label="Site favicon as the bot's profile picture" className="size-20 shrink-0 rounded-full border bg-white" />
        <div className="space-y-2">
          <Button variant="outline" disabled={!favicon || !!busy} onClick={setPhoto}>
            {busy === "photo" ? <Loader2 className="animate-spin" /> : <ImageUp />} Use favicon as profile picture
          </Button>
          <p className="text-xs text-muted-foreground">
            {problem ? (
              <>
                {problem} Check the Favicon URL in {settingsLink}.
              </>
            ) : !customFavicon ? (
              <>This is the built-in default icon. To use your own, set the Favicon URL in {settingsLink} to a square image of 512 pixels or more.</>
            ) : favicon && !favicon.svg && favicon.width < SHARP ? (
              <>
                Your favicon is only {favicon.width} pixels wide, so it will look blurred. Use an image of 512 pixels or more in {settingsLink}.
              </>
            ) : (
              "This is how it will look in Telegram."
            )}
          </p>
        </div>
      </div>
      <form
        className="flex flex-wrap items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run("name", () => setBotNameAction(name));
        }}
      >
        <Field label="Bot name" htmlFor="bot-name" hint="Shown at the top of the chat. Up to 64 characters." className="min-w-48 flex-1">
          <Input id="bot-name" required maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" className="mt-6" disabled={!!busy || !name.trim() || name.trim() === current}>
          {busy === "name" ? <Loader2 className="animate-spin" /> : null} Update name
        </Button>
      </form>
    </div>
  );
}
