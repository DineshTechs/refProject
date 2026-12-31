import { redirect } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { getSiteConfig } from "@/lib/public/data";
import { KeyActions, NewKeyForm } from "./key-manager";

export const metadata = { title: "Product API" };

const access = (scopes: string[]) =>
  `${scopes.includes("links") ? "Read, edit, change store links" : scopes.includes("edit") ? "Read and edit" : "Read only"}${scopes.includes("import") ? ", ask for imports" : ""}`;

export default async function ApiKeysPage() {
  const me = await requireAdmin();
  if (me.role !== "OWNER") redirect("/admin?denied=1");
  const [keys, { baseUrl }] = await Promise.all([db.apiKey.findMany({ orderBy: { createdAt: "desc" } }), getSiteConfig()]);
  const api = `${baseUrl}/api/v1`;

  return (
    <>
      <PageHeader title="Product API" description="Let another website read your products, and edit them when you allow it. Each website gets its own key." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Create a key</CardTitle>
          </CardHeader>
          <CardContent>
            <NewKeyForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">How the other site uses it</CardTitle>
            <CardDescription>Requests must come from the other site&apos;s server. A key placed in a web page can be copied by any visitor.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Example label="Get products">{`curl "${api}/products?limit=20" \\\n  -H "Authorization: Bearer YOUR_KEY"`}</Example>
            <Example label="Get one product, by id or by the last part of its address">{`curl "${api}/products/PRODUCT_ID" \\\n  -H "Authorization: Bearer YOUR_KEY"`}</Example>
            <Example label="Edit a product (send only what changes)">{`curl -X PATCH "${api}/products/PRODUCT_ID" \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"title":"New title","isFeatured":true}'`}</Example>
            <Example label="Get categories">{`curl "${api}/categories" \\\n  -H "Authorization: Bearer YOUR_KEY"`}</Example>
          </CardContent>
        </Card>
      </div>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-base">Keys</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Website</TableHead>
                <TableHead>Key</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Last used</TableHead>
                <TableHead>Created</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((k) => (
                <TableRow key={k.id}>
                  <TableCell>
                    {k.name} {k.isActive ? null : <Badge variant="secondary">Off</Badge>}
                  </TableCell>
                  <TableCell className="font-mono text-sm">pk_…{k.hint}</TableCell>
                  <TableCell>{access(k.scopes)}</TableCell>
                  <TableCell className="whitespace-nowrap">{k.lastUsedAt ? formatDateTime(k.lastUsedAt) : "Never"}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDateTime(k.createdAt)}</TableCell>
                  <TableCell>
                    <KeyActions id={k.id} name={k.name} isActive={k.isActive} />
                  </TableCell>
                </TableRow>
              ))}
              {keys.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    No keys yet.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}

function Example({ label, children }: { label: string; children: string }) {
  return (
    <div>
      <p className="mb-1 font-medium">{label}</p>
      <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{children}</pre>
    </div>
  );
}
