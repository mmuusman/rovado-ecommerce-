import AxeBuilder from "@axe-core/playwright";
import { addToCart, expect, signIn, test } from "./helpers.mjs";

const PUBLIC = ["/", "/category/laptops", "/search?q=demo", "/search?q=zzzzqqq", "/product/test-phone-pro-256gb", "/cart", "/wishlist", "/compare", "/deals", "/categories", "/track", "/login", "/register", "/forgot-password", "/about", "/contact", "/help", "/shipping", "/returns", "/warranty", "/payments", "/privacy", "/terms", "/cookies", "/accessibility", "/no-such-page"];
const ACCOUNT = ["/account", "/account/profile", "/account/addresses", "/account/security", "/account/privacy"];
const ADMIN = ["/admin", "/admin/orders", "/admin/orders/1", "/admin/products", "/admin/products/1", "/admin/returns", "/admin/support", "/admin/reviews", "/admin/customers", "/admin/promotions", "/admin/delivery", "/admin/settings", "/admin/audit"];

const settled = async (page) => { await expect(page.locator("h1").first()).toBeVisible(); await page.waitForLoadState("networkidle"); };
/** The dark theme changes only colours, so that pass repeats only the contrast rules. */
async function audit(page, path, theme) {
  await page.goto(path);
  await settled(page);
  const axe = new AxeBuilder({ page });
  const { violations } = await (theme === "dark" ? axe.withRules(["color-contrast", "link-in-text-block"]) : axe.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])).analyze();
  return violations.map((v) => `${path}: ${v.id} (${v.impact}) ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
}
/** Small groups keep each test short and let them run side by side. */
const groups = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const label = (g) => `${g[0]} to ${g.at(-1)}`;
for (const theme of ["light", "dark"]) {
  const phone = theme === "light" ? " @phone" : ""; // phones have their own navigation, so the full audit runs there too
  const inTheme = (page) => page.addInitScript((t) => localStorage.setItem("rovado.theme", t), theme);
  for (const g of groups(PUBLIC, 7)) test(`axe finds nothing to fix, ${theme}: ${label(g)}${phone}`, async ({ page }) => {
    await inTheme(page);
    const found = [];
    for (const p of g) found.push(...(await audit(page, p, theme)));
    expect(found).toEqual([]);
  });
  test(`axe finds nothing to fix, ${theme}: a filled cart and checkout${phone}`, async ({ page }) => {
    await inTheme(page);
    await addToCart(page, "demo-phone-1");
    expect([...(await audit(page, "/cart", theme)), ...(await audit(page, "/checkout", theme))]).toEqual([]);
  });
  for (const g of groups([...ACCOUNT, ...ADMIN], 6)) test(`axe finds nothing to fix, ${theme}: ${label(g)}${phone}`, async ({ page }) => {
    await inTheme(page);
    await signIn(page, "admin");
    const found = [];
    for (const p of g) found.push(...(await audit(page, p, theme)));
    expect(found).toEqual([]);
  });
}

const WIDTHS = [320, 360, 375, 390, 430, 480, 600, 768, 820, 1024, 1280, 1440, 1920]; // 320 is also a 1280-pixel window at 400% zoom
async function overflow(page, paths) {
  const found = [];
  for (const p of paths) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(p);
    await settled(page);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const wide = await page.evaluate(() => {
        const w = document.documentElement.clientWidth;
        return document.documentElement.scrollWidth <= w ? null : [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > w + 1).slice(-1).map((e) => `${e.tagName}.${e.className}`.slice(0, 90))[0] ?? "unknown";
      });
      if (wide) found.push(`${p} at ${width}: ${wide}`);
    }
    // Text at twice its size, without zooming the page: nothing may scroll sideways or be cut off inside a control.
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const cut = await page.evaluate(async () => {
        const root = document.documentElement; root.style.fontSize = "200%"; await new Promise((r) => setTimeout(r, 60));
        const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden"; };
        const out = [...document.querySelectorAll("button, a, label, h1, h2, th")].filter((e) => seen(e) && getComputedStyle(e).overflowX !== "visible" && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).textOverflow !== "ellipsis").map((e) => `cut: ${e.textContent.slice(0, 40)}`);
        if (root.scrollWidth > root.clientWidth) out.push(`scrolls sideways: ${[...document.querySelectorAll("body *")].filter((e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return false; return e.getBoundingClientRect().right > root.clientWidth + 1 && ![...e.children].some((c) => c.getBoundingClientRect().right > root.clientWidth + 1); }).slice(0, 2).map((e) => `${e.tagName} "${e.textContent.trim().slice(0, 30)}" ${e.getAttribute("class")}`.slice(0, 130)).join(" | ")}`);
        root.style.fontSize = ""; return out;
      });
      found.push(...cut.map((c) => `${p} at ${width} with double-size text: ${c}`));
    }
  }
  return found;
}
for (const g of groups(PUBLIC, 4)) test(`nothing scrolls sideways from 320 to 1920 pixels: ${label(g)}`, async ({ page }) => {
  await addToCart(page, "demo-phone-1");
  expect(await overflow(page, [...g, ...(g[0] === "/" ? ["/checkout"] : [])])).toEqual([]);
});
for (const g of groups([...ACCOUNT, ...ADMIN], 4)) test(`nothing scrolls sideways from 320 to 1920 pixels: ${label(g)}`, async ({ page }) => {
  await signIn(page, "admin");
  expect(await overflow(page, g)).toEqual([]);
});

test("touch targets are large enough and the bottom bar hides nothing @phone", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await addToCart(page, "demo-phone-1");
  const small = [];
  for (const p of ["/", "/category/laptops", "/product/demo-phone-1", "/cart", "/checkout"]) {
    await page.goto(p);
    await settled(page);
    small.push(...(await page.evaluate((path) => [...document.querySelectorAll("button, a[href], input, select")].filter((e) => {
      const r = e.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(e).visibility === "hidden") return false;
      if (e.tagName === "A" && getComputedStyle(e).display === "inline") return false; // links inside sentences are exempt
      if (e.closest("label") || r.right < 0 || r.bottom < 0) return false;
      return r.width < 24 || r.height < 24;
    }).map((e) => `${path} ${e.tagName} ${(e.getAttribute("aria-label") ?? e.textContent).slice(0, 40)}`), p)));
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const covered = await page.evaluate(() => { const nav = document.querySelector('nav[aria-label="Quick navigation"]')?.getBoundingClientRect(); const foot = document.querySelector("footer")?.getBoundingClientRect(); return nav && foot ? foot.bottom > nav.top + 1 : false; });
    expect(covered, `${p}: footer is behind the bottom bar`).toBe(false);
  }
  expect(small).toEqual([]);
});

test("the shop can be used with a keyboard only", async ({ page, browserName }) => {
  await page.goto("/");
  // Safari's Tab key skips links unless a setting is on. Its Windows engine has no such setting, so there the link is focused directly.
  if (browserName === "webkit") await page.getByRole("link", { name: "Skip to content" }).focus();
  else await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
  await page.goto("/product/demo-phone-2");
  const add = page.getByRole("button", { name: "Add to cart" }).first();
  for (let i = 0; i < 60 && !(await add.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(add).toBeFocused();
  const outline = await add.evaluate((e) => { const s = getComputedStyle(e); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; });
  expect(outline, "focus is visible").toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Added to your cart").first()).toBeVisible();
});

test("pages respect reduced motion and keep their place on Back", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/category/laptops");
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.getByRole("link", { name: /Demo Laptop/ }).nth(4).click();
  await expect(page).toHaveURL(/\/product\//);
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(5);
  await page.goBack();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
});

test("high-contrast mode keeps buttons, choices and focus visible", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await addToCart(page, "demo-phone-1");
  const flat = [];
  for (const p of ["/", "/category/laptops", "/product/demo-phone-1", "/cart", "/checkout", "/login"]) {
    await page.goto(p);
    await settled(page);
    flat.push(...(await page.evaluate((path) => [...document.querySelectorAll("button, input:not([type=hidden]), select, textarea, a[class*='bg-']")].filter((e) => {
      const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
      if (r.width < 2 || r.height < 2 || s.visibility === "hidden" || /checkbox|radio|range/.test(e.type)) return false;
      const edge = ["Top", "Bottom"].some((k) => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== "none");
      return !edge && !e.querySelector("svg, img") && !/underline/.test(s.textDecorationLine);
    }).map((e) => `${path} ${e.tagName} ${(e.getAttribute("aria-label") ?? e.textContent).trim().slice(0, 40)}`), p)));
  }
  expect(flat).toEqual([]);
  await page.goto("/product/demo-phone-1");
  const add = page.getByRole("button", { name: "Add to cart" }).first();
  await add.focus();
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
  expect(await add.evaluate((e) => { const s = getComputedStyle(e); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; })).toBe(true);
});

test("the shop keeps working when the assistant cannot be downloaded", async ({ page }) => {
  let refused = 0;
  await page.route(/\/assets\/Assistant-[\w-]+\.js/, (r) => { refused++; return r.abort(); });
  await addToCart(page, "demo-phone-1");
  await expect.poll(() => refused).toBeGreaterThan(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Demo Phone 1/);
  await page.goto("/checkout");
  await expect(page.getByRole("heading", { name: "Checkout", level: 1 })).toBeVisible();
});

test("search engines get real pages, one address per page and true error codes", async ({ request }) => {
  const get = async (p) => { const r = await request.get(p, { maxRedirects: 0 }); return { status: r.status(), headers: r.headers(), text: await r.text() }; };
  const map = (await get("/sitemap.xml")).text;
  const urls = [...map.matchAll(/<loc>([^<]+)/g)].map((m) => new URL(m[1]).pathname);
  expect(urls.length).toBeGreaterThan(20);
  const titles = new Map();
  for (const u of urls) {
    const r = await get(u);
    expect(r.status, u).toBe(200);
    const title = /<title>([^<]+)/.exec(r.text)[1];
    expect(titles.get(title), `${u} repeats the title of another page`).toBeUndefined();
    titles.set(title, u);
    expect(r.text, u).toMatch(/<meta data-seo name="description" content="[^"]{20,}"|<meta data-seo name="description" content="[^"]+"/);
    expect(r.text, u).toContain(`<link data-seo rel="canonical" href="http://127.0.0.1:4173${u === "/" ? "/" : u}"`);
    expect((r.text.match(/<h1/g) ?? []).length, `${u} headings`).toBe(1);
    expect(r.text, u).not.toContain('content="noindex"');
  }
  expect((await get("/no-such-page")).status).toBe(404);
  expect((await get("/cellphones")).headers.location).toBe("/category/cellphones");
  for (const p of ["/cart", "/login", "/admin", "/account", "/search?q=x"]) expect((await get(p)).text, p).toContain('content="noindex"');
  const h = (await get("/")).headers;
  expect(h["content-security-policy"]).toContain("script-src 'self'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["content-encoding"] ?? "gzip").toBe("gzip");
});
