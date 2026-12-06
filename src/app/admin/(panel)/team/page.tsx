import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { relativeTime } from "@/lib/format";
import { AddMemberForm, MemberActions, MemberTags } from "./team-tools";

export const metadata = { title: "Team" };

const ROLE_INFO = {
  OWNER: { label: "Owner", text: "Everything, including the team." },
  ADMIN: { label: "Admin", text: "Everything except the team." },
  EDITOR: { label: "Product editor", text: "Imports and edits products. Cannot delete products, change settings, or see analytics." },
} as const;

export default async function TeamPage() {
  const me = await requireAdmin();
  if (me.role !== "OWNER") redirect("/admin");
  const members = await db.admin.findMany({
    orderBy: [{ createdAt: "asc" }],
    select: { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true, affiliateTags: true },
  });
  return (
    <>
      <PageHeader title="Team" description="Give other people their own login. Product editors can add and edit products, and nothing else. Add each person's Amazon tracking IDs to see whose affiliate tag each product link carries (only owners and admins can see this)." />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add a person</CardTitle>
            <CardDescription>
              Choose a password for them (12+ characters with letters and numbers) and share it privately. They sign in at /admin/login.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AddMemberForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">People with access</CardTitle>
            <CardDescription>
              {Object.values(ROLE_INFO)
                .map((r) => `${r.label}: ${r.text}`)
                .join(" ")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Their Amazon tracking IDs</TableHead>
                  <TableHead>Last sign-in</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <div className="font-medium">
                        {m.name} {m.id === me.id ? <span className="text-muted-foreground">(you)</span> : null}
                      </div>
                      <div className="text-xs text-muted-foreground">{m.email}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.isActive ? "secondary" : "outline"}>{ROLE_INFO[m.role].label}</Badge>
                      {m.isActive ? null : <span className="ml-2 text-xs text-muted-foreground">Deactivated</span>}
                    </TableCell>
                    <TableCell>
                      <MemberTags id={m.id} name={m.name} tags={m.affiliateTags} />
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{m.lastLoginAt ? relativeTime(m.lastLoginAt) : "Never"}</TableCell>
                    <TableCell className="text-right">
                      {m.role === "OWNER" ? (
                        <span className="text-xs text-muted-foreground">Owner account</span>
                      ) : (
                        <MemberActions id={m.id} name={m.name} role={m.role} isActive={m.isActive} />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
