"use client";

import { useActionState, useEffect } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/admin/form-fields";
import { StatusBadge } from "@/components/admin/status-badge";
import { deleteCategory, saveCategory, type CategoryFormState } from "../actions";

type Initial = {
  id: string;
  name: string;
  slug: string;
  parentId: string;
  description: string;
  imageUrl: string;
  imageAlt: string;
  position: number;
  isFeatured: boolean;
  isActive: boolean;
  keywords: string;
  relatedIds: string[];
  metaTitle: string;
  metaDescription: string;
  noindex: boolean;
  products: { id: string; title: string; status: string; isFeatured: boolean }[];
} | null;

export function CategoryForm({ initial, categories }: { initial: Initial; categories: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<CategoryFormState, FormData>(saveCategory, {});
  useEffect(() => {
    if (state.ok) toast.success("Category saved");
    if (state.error) toast.error(state.error);
  }, [state]);

  return (
    <form action={action} className="grid gap-4 lg:grid-cols-[1fr_320px]">
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <Field label="Name" htmlFor="name">
              <Input id="name" name="name" required defaultValue={initial?.name} />
            </Field>
            <Field label="Slug" htmlFor="slug" hint="Leave empty to generate from the name.">
              <Input id="slug" name="slug" defaultValue={initial?.slug} />
            </Field>
            <Field label="Parent category" htmlFor="parentId">
              <select id="parentId" name="parentId" defaultValue={initial?.parentId ?? ""} className="h-9 w-full rounded-lg border bg-background px-2 text-sm">
                <option value="">— Top level —</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Sort position" htmlFor="position">
              <Input id="position" name="position" type="number" min={0} defaultValue={initial?.position ?? 0} />
            </Field>
            <Field label="Description (Markdown)" htmlFor="description" className="md:col-span-2" hint="Shown at the top of the category page. Write useful buying context, not filler.">
              <Textarea id="description" name="description" rows={6} defaultValue={initial?.description} />
            </Field>
            <Field label="Image URL (https, from an authorised source)" htmlFor="imageUrl">
              <Input id="imageUrl" name="imageUrl" defaultValue={initial?.imageUrl} />
            </Field>
            <Field label="Image alt text" htmlFor="imageAlt">
              <Input id="imageAlt" name="imageAlt" defaultValue={initial?.imageAlt} />
            </Field>
            <Field label="Matching keywords" htmlFor="keywords" className="md:col-span-2" hint="Comma separated. Used to suggest this category during product import.">
              <Input id="keywords" name="keywords" defaultValue={initial?.keywords} />
            </Field>
            <div className="flex gap-6 md:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox name="isFeatured" defaultChecked={initial?.isFeatured} /> Featured on homepage
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox name="isActive" defaultChecked={initial?.isActive ?? true} /> Visible
              </label>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">SEO</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Field label="SEO title" htmlFor="metaTitle">
              <Input id="metaTitle" name="metaTitle" maxLength={90} defaultValue={initial?.metaTitle} />
            </Field>
            <Field label="Meta description" htmlFor="metaDescription">
              <Textarea id="metaDescription" name="metaDescription" rows={2} maxLength={200} defaultValue={initial?.metaDescription} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox name="noindex" defaultChecked={initial?.noindex} /> Hide from search engines (noindex)
            </label>
          </CardContent>
        </Card>

        {initial ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Featured products in this category</CardTitle>
            </CardHeader>
            <CardContent>
              {initial.products.length === 0 ? (
                <p className="text-sm text-muted-foreground">No products in this category yet.</p>
              ) : (
                <div className="max-h-80 space-y-1 overflow-y-auto">
                  {initial.products.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm">
                      <Checkbox name="featuredProductIds" value={p.id} defaultChecked={p.isFeatured} />
                      <span className="flex-1 truncate">{p.title}</span>
                      <StatusBadge value={p.status} />
                    </label>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Related categories</CardTitle>
          </CardHeader>
          <CardContent className="max-h-72 space-y-1 overflow-y-auto">
            {categories.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <Checkbox name="relatedIds" value={c.id} defaultChecked={initial?.relatedIds.includes(c.id)} /> {c.name}
              </label>
            ))}
          </CardContent>
        </Card>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null} Save category
          </Button>
          {initial ? (
            <>
              <Button variant="outline" asChild>
                <Link href={`/category/${initial.slug}`} target="_blank">
                  View page
                </Link>
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={async () => {
                  if (window.confirm(`Delete "${initial.name}"? Subcategories move up one level. Products stay but lose this category.`)) {
                    await deleteCategory(initial.id);
                  }
                }}
              >
                <Trash2 /> Delete
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </form>
  );
}
