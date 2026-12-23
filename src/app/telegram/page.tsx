import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { TelegramSignIn } from "./sign-in";

export const metadata: Metadata = { title: "Site controls", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Start page of the Telegram mini app: signs in with Telegram, then opens the admin. */
export default async function TelegramAppPage({ searchParams }: PageProps<"/telegram">) {
  const { to } = await searchParams;
  const { botUsername } = await getSettings("telegram");
  return <TelegramSignIn to={typeof to === "string" ? to : ""} botUsername={botUsername} />;
}
