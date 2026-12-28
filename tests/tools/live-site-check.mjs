// node tests/tools/live-site-check.mjs
// Downloads the site customers are using right now and drives it in a real browser against a local copy of the database,
// first as the database is today and then with only the security migration. The hosted database is never contacted:
// the site's database address is replaced and the browser refuses every connection that leaves this computer.
import fs from "node:fs";
import http from "node:http";
import { chromium } from "@playwright/test";
import { ANON_KEY, startApi } from "../harness/api.mjs";
import { buildDatabase, startCluster, withClient } from "../harness/db.mjs";

const SITE = "https://rovado.vercel.app";
const text = async (p) => { const r = await fetch(SITE + p); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.text(); };
const index = await text("/");
const assets = Object.fromEntries(await Promise.all([...index.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(async ([, p]) => [p, await text(p)])));
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const flows = {
  "Home page lists products": async ({ page, go }) => { await go("/"); await page.getByText("Test Phone Pro 256GB").first().waitFor(); },
  "Product page opens": async ({ page, go }) => { await go("/product/1"); await page.getByRole("button", { name: /add to cart/i }).first().waitFor(); },
  "Contact form is saved": async ({ page, go, db }) => {
    await go("/contact"); await page.fill('[name=firstName]', "Ann"); await page.fill('[name=lastName]', "Lee"); await page.fill('main [name=email], form [name=email]', "ann@rovado.test"); await page.fill('[name=message]', "A question about delivery");
    if (await page.locator('[name=subject]').count()) await page.fill('[name=subject]', "Hello");
    await page.locator('form:has([name=message]) [type=submit]').click(); await page.getByText(/message has been sent/i).waitFor();
    return `${(await db("select 1 from public.contacts where email='ann@rovado.test'")).length} saved`;
  },
  "Visitor must sign in to check out": async ({ page, go }) => { await go("/checkout"); await page.waitForURL(/\/login/); },
  "New customer registers": async ({ page, go, db }) => {
    await go("/register"); await page.getByPlaceholder("Jhon Deo").fill("Nia New"); await page.getByPlaceholder("Example@gmail.com").first().fill("nia@rovado.test"); await page.getByPlaceholder(/min\. 6/).fill("Test-Nia-Passw0rd"); await page.getByPlaceholder("Re-enter password").fill("Test-Nia-Passw0rd");
    const box = page.locator('form input[type=checkbox]'); if (await box.count()) await box.first().check();
    await page.locator('form:has([placeholder="Re-enter password"]) [type=submit]').click();
    for (let i = 0; i < 40; i++) { const [r] = await db("select role, full_name from public.profiles where email='nia@rovado.test'"); if (r) return `${r.full_name}, ${r.role}`; await page.waitForTimeout(150); }
    throw new Error("no account");
  },
  "Customer signs in and sees only their own orders": async ({ page, go, login }) => { await login("casey@rovado.test", "Test-Casey-Passw0rd"); await go("/profile/orders"); await page.getByText("Test Phone Pro 256GB").first().waitFor(); if (await page.getByText("Test Phone Mini 128GB").count()) throw new Error("someone else's order is visible"); },
  "Card order (simulated payment)": async (x) => checkout(x, "card"),
  "Cash on delivery order": async (x) => checkout(x, "cod"),
  "Ordering more than is in stock is refused": async ({ page, go, db }) => {
    await page.evaluate(() => localStorage.setItem("rovado.cart.v1", JSON.stringify([{ id: 4, title: "Test Laptop Air", price: 120, qty: 5 }]))); await go("/checkout");
    await page.getByRole("button", { name: /auto-fill/i }).click(); await page.getByRole("button", { name: /^pay \$/i }).click(); await page.getByText(/sufficient quantity/i).first().waitFor();
    return `stock still ${(await db("select stock_quantity q from public.products where id=4"))[0].q}`;
  },
  "Customer writes a review": async ({ page, go, db }) => {
    await go("/product/2"); await page.getByRole("button", { name: "Reviews", exact: true }).click();
    await page.getByPlaceholder(/share your experience/i).fill("Works well for me."); await page.locator('form:has([placeholder*="Share your experience"]) [type=submit]').click(); await page.getByText("Works well for me.").first().waitFor();
    return `email published: ${(await db("select user_email from public.reviews where product_id=2"))[0].user_email ? "yes" : "no"}`;
  },
  "Customer saves an address": async ({ page, go, db }) => { await go("/profile/address"); await page.getByRole("button", { name: /add address/i }).first().click(); await page.getByPlaceholder("e.g. John Doe").fill("Casey Customer"); await page.getByPlaceholder("e.g. +1 206-555-0199").fill("+1 555 010 0000"); await page.getByPlaceholder(/House \/ Street/).fill("1 Test Street"); await page.getByPlaceholder("e.g. Seattle").fill("Seattle"); await page.getByPlaceholder("e.g. Washington").fill("Washington"); await page.getByPlaceholder("e.g. 98101").fill("98101"); await page.locator('form:has([placeholder="e.g. 98101"]) [type=submit]').click(); for (let i = 0; i < 40; i++) { if ((await db("select 1 from public.addresses")).length) return "saved"; await page.waitForTimeout(100); } throw new Error("not saved"); },
  "Customer uploads a profile picture": async ({ page, go, db }) => { await go("/profile"); await page.locator("input[type=file]").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png }); await page.getByText(/photo updated/i).waitFor(); return `${(await db("select avatar_url from public.profiles where email='casey@rovado.test'"))[0].avatar_url ? "saved" : "missing"}`; },
  "Staff sign in and see every order": async ({ page, go, login, db }) => { await login("admin@rovado.test", "Test-Admin-Passw0rd"); await go("/admin/orders"); await page.getByRole("heading", { name: "Orders" }).waitFor(); await page.getByText("robin@rovado.test").first().waitFor(); return `${(await db("select 1 from public.orders")).length} orders`; },
  "Staff dashboard loads": async ({ page, go }) => { await go("/admin"); await page.getByRole("heading", { name: "Dashboard" }).waitFor(); await page.getByText(/4/).first().waitFor(); await go("/admin/orders"); await page.getByText("robin@rovado.test").first().waitFor(); },
  "Staff change an order's status": async ({ page, db }) => { await page.locator("div.rounded-xl", { hasText: "Order #2" }).locator("select").selectOption("shipped"); for (let i = 0; i < 40; i++) { if ((await db("select status from public.orders where id=2"))[0].status === "shipped") return "shipped"; await page.waitForTimeout(100); } throw new Error("not changed"); },
  "Staff edit a product": async ({ page, go, db }) => { await go("/admin/products"); const row = page.locator("tr", { hasText: "Test Laptop 16" }).first(); await row.locator("button").first().click(); await page.locator('form [name=price]').fill("2100"); await page.locator("form [type=submit]").last().click(); for (let i = 0; i < 40; i++) { if (Number((await db("select price from public.products where id=3"))[0].price) === 2100) return "price saved"; await page.waitForTimeout(100); } throw new Error("not saved"); },
  "Staff see customers": async ({ page, go }) => { await go("/admin/users"); await page.getByText("casey@rovado.test").first().waitFor(); },
  "Staff press Delete user": async ({ page, db, dialogs }) => { const row = page.locator("tr", { hasText: "nia@rovado.test" }).first(); dialogs.length = 0; await row.locator("button").last().click(); await page.waitForTimeout(1500); const [r] = await db("select (select count(*) from public.profiles where email='nia@rovado.test')::int p, (select count(*) from auth.users where email='nia@rovado.test')::int l"); return `profile ${r.p ? "kept" : "deleted"}, login ${r.l ? "still works" : "deleted"}${dialogs.some((d) => /failed/i.test(d)) ? ", error shown" : ""}`; },
};
async function checkout({ page, go, db }, how) {
  const [{ q: stock }] = await db("select stock_quantity q from public.products where id=1");
  await page.evaluate(() => localStorage.removeItem("rovado.cart.v1")); await go("/product/1"); await page.getByRole("button", { name: /add to cart/i }).first().click(); await go("/checkout");
  await page.getByRole("button", { name: /auto-fill/i }).click();
  if (how === "cod") { await page.locator("input[name=payment]").nth(1).check(); await page.getByRole("button", { name: /^place order/i }).click(); await page.waitForURL(/profile\/orders/); }
  else { await page.getByRole("button", { name: /^pay \$/i }).click(); await page.getByText(/transaction saved/i).first().waitFor(); }
  const [o] = await db("select o.status, o.payment_status, o.total, (select email from auth.users u where u.id=o.user_id) email, (select stock_quantity from public.products where id=1) left_ from public.orders o order by id desc limit 1");
  if (o.email !== "casey@rovado.test") throw new Error("wrong owner");
  return `$${o.total}, ${o.status}, payment "${o.payment_status}", stock ${stock}→${o.left_}`;
}

