import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentAdmin } from "@/lib/auth/session";
import { LoginForm } from "./login-form";
import { currentChallenge } from "@/lib/auth/login-challenge";
import { maskEmail } from "@/lib/auth/otp-code";

export const metadata: Metadata = { title: "Admin sign in", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: PageProps<"/admin/login">) {
  if (await getCurrentAdmin()) redirect("/admin");
  const { next } = await searchParams;
  // A sign-in waiting for its emailed code survives a page reload.
  const challenge = await currentChallenge();
  const pendingOtp = challenge ? { sentTo: maskEmail(challenge.admin.email) } : undefined;
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Admin sign in</CardTitle>
          <CardDescription>Sign in to manage products, content and settings.</CardDescription>
        </CardHeader>
        <CardContent>
          <LoginForm next={typeof next === "string" ? next : undefined} pendingOtp={pendingOtp} />
        </CardContent>
      </Card>
    </main>
  );
}
