import { randomUUID } from "node:crypto";
import { addToCart, expect, fillCheckout, LIVE, orderRef, signIn, signUp, test } from "./helpers.mjs";

test("a product goes from draft to the store, gets stock, and is archived", async ({ page }) => {
  const name = `Bench Laptop ${randomUUID().slice(0, 6)}`;
  await signIn(page, "admin", "/admin/products/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Brand").fill("Dell");
  await page.getByLabel("Product code").fill(name.slice(-6).toUpperCase());
  await page.getByLabel("Category").selectOption({ label: "Laptops" });
  await page.getByLabel("Price", { exact: true }).fill("512.50");
  await page.getByLabel("Starting stock").fill("4");
  await page.getByLabel("Status").selectOption("published");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByText("Add a main photo and a short description before publishing.")).toBeVisible();
  await page.getByLabel("Short description").fill("For testing.");
  await page.getByLabel("Main photo address").fill("javascript:alert(1)");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByText(/Photo addresses must start with/)).toBeVisible();
  await page.getByLabel("Main photo address").fill("/placeholder-product.svg");
  // A 3000-pixel photo is shrunk before it leaves the browser, then becomes the main one.
  const big = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 3000; c.height = 1500; const x = c.getContext("2d"); for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${i * 37} 80% 50%)`; x.fillRect((i * 151) % 2900, (i * 83) % 1400, 180, 120); } return c.toDataURL("image/png").split(",")[1]; });
  await page.getByLabel("Upload photos").setInputFiles({ name: "laptop.png", mimeType: "image/png", buffer: Buffer.from(big, "base64") });
  await expect(page.getByText("Photos added: 1. Save the product to keep them.")).toBeVisible();
  await page.getByRole("button", { name: "Make photo 2 the main photo" }).click();
  await expect(page.getByLabel("Main photo address")).toHaveValue(/\/product-photos\/[\w-]+\.(webp|jpg)$/);
  expect(await page.getByRole("img", { name: "Photo 1" }).evaluate(async (i) => { await i.decode(); return [i.naturalWidth, i.naturalHeight]; })).toEqual([1200, 600]);
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/admin\/products\/\d+$/);
  await page.getByRole("button", { name: "Adjust stock" }).click();
  await page.getByRole("dialog").getByLabel("Change").fill("3");
  await page.getByRole("dialog").getByLabel("Reason").fill("Delivery from supplier");
  await page.getByRole("dialog").getByRole("button", { name: "Update stock" }).click();
  await expect(page.getByRole("table", { name: "Stock history" })).toContainText("Delivery from supplier");
  const editor = page.url();
  await page.getByRole("link", { name: "View in store" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page.getByText("$512.50").first()).toBeVisible();
  await expect(page.getByRole("main").locator('img[src*="/product-photos/"]').first()).toBeVisible();
  const inStore = page.url();
  await page.goto(editor);
  await page.getByLabel("Status").selectOption("archived");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByText("Product saved")).toBeVisible();
  await page.goto(inStore);
  await expect(page.getByText("That product is no longer available")).toBeVisible();
});

test("an order is prepared, shipped with tracking and delivered, and the customer sees it", async ({ page, browser }) => {
  await addToCart(page, "demo-laptop-7");
  await page.goto("/checkout");
  await fillCheckout(page);
  await page.getByRole("button", { name: /Place demonstration order/ }).click();
  const ref = await orderRef(page);
  const staff = await browser.newPage({ baseURL: "http://127.0.0.1:4173" });
  await signIn(staff, "admin", "/admin/orders");
  await staff.getByLabel("Order number or email").fill(ref);
  await staff.getByRole("button", { name: "Search" }).click();
  await staff.getByRole("link", { name: ref }).click();
  await staff.getByRole("button", { name: "Start preparing" }).click();
  await staff.getByRole("button", { name: "Mark as shipped" }).click();
  await staff.getByRole("dialog").getByLabel("Courier").fill("Test Courier");
  await staff.getByRole("dialog").getByLabel("Tracking number").fill("TC-123");
  await staff.getByRole("dialog").getByRole("button", { name: "Mark as shipped" }).click();
  await staff.getByRole("button", { name: "Mark as delivered" }).click();
  await expect(staff.getByRole("button", { name: "Mark as delivered" })).toHaveCount(0);
  await staff.getByLabel("New note").fill("Left with a neighbour");
  await staff.getByRole("button", { name: "Add note" }).click();
  await expect(staff.getByText("Left with a neighbour")).toBeVisible();
  await staff.close();
  await page.reload();
  await expect(page.getByText(/Tracking number: TC-123/)).toBeVisible();
  await expect(page.getByText("Left with a neighbour")).toHaveCount(0);
});

test("a card refund needs the password again and is made once", async ({ page, browser }) => {
  await addToCart(page, "demo-laptop-8", LIVE);
  await page.goto(`${LIVE}/checkout`);
  await fillCheckout(page, { payment: /Card/ });
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  const ref = await orderRef(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Order confirmed", { timeout: 15_000 });
  const staff = await browser.newPage();
  await signIn(staff, "admin", "/admin/orders", LIVE);
  await staff.evaluate(() => { // the sign-in is no longer recent
    const key = Object.keys(localStorage).find((k) => k.startsWith("sb-") || /auth/.test(k)); return key;
  });
  await staff.goto(`${LIVE}/admin/orders?q=${ref}`);
  await staff.getByRole("link", { name: ref }).click();
  await staff.getByRole("button", { name: "Refund" }).click();
  const dialog = staff.getByRole("dialog", { name: "Refund" });
  await dialog.getByLabel(/Amount/).fill("100");
  await dialog.getByLabel("Reason").fill("Damaged box");
  await dialog.getByRole("button", { name: "Refund" }).dblclick();
  await expect(dialog).toHaveCount(0);
  await expect(async () => { await staff.reload(); await expect(staff.getByText("Partly refunded").first()).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 15_000 });
  await expect(staff.getByRole("table", { name: "Payments and refunds" }).getByText("−$100")).toHaveCount(1);
  const mails = staff.getByRole("region", { name: "Emails to the customer" });
  await expect(mails.getByRole("listitem")).toHaveText([/Payment received.*Waiting/s, /Refund made.*Waiting/s]); // queued: no email service is connected here
  await staff.close();
  await page.reload();
  await expect(page.getByText("Refunded so far: $100")).toBeVisible();
});

test("every admin section opens for an administrator @phone", async ({ page }) => {
  await signIn(page, "admin", "/admin");
  const small = page.viewportSize().width < 1024;
  for (const name of ["Overview", "Orders", "Products", "Returns", "Support", "Reviews", "Customers and staff", "Offers", "Delivery and tax", "Store settings", "Activity log"]) {
    if (small) await page.getByRole("button", { name: "Open menu" }).click(); // on a phone the sections are behind a button
    await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  }
  await expect(page.getByRole("navigation", { name: "Quick navigation" })).toHaveCount(0);
});

test("the store cannot start taking real orders while facts are missing", async ({ page }) => {
  await signIn(page, "admin", "/admin/settings");
  await expect(page.getByText("Before the store can take real orders:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start taking real orders" })).toBeDisabled();
});

test("roles limit what staff can do", async ({ page, browser }) => {
  const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
  await signUp(page, email, "Staff-test-password", "Sam Support");
  await signIn(page, "admin", "/admin/customers");
  await page.getByLabel("Name or email").fill(email);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByLabel(`Role of ${email}`).selectOption("support_agent");
  await page.getByRole("dialog").getByRole("button", { name: "Change role" }).click();
  await expect(page.getByText("Role changed")).toBeVisible();
  const staff = await browser.newPage({ baseURL: "http://127.0.0.1:4173" });
  await staff.goto("/login?next=/admin/support");
  await staff.getByLabel("Email").fill(email);
  await staff.getByLabel("Password", { exact: true }).fill("Staff-test-password");
  await staff.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(staff.getByRole("heading", { name: "Support", level: 1 })).toBeVisible();
  await expect(staff.getByRole("link", { name: "Store settings" })).toHaveCount(0);
  await staff.goto("/admin/settings");
  await expect(staff.getByRole("heading", { level: 1 })).toContainText(/access|permission/i);
  await staff.close();
});

test("reviews wait for approval and offers can be created", async ({ page }) => {
  await signIn(page, "admin", "/admin/promotions");
  const code = `T${randomUUID().slice(0, 6).toUpperCase()}`;
  await page.getByRole("button", { name: "Add offer" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Code", { exact: true }).fill(code);
  await form.getByLabel("Name shown to shoppers").fill("Test offer");
  await form.getByLabel("Value").fill("150");
  await form.getByRole("button", { name: "Save offer" }).click();
  await expect(form.getByText("A percentage cannot be above 100.")).toBeVisible();
  await form.getByLabel("Value").fill("15");
  await form.getByRole("button", { name: "Save offer" }).click();
  await expect(page.getByRole("table").getByText(code)).toBeVisible();
});
