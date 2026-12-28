import { randomUUID } from "node:crypto";
import { test as base, expect } from "@playwright/test";
import { ANON_KEY } from "../harness/api.mjs";

export { expect };
export const LIVE = "http://127.0.0.1:4174";
// Safari's engine notes that it skips `interactive-widget`, a setting for Chrome's on-screen keyboard.
const HARMLESS = /Failed to load resource|interactive-widget/;
/** Every test acts as a different visitor and fails if the page logs an error. */
export const test = base.extend({
  extraHTTPHeaders: async ({}, use) => use({ "x-forwarded-for": `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 255)).join(".")}` }), // rate limits are per visitor
  problems: [async ({ page }, use) => {
    const list = [];
    page.on("pageerror", (e) => list.push(`page: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !HARMLESS.test(m.text())) list.push(`console: ${m.text()}`); });
    await use(list);
    expect(list, "errors logged by the page").toEqual([]);
  }, { auto: true }],
});
const PASSWORDS = { admin: "Test-Admin-Passw0rd", casey: "Test-Casey-Passw0rd", robin: "Test-Robin-Passw0rd" };
export async function signIn(page, who, next = "/account", origin = "") {
  await page.goto(`${origin}/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(`${who}@rovado.test`);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORDS[who]);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => u.pathname === next.split("?")[0]);
}
export async function addToCart(page, slug, origin = "") {
  await page.goto(`${origin}/product/${slug}`);
  await page.getByRole("main").getByRole("button", { name: "Add to cart" }).first().click();
  await expect(page.getByText("Added to your cart").first()).toBeVisible();
}
export async function fillCheckout(page, { email = `guest-${randomUUID().slice(0, 8)}@example.com`, payment } = {}) {
  await expect(page.getByRole("heading", { name: "Checkout", level: 1 })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Phone").fill("+1 212 555 0100");
  await page.getByLabel("Country").selectOption("US");
  await page.getByLabel("Full name").fill("Grace Guest");
  await page.getByLabel("Street address").fill("1 Test Street");
  await page.getByLabel("Town or city").fill("New York");
  await page.getByLabel("State", { exact: false }).first().fill("NY");
  await page.getByLabel("Postal code").fill("10001");
  if (payment) await page.getByRole("radio", { name: payment }).check();
  return email;
}
export const orderRef = async (page) => { await page.waitForURL(/\/order\//); return new URL(page.url()).pathname.split("/").pop(); };
/** Creates an account the way the sign-up page does. */
export const signUp = async (page, email, password, name) => expect((await page.request.post("/_db/auth/v1/signup", { headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` }, data: { email, password, data: { full_name: name } } })).ok()).toBe(true);
export const db = (page, fn, args, origin = "http://127.0.0.1:4173") => page.request.post(`${origin}/_db/rest/v1/rpc/${fn}`, { data: args, headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` } });
