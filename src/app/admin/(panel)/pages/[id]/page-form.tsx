"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ExternalLink, Loader2, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Field } from "@/components/admin/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { deletePage, savePage, type PageFormState } from "../actions";

type P = {
  id: string;
  title: string;
  slug: string;
  type: string;
  status: string;
  excerpt: string;
  content: string;
  coverImage: string;
  metaTitle: string;
  metaDescription: string;
  noindex: boolean;
};

const sel = "h-9 w-full rounded-lg border bg-background px-2 text-sm";

export function PageForm({ page }: { page: P | null }) {
  const [state, action, pending] = useActionState<PageFormState, FormData>(savePage, {});
  const publicPath = page ? (page.type === "BLOG" ? `/blog/${page.slug}` : `/${page.slug}`) : null;
  return (
    <form action={action}>
      {page ? <input type="hidden" name="id" value={page.id} /> : null}
      <PageHeader
        title={page ? page.title : "New page"}
        description={publicPath ?? "Markdown content. Raw HTML is not rendered."}
        actions={
          <>
            {page && page.status === "PUBLISHED" ? (
              <Button asChild variant="ghost">
                <Link href={publicPath!} target="_blank">
                  <ExternalLink /> View
                </Link>
              </Button>
            ) : null}
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null} Save
            </Button>
          </>
        }
      />
      {state.error ? <p className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{state.error}</p> : null}
      {state.ok ? <p className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">Saved.</p> : null}
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <Field label="Title">
              <Input name="title" defaultValue={page?.title} required />
            </Field>
            <Field label="Excerpt" hint="Shown in blog listings and used as the meta description fallback.">
              <Textarea name="excerpt" rows={2} defaultValue={page?.excerpt} />
            </Field>
            <Field label="Content (Markdown)">
              <Textarea name="content" rows={24} defaultValue={page?.content} className="font-mono text-sm" />
            </Field>
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Publishing</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Field label="Status">
                <select name="status" defaultValue={page?.status ?? "DRAFT"} className={sel}>
                  <option value="DRAFT">Draft</option>
                  <option value="PUBLISHED">Published</option>
                  <option value="ARCHIVED">Archived</option>
                </select>
              </Field>
              <Field label="Type">
                <select name="type" defaultValue={page?.type ?? "STANDARD"} className={sel}>
                  <option value="STANDARD">Standard page</option>
                  <option value="LEGAL">Legal page</option>
                  <option value="BLOG">Blog post</option>
                </select>
              </Field>
              <Field label="Slug" hint="Leave blank to generate. Changing it adds a redirect.">
                <Input name="slug" defaultValue={page?.slug} />
              </Field>
              <Field label="Cover image URL" hint="https:// only.">
                <Input name="coverImage" defaultValue={page?.coverImage} />
              </Field>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">SEO</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Field label="SEO title">
                <Input name="metaTitle" defaultValue={page?.metaTitle} maxLength={90} />
              </Field>
              <Field label="Meta description">
                <Textarea name="metaDescription" rows={3} defaultValue={page?.metaDescription} maxLength={200} />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="noindex" defaultChecked={page?.noindex} /> Hide from search engines (noindex)
              </label>
            </CardContent>
          </Card>
          {page ? (
            <Button
              type="button"
              variant="ghost"
              className="w-full text-red-600"
              onClick={() => {
                if (confirm("Delete this page permanently?")) void deletePage(page.id);
              }}
            >
              <Trash2 /> Delete page
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  );
}
