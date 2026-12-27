import { addToCart, expect, fillCheckout, LIVE, orderRef, test } from "./helpers.mjs";

async function toPayment(page, slug) {
  await addToCart(page, slug, LIVE);
  await page.goto(`${LIVE}/checkout`);
  await fillCheckout(page, { payment: /Card/ });
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page.getByRole("heading", { name: "Test payment page" })).toBeVisible();
}
test("an order is confirmed only after the provider's signed message @phone", async ({ page }) => {
  await toPayment(page, "demo-phone-7");
  await page.getByRole("button", { name: "Pay" }).click();
  await orderRef(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Order confirmed", { timeout: 15_000 });
  await expect(page.getByText("Your payment was received.", { exact: false })).toBeVisible();
});
test("a failed payment never shows a paid order", async ({ page }) => {
  await toPayment(page, "demo-phone-8");
  await page.getByRole("button", { name: "Fail" }).click();
  await orderRef(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your payment did not go through", { timeout: 15_000 });
});
test("leaving the payment page keeps the order open to pay later", async ({ page }) => {
  await toPayment(page, "demo-phone-9");
  await page.getByRole("button", { name: "Cancel" }).click();
  const ref = await orderRef(page);
  await expect(page.getByText("You left the payment page. You have not been charged.")).toBeVisible();
  await page.getByRole("button", { name: /^Pay \$/ }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  expect(await orderRef(page)).toBe(ref);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Order confirmed", { timeout: 15_000 });
});
test("coming back from the payment page proves nothing by itself", async ({ page }) => {
  await toPayment(page, "demo-laptop-9");
  await page.getByRole("button", { name: "Cancel" }).click();
  const ref = await orderRef(page);
  await page.goto(`${LIVE}/order/${ref}?payment=return`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your payment is being confirmed");
  await expect(page.getByText("Order confirmed")).toHaveCount(0);
});