const cluster = await startCluster(); const browser = await chromium.launch({ channel: "chrome" }); const results = {}; const outside = new Set();
async function run(label, until) {
  await buildDatabase(cluster, label, { until });
  const api = await startApi({ dbUrl: cluster.url(label) });
  const body = (p) => (assets[p] ?? index).replace(/https:\/\/[a-z]{20}\.supabase\.co/g, api.url).replace(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+|sb_publishable_[\w-]+/g, ANON_KEY);
  const web = http.createServer((req, res) => { const p = req.url.split("?")[0]; if (/\.(png|jpe?g|svg|webp|ico|webmanifest)$/.test(p)) { res.writeHead(404); return res.end(); } res.writeHead(200, { "Content-Type": p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : "text/html" }); res.end(body(p)); });
  await new Promise((r) => web.listen(0, "127.0.0.1", r)); const origin = `http://127.0.0.1:${web.address().port}`;
  const context = await browser.newContext(); const page = await context.newPage(); page.setDefaultTimeout(8000);
  await context.route((u) => u.hostname !== "127.0.0.1", (r) => { outside.add(new URL(r.request().url()).host); return r.abort(); });
  const dialogs = []; page.on("dialog", (d) => { dialogs.push(d.message()); d.accept(); });
  const db = (sql) => withClient(cluster.url(label), async (c) => (await c.query(sql)).rows);
  const go = (p) => page.goto(origin + p, { waitUntil: "domcontentloaded" }); // blocked outside content never finishes loading
  const login = async (email, password) => { await go("/"); await page.evaluate(() => localStorage.clear()); await go("/login"); await page.locator("input[type=email]").first().fill(email); await page.locator('input[type=password]').first().fill(password); await page.locator('form:has(input[type=password]) [type=submit]').click(); await page.waitForURL((u) => !u.pathname.includes("login")); };
  for (const [name, flow] of Object.entries(flows)) {
    try { (results[name] ??= {})[label] = `works${await flow({ page, go, login, db, dialogs }).then((d) => (d ? `: ${d}` : ""))}`; }
    catch (e) { (results[name] ??= {})[label] = `FAILS: ${e.message.split("\n")[0].slice(0, 160)}`; if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${label}-${name.replace(/\W+/g, "-")}.png` }); }
  }
  await context.close(); web.closeAllConnections(); web.close(); await api.stop();
}
try {
  await Promise.all([run("today", "20260923000000"), run("migrated", "20261228000100")]);
} finally { await browser.close(); await cluster.stop(); }
console.log(`Site version: ${Object.keys(assets).join(", ")}\n`);
for (const [name, r] of Object.entries(results)) console.log(`${name}\n    today:    ${r.today}\n    migrated: ${r.migrated}`);
console.log(`\nConnections refused to: ${[...outside].join(", ") || "none"}`);
const broken = Object.entries(results).filter(([, r]) => r.today.startsWith("works") && !r.migrated.startsWith("works"));
console.log(broken.length ? `BROKEN BY THE MIGRATION: ${broken.map(([n]) => n).join(", ")}` : "Nothing that works today stops working.");
process.exitCode = broken.length ? 1 : 0;
