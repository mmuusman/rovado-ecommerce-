import { addToCart, db, expect, fillCheckout, orderRef, test } from "./helpers.mjs";

test("a guest finds a product, orders it and can return to the order @phone", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Shop laptops" }).click();
  await expect(page).toHaveURL(/\/category\/laptops$/);
  await page.getByRole("link", { name: /Demo Laptop 5/ }).first().click();
  await expect(page.getByRole("heading", { name: "Demo Laptop 5", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await expect(page.getByText("Added to your cart").first()).toBeVisible();
  await page.goto("/cart");
  await page.getByRole("link", { name: "Go to checkout" }).click();
  await fillCheckout(page);
  await page.getByRole("button", { name: /Place demonstration order/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Demonstration order received");
  await expect(page.getByText("Nothing has been charged and nothing will be delivered.")).toBeVisible();
  await expect(page.getByText("Not charged", { exact: true })).toBeVisible();
  const link = page.url();
  expect(link).toContain("#t=");
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto("/");
  await page.goto(link);
  await expect(page.getByText("Demo Laptop 5")).toBeVisible();
});

test("search suggests products, tolerates typing mistakes and explains empty results @phone", async ({ page }) => {
  await page.goto("/");
  const box = page.getByRole("combobox", { name: /Search products/ });
  await box.fill("demo pho");
  await expect(page.getByRole("option").first()).toBeVisible();
  await box.press("ArrowDown");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/product\//);
  await page.goto("/search?q=lenvo");
  await expect(page.getByRole("main").getByRole("link", { name: /Demo Laptop/ }).first()).toBeVisible();
  await page.goto("/search?q=zzzzqqq");
  await expect(page.getByText("Nothing matches “zzzzqqq”")).toBeVisible();
});

test("filters and sorting live in the address, so Back and sharing work", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 }); // the filters stand beside the list; phones have a sheet, tested below
  await page.goto("/category/cellphones");
  await page.getByRole("checkbox", { name: /Samsung/ }).check();
  await expect(page).toHaveURL(/brand=Samsung/);
  await expect(page.getByRole("link", { name: /Demo Phone 2/ })).toHaveCount(0);
  await page.getByLabel("Sort by").selectOption("price_desc");
  await expect(page).toHaveURL(/sort=price_desc/);
  const shared = page.url();
  await page.goBack();
  await expect(page).not.toHaveURL(/sort=/);
  await page.goto(shared);
  await expect(page.getByRole("checkbox", { name: /Samsung/ })).toBeChecked();
  await expect(page.getByLabel("Sort by")).toHaveValue("price_desc");
  await page.getByRole("main").getByRole("button", { name: "Clear all" }).first().click();
  await expect(page).not.toHaveURL(/brand=/);
});

test("filters open in a sheet on phones and close with Escape @phone", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await page.goto("/category/cellphones");
  const opener = page.getByRole("button", { name: /^Filters/ });
  await opener.click();
  await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "In stock only" }).check();
  await page.getByRole("button", { name: /^Show/ }).click();
  await expect(page).toHaveURL(/stock=1/);
});

test("the cart changes quantity, removes with undo, applies offers and survives a reload @phone", async ({ page }) => {
  await addToCart(page, "demo-phone-1");
  await page.goto("/cart");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Increase quantity" }).click();
  await expect(main.getByText("$740").first()).toBeVisible();
  await page.reload();
  await expect(main.getByText("$740").first()).toBeVisible();
  await main.getByLabel("Offer code").fill("nope99");
  await main.getByRole("button", { name: "Apply" }).click();
  await expect(main.getByText(/not valid|cannot be used|not recognised/i)).toBeVisible();
  await main.getByLabel("Offer code").fill("demo10");
  await main.getByRole("button", { name: "Apply" }).click();
  await expect(main.getByText("DEMO10 applied")).toBeVisible();
  await expect(main.getByText("−$74", { exact: false }).first()).toBeVisible();
  await main.getByRole("button", { name: /^Remove Demo Phone 1/ }).click();
  await expect(main.getByText("Your cart is empty")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(main.getByRole("link", { name: "Demo Phone 1" }).first()).toBeVisible();
});

test("applying an offer code in checkout does not place the order", async ({ page }) => {
  await addToCart(page, "demo-phone-2");
  await page.goto("/checkout");
  await fillCheckout(page);
  await page.getByLabel("Offer code").fill("DEMO10");
  await page.getByLabel("Offer code").press("Enter");
  await expect(page.getByText("DEMO10 applied")).toBeVisible();
  await expect(page).toHaveURL(/\/checkout$/);
});

test("pressing the order button twice, or retrying after a lost answer, creates one order", async ({ page }) => {
  await addToCart(page, "demo-phone-3");
  await page.goto("/checkout");
  const email = await fillCheckout(page);
  const sent = [];
  let drop = true;
  await page.route("**/rpc/place_order", async (route) => {
    sent.push(route.request().postDataJSON().p_idempotency_key);
    if (!drop) return route.continue();
    drop = false;
    await route.fetch(); // the server accepts the order, but the shopper never hears back
    await route.abort();
  });
  await page.getByRole("button", { name: /Place demonstration order/ }).click();
  await expect(page.getByText(/You will not be charged or ordered twice/)).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await page.getByRole("button", { name: /Place demonstration order/ }).dblclick();
  const ref = await orderRef(page);
  expect(new Set(sent).size).toBe(1);
  expect((await db(page, "track_order", { p_ref: ref, p_email: email })).ok()).toBe(true);
});

test("checkout explains every problem and keeps what was typed @phone", async ({ page }) => {
  await addToCart(page, "demo-phone-4");
  await page.goto("/checkout");
  await page.getByLabel("Full name").fill("Kept Name");
  await page.getByLabel("Email").fill("wrong");
  await page.getByRole("button", { name: /Place demonstration order/ }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByLabel("Email")).toBeFocused();
  await page.reload();
  await expect(page.getByLabel("Full name")).toHaveValue("Kept Name");
});

test("losing the connection never looks like a purchase @phone", async ({ page, context }) => {
  await addToCart(page, "demo-phone-5");
  await page.goto("/checkout");
  await fillCheckout(page);
  await context.setOffline(true);
  await expect(page.getByText(/You are offline/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Place demonstration order/ })).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: /Place demonstration order/ })).toBeEnabled();
  await page.getByRole("button", { name: /Place demonstration order/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Demonstration order received");
});

