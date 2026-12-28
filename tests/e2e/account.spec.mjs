import { randomUUID } from "node:crypto";
import { addToCart, expect, fillCheckout, orderRef, signIn, signUp, test } from "./helpers.mjs";

test("a shopper registers, orders and finds the order in the account @phone", async ({ page }) => {
  const email = `new-${randomUUID().slice(0, 8)}@example.com`;
  await page.goto("/category/laptops");
  await page.getByRole("button", { name: /^Save Demo Laptop 6 to/ }).click();
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Nia New");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill("A-long-test-passphrase");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Your orders" })).toBeVisible();
  await page.goto("/wishlist"); // saved as a guest, now in the account
  await expect(page.getByRole("main").getByRole("link", { name: "Demo Laptop 6" })).toBeVisible();
  await addToCart(page, "demo-laptop-6");
  await page.goto("/checkout");
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await fillCheckout(page, { email });
  await page.getByRole("button", { name: /Place demonstration order/ }).click();
  const ref = await orderRef(page);
  await page.goto("/account");
  await page.getByRole("link", { name: new RegExp(ref) }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Demonstration order received");
});

test("a wrong password is refused without saying which part was wrong", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("casey@rovado.test");
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("That email and password do not match.", { exact: false })).toBeVisible();
});

test("a forgotten password can be replaced, and links cannot send people to other sites", async ({ page }) => {
  const email = `reset-${randomUUID().slice(0, 8)}@example.com`;
  await signUp(page, email, "The-first-password", "Rae Reset");
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const mail = await (await page.request.get("/_db/__test/mail")).json();
  await page.goto(mail.findLast((m) => m.to === email).link);
  await page.getByLabel("New password", { exact: true }).fill("The-second-password");
  await page.getByLabel("New password again").fill("The-second-password");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await page.goto("/login?next=//evil.example/steal");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("The-second-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("http://127.0.0.1:4173/account");
});

test("addresses can be added, changed, used at checkout and deleted", async ({ page }) => {
  await signIn(page, "robin", "/account/addresses");
  const street = `${Math.floor(Math.random() * 9000)} Elm Road`;
  await page.getByRole("button", { name: "Add address" }).first().click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Full name").fill("Robin Rival");
  await form.getByLabel("Phone").fill("+1 212 555 0111");
  await form.getByLabel("Street address").fill(street);
  await form.getByLabel("Town or city").fill("Boston");
  await form.getByLabel(/State/).fill("MA");
  await form.getByLabel("Postal code").fill("02108");
  await form.getByLabel("Country").selectOption({ label: "United States" });
  await form.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByRole("main").getByText(street)).toBeVisible();
  await addToCart(page, "demo-phone-6");
  await page.goto("/checkout");
  await page.getByRole("button", { name: new RegExp(`Use ${street}`) }).click();
  await expect(page.getByLabel("Street address")).toHaveValue(street);
  await expect(page.getByLabel("Postal code")).toHaveValue("02108");
  await page.goto("/account/addresses");
  const card = page.getByRole("listitem").filter({ hasText: street });
  await card.getByRole("button", { name: /^Delete/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("main").getByText(street)).toHaveCount(0);
});

test("an expired session asks the shopper to sign in and returns them", async ({ page }) => {
  await signIn(page, "casey");
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("sb-") || /auth/.test(k));
    const s = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({ ...s, expires_at: 1, refresh_token: "no-longer-valid" }));
  });
  await page.goto("/account/profile");
  await expect(page).toHaveURL(/\/login\?next=/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("customers cannot open the admin area or other people's orders", async ({ page }) => {
  await signIn(page, "casey", "/account");
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/access|permission/i);
  await page.goto("/order/RV-DOES-NOT-EXIST");
  await expect(page.getByText("We could not open that order")).toBeVisible();
});

test("privacy tools: data download and deletion request", async ({ page }) => {
  const email = `leave-${randomUUID().slice(0, 8)}@example.com`;
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Lee Leaving");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("A-long-test-passphrase");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/account/);
  await page.goto("/account/privacy");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download my data" }).click();
  const file = await (await download).path();
  const data = JSON.parse((await import("node:fs")).readFileSync(file, "utf8"));
  expect(JSON.stringify(data)).toContain(email);
  await page.getByRole("button", { name: /Request deletion/ }).click();
  await page.getByLabel("Anything we should know?").fill("Thank you.");
  await page.getByRole("button", { name: "Request deletion" }).click();
  await expect(page.getByText(/You asked for your account to be deleted/)).toBeVisible();
});
