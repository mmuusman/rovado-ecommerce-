// Measures the running local build (see harness/e2e-stack.mjs) with Lighthouse's default simulated slow phone.
// These are lab numbers from one machine. They are not field data from real visitors.
import fs from "node:fs";
import { launch } from "chrome-launcher";
import lighthouse, { desktopConfig } from "lighthouse";

const PAGES = { home: "/", category: "/category/laptops", product: "/product/demo-phone-1", search: "/search?q=demo", cart: "/cart", login: "/login" };
const PRIVATE = ["search", "cart", "login"]; // kept out of search engines on purpose, which Lighthouse counts against SEO
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const desktop = process.argv.includes("--desktop");
const LIMITS = { performance: 90, accessibility: 95, "best-practices": 95, seo: 95 };
const chrome = await launch({ chromeFlags: ["--headless=new", "--no-sandbox"] });
let failed = false; const rows = [];
for (const [name, path] of Object.entries(PAGES).filter(([n]) => !only.length || only.includes(n))) {
  const { lhr } = await lighthouse(`http://127.0.0.1:4173${path}`, { port: chrome.port, output: "json", logLevel: "error" }, desktop ? desktopConfig : undefined);
  const score = Object.fromEntries(Object.entries(lhr.categories).map(([k, c]) => [k, Math.round(c.score * 100)]));
  const v = (id) => lhr.audits[id].displayValue?.replace(/\s/g, " ");
  rows.push({ page: name, ...score, FCP: v("first-contentful-paint"), LCP: v("largest-contentful-paint"), TBT: v("total-blocking-time"), CLS: v("cumulative-layout-shift"), KB: Math.round(lhr.audits["total-byte-weight"].numericValue / 1024) });
  for (const [k, min] of Object.entries(LIMITS)) if ((score[k] ?? 100) < min && !(k === "seo" && PRIVATE.includes(name))) {
    failed = true;
    const low = lhr.categories[k].auditRefs.map((r) => lhr.audits[r.id]).filter((a) => a.score !== null && a.score < 0.9).map((a) => `${a.id}${a.displayValue ? ` (${a.displayValue})` : ""}`);
    console.log(`${name}: ${k} ${score[k]} is below ${min}: ${low.join(", ")}`);
  }
}
console.table(rows);
fs.mkdirSync(".lighthouse", { recursive: true });
fs.writeFileSync(`.lighthouse/${desktop ? "desktop" : "mobile"}${only.length ? `-${only.join("-")}` : ""}.json`, JSON.stringify({ at: new Date().toISOString(), rows }, null, 2));
await chrome.kill();
process.exit(failed ? 1 : 0);
