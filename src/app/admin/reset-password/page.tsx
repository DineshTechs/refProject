import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { findReset } from "@/lib/auth/password-reset";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
  // Keep the token out of Referer headers sent to other sites.
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ searchParams }: PageProps<"/admin/reset-password">) {
  const { token } = await searchParams;
  const reset = typeof token === "string" ? await findReset(token) : null;
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Choose a new password</CardTitle>
          <CardDescription>
            {reset
              ? `For ${reset.admin.email}. Every device signed in to this account will be signed out.`
              : "This reset link has expired or was already used."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {reset && typeof token === "string" ? (
            <ResetForm token={token} email={reset.admin.email} />
          ) : (
            <Button className="w-full" asChild>
              <Link href="/admin/forgot-password">Ask for a new link</Link>
            </Button>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
