"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addIdAction, makeDefaultAction, removeIdAction, switchLinksAction, type IdResult } from "./actions";

type Store = "AMAZON" | "FLIPKART";
const selectCls = "h-9 w-full rounded-lg border bg-background px-2 text-sm";

function useRun() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<IdResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message);
        after?.();
        router.refresh();
      } else toast.error(r.error);
    });
  return { pending, run };
}

export function AddIdForm({ members, canAssign }: { members: { id: string; name: string }[]; canAssign: boolean }) {
  const [store, setStore] = useState<Store>("AMAZON");
  const [id, setId] = useState("");
  const [owner, setOwner] = useState("site");
  const { pending, run } = useRun();
  return (
    <form
      className="grid gap-3 sm:grid-cols-[140px_1fr_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addIdAction({ store, id, ownerId: owner }), () => setId(""));
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="add-store">Store</Label>
        <select id="add-store" className={selectCls} value={store} onChange={(e) => setStore(e.target.value as Store)}>
          <option value="AMAZON">Amazon</option>
          <option value="FLIPKART">Flipkart</option>
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="add-id">{store === "AMAZON" ? "Tracking ID (tag)" : "Affiliate ID (affid)"}</Label>
        <Input id="add-id" value={id} onChange={(e) => setId(e.target.value)} placeholder={store === "AMAZON" ? "yourname-21" : "yourname"} required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="add-owner">Belongs to</Label>
        <select id="add-owner" className={selectCls} value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="site">Site</option>
          {canAssign ? members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          )) : null}
        </select>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : null}
        Add ID
      </Button>
    </form>
  );
}

export function RowActions({ store, id, kind, canEdit }: { store: Store; id: string; kind: "default" | "site" | "member"; canEdit: boolean }) {
  const { pending, run } = useRun();
  if (!canEdit) return null;
  return (
    <div className="flex flex-wrap justify-end gap-1">
      {kind === "site" ? (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => makeDefaultAction({ store, id }))}>
          Make default
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        className="text-red-600"
        disabled={pending}
        onClick={() => {
          if (confirm(`Remove ${id} from the list? Links that carry it keep it until you switch them.`)) run(() => removeIdAction({ store, id }));
        }}
      >
        Remove
      </Button>
    </div>
  );
}

export function SwitchLinksForm({ options }: { options: { store: Store; id: string | null; links: number; owner: string }[] }) {
  const [store, setStore] = useState<Store>("AMAZON");
  const fromOptions = options.filter((o) => o.store === store && o.links > 0);
  const toOptions = options.filter((o) => o.store === store && o.id);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { pending, run } = useRun();
  const fromLabel = (v: string) => (v === "__none__" ? "links with no ID" : v);
  return (
    <form
      className="grid gap-3 sm:grid-cols-[140px_1fr_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        const n = fromOptions.find((o) => (o.id ?? "__none__") === from)?.links ?? 0;
        if (!confirm(`Switch ${n} ${store === "AMAZON" ? "Amazon" : "Flipkart"} link(s) from ${fromLabel(from)} to ${to}? Future clicks and sales go to ${to}.`)) return;
        run(() => switchLinksAction({ store, from, to }), () => setFrom(""));
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="sw-store">Store</Label>
        <select
          id="sw-store"
          className={selectCls}
          value={store}
          onChange={(e) => {
            setStore(e.target.value as Store);
            setFrom("");
            setTo("");
          }}
        >
          <option value="AMAZON">Amazon</option>
          <option value="FLIPKART">Flipkart</option>
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="sw-from">Links that use</Label>
        <select id="sw-from" className={selectCls} value={from} onChange={(e) => setFrom(e.target.value)} required>
          <option value="" disabled>
            Choose an ID
          </option>
          {fromOptions.map((o) => (
            <option key={o.id ?? "__none__"} value={o.id ?? "__none__"}>
              {o.id ?? "No ID"} ({o.links} link{o.links === 1 ? "" : "s"}, {o.owner})
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="sw-to">Switch to</Label>
        <select id="sw-to" className={selectCls} value={to} onChange={(e) => setTo(e.target.value)} required>
          <option value="" disabled>
            Choose an ID
          </option>
          {toOptions
            .filter((o) => o.owner !== "Not in your list")
            .map((o) => (
              <option key={o.id!} value={o.id!}>
                {o.id} ({o.owner})
              </option>
            ))}
        </select>
      </div>
      <Button type="submit" variant="outline" disabled={pending || !from || !to}>
        {pending ? <Loader2 className="animate-spin" /> : null}
        Switch links
      </Button>
    </form>
  );
}
