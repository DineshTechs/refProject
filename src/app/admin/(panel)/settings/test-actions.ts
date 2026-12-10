"use server";

import { requireAdmin } from "@/lib/auth/session";
import { validateCredentials } from "@/lib/amazon/creators-api";
import { testAIConnection } from "@/lib/ai/client";
import { refreshStaleProducts } from "@/lib/amazon/sync";
import { audit } from "@/lib/audit";
import { sendOwnerNotification } from "@/lib/email";
import { flipkartConfigured, getFlipkartProduct, refreshStaleFlipkartOffers } from "@/lib/flipkart/api";
import { FLIPKART_PID_RE } from "@/lib/flipkart/url";

export async function testAmazonConnection(testAsin?: string) {
  const admin = await requireAdmin(["OWNER", "ADMIN"]);
  const asin = testAsin?.trim().toUpperCase();
  const res = await validateCredentials(asin && /^[A-Z0-9]{10}$/.test(asin) ? asin : undefined);
  await audit({ adminId: admin.id, action: "amazon.test_connection", details: { ok: res.ok } });
  return res;
}

export async function runAmazonRefreshNow() {
  const admin = await requireAdmin(["OWNER", "ADMIN"]);
  const res = await refreshStaleProducts(50);
  await audit({ adminId: admin.id, action: "amazon.manual_refresh", details: { checked: res.checked, refreshed: res.refreshed } });
  return res;
}

export async function testAI() {
  await requireAdmin(["OWNER", "ADMIN"]);
  return testAIConnection();
}

export async function testEmail() {
  await requireAdmin(["OWNER", "ADMIN"]);
  try {
    const sent = await sendOwnerNotification("Test email from your affiliate site", "SMTP is working. Contact-form messages will be sent to this address.");
    return sent
      ? { ok: true, message: "Test email sent. Check the notifications inbox." }
      : { ok: false, message: "Set the SMTP host, From address and notification address, then save first." };
  } catch (e) {
    return { ok: false, message: `SMTP error: ${(e as Error).message}` };
  }
}

export async function testFlipkartConnection(testPid?: string) {
  const admin = await requireAdmin(["OWNER", "ADMIN"]);
  const pid = testPid?.trim().toUpperCase() ?? "";
  if (!(await flipkartConfigured())) return { ok: false, message: "Save your affiliate ID and API token first (and keep Flipkart enabled)." };
  if (!FLIPKART_PID_RE.test(pid)) return { ok: false, message: "Enter a Flipkart product id (16 letters/numbers, the pid= part of a Flipkart link)." };
  try {
    const o = await getFlipkartProduct(pid);
    await audit({ adminId: admin.id, action: "flipkart.test_connection", details: { ok: true } });
    return { ok: true, message: `Connected. ${o.title ?? pid}: ${o.priceDisplay ?? "no price"}${o.inStock === false ? " (out of stock)" : ""}.` };
  } catch (e) {
    await audit({ adminId: admin.id, action: "flipkart.test_connection", details: { ok: false } });
    return { ok: false, message: (e as Error).message };
  }
}

export async function runFlipkartRefreshNow() {
  const admin = await requireAdmin(["OWNER", "ADMIN"]);
  const res = await refreshStaleFlipkartOffers(50);
  await audit({ adminId: admin.id, action: "flipkart.manual_refresh", details: { checked: res.checked, refreshed: res.refreshed } });
  return res;
}