test("the wishlist and comparison work without an account @phone", async ({ page }) => {
  await page.goto("/category/laptops");
  await page.getByRole("button", { name: /^Save Demo Laptop 1 to/ }).click();
  await page.getByRole("button", { name: "Compare Demo Laptop 1" }).click();
  await page.getByRole("button", { name: "Compare Demo Laptop 3" }).click();
  await page.goto("/compare");
  await expect(page.getByRole("table")).toContainText("Demo Laptop 3");
  await page.getByLabel("Show only differences").check();
  await expect(page.getByRole("table")).toBeVisible();
  await page.goto("/wishlist");
  await expect(page.getByRole("main").getByRole("link", { name: "Demo Laptop 1" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("main").getByRole("link", { name: "Demo Laptop 1" })).toBeVisible();
});

test("a guest tracks an order with its number and email, and nobody else can", async ({ page }) => {
  await addToCart(page, "demo-laptop-2");
  await page.goto("/checkout");
  const email = await fillCheckout(page);
  await page.getByRole("button", { name: /Place demonstration order/ }).click();
  const ref = await orderRef(page);
  await page.goto("/track");
  await page.getByLabel("Order number").fill(ref);
  await page.getByLabel("Email").fill("someone@else.example");
  await page.getByRole("button", { name: "Track order" }).click();
  await expect(page.getByText(/No order matches/)).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Track order" }).click();
  await expect(page.getByRole("main").getByText(ref)).toBeVisible();
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(`/order/${ref}`);
  await expect(page.getByText("We could not open that order")).toBeVisible();
});

test("a guest can cancel an order that has not been prepared", async ({ page }) => {
  await addToCart(page, "demo-laptop-4");
  await page.goto("/checkout");
  await fillCheckout(page);
  await page.getByRole("button", { name: /Place demonstration order/ }).click();
  await orderRef(page);
  await page.getByRole("button", { name: "Cancel order" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This order was cancelled");
});

test("a failed request offers a retry that works", async ({ page }) => {
  let broken = true;
  await page.route("**/rpc/search_catalog", (r) => (broken ? r.abort() : r.continue()));
  await page.goto("/search?q=demo");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("We could not reach ROVADO");
  broken = false;
  await page.getByRole("main").getByRole("button", { name: /Try again/ }).click();
  await expect(page.getByRole("link", { name: /Demo/ }).first()).toBeVisible();
});

test("a support message is received with a reference", async ({ page }) => {
  await page.goto("/contact");
  await page.getByLabel(/Name/i).first().fill("Grace Guest");
  await page.getByLabel("Email").fill("grace@example.com");
  await page.getByLabel(/Message/i).fill("Is this phone available in blue? Thank you.");
  await page.getByRole("button", { name: /Send/ }).click();
  await expect(page.getByRole("main")).toContainText(/reference/i);
});

test("cookies are not needed: declining the count sends nothing", async ({ page }) => {
  const events = [];
  page.on("request", (r) => { if (r.url().includes("track_event")) events.push(r.url()); });
  await page.goto("/product/demo-phone-1");
  await page.getByRole("button", { name: "No thanks" }).click();
  await page.goto("/product/demo-phone-2");
  await expect(page.getByRole("button", { name: "Add to cart" }).first()).toBeEnabled();
  await page.waitForTimeout(500);
  expect(events).toEqual([]);
  await expect(page.getByRole("button", { name: "No thanks" })).toHaveCount(0);
});
