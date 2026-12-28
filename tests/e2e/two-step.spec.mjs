import { randomUUID } from "node:crypto";
import { totp } from "../harness/api.mjs";
import { expect, signUp, test } from "./helpers.mjs";

/** Creates an account, signs in and turns on two-step verification. Returns the key an authenticator app would hold. */
async function enrolled(page) {
  const email = `two-step-${randomUUID().slice(0, 8)}@example.com`;
  await signUp(page, email, "The-first-password", "Toni Twostep");
  await password(page, email, "The-first-password", "/account/security");
  await page.getByRole("button", { name: "Set up" }).click();
  await expect(page.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
  const key = await page.locator("code").innerText();
  await page.getByLabel("6-digit code from the app").fill(wrong(key));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText(/That code is not correct/)).toBeVisible();
  await page.getByLabel("6-digit code from the app").fill(totp(key));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Two-step verification is on")).toBeVisible();
  return { email, key };
}
const wrong = (key) => String((Number(totp(key)) + 500_000) % 1_000_000).padStart(6, "0");
async function password(page, email, secret, next = "/account") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
async function enterCode(page, code) {
  await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Continue" }).click();
}

test("two-step verification guards the account, and can be turned off again", async ({ page }) => {
  const { email, key } = await enrolled(page);
  await page.getByRole("button", { name: "Sign out", exact: true }).first().click();
  await password(page, email, "The-first-password", "/account/profile");
  await enterCode(page, wrong(key));
  await expect(page.getByText(/That code is not correct/)).toBeVisible();
  await page.goto("/account/profile"); // the password alone does not open the account by typing its address either
  await enterCode(page, totp(key));
  await expect(page).toHaveURL(/\/account\/profile$/);
  await expect(page.getByLabel("Full name")).toHaveValue("Toni Twostep");
  await page.goto("/account/security");
  await page.getByRole("button", { name: "Turn off" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("Two-step verification is off")).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up" })).toBeVisible();
});

test("the password can be changed and reset with two-step verification on", async ({ page }) => {
  const { email, key } = await enrolled(page);
  const change = async (current) => {
    await page.getByLabel("Current password").fill(current);
    await page.getByLabel("New password", { exact: true }).fill("The-second-password");
    await page.getByLabel("New password again").fill("The-second-password");
    await page.getByRole("button", { name: "Change password" }).click();
  };
  await change("not-my-password");
  await expect(page.getByText("Your current password is not correct.")).toBeVisible();
  await change("The-first-password");
  await expect(page.getByText(/Password changed/)).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).first().click();
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const mail = await (await page.request.get("/_db/__test/mail")).json();
  await page.goto(mail.findLast((m) => m.to === email).link);
  await enterCode(page, totp(key));
  await page.getByLabel("New password", { exact: true }).fill("The-third-password");
  await page.getByLabel("New password again").fill("The-third-password");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL(/\/account$/);
});

test("staff who must use two-step verification are led to set it up", async ({ page }) => {
  // Only this visitor's answer is changed: the real setting would lock the other tests out.
  await page.route("**/rpc/my_access", async (route) => {
    const r = await route.fetch(); await route.fulfill({ response: r, json: { ...(await r.json()), permissions: [], mfa_required: true, code_required: false } });
  });
  await password(page, "admin@rovado.test", "Test-Admin-Passw0rd", "/admin");
  await expect(page.getByRole("heading", { name: "Turn on two-step verification first" })).toBeVisible();
  await page.getByRole("link", { name: "Set it up" }).click();
  await expect(page.getByRole("button", { name: "Set up" })).toBeVisible();
});
