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
// Chrome 159 gives the page a new frame id when it leaves about:blank, and Lighthouse 13.9 then cannot find the start of
// the visit. Starting on a small file of the same site, with that behaviour off, keeps the id. Caches are still cleared.
const open = () => launch({ startingUrl: "http://127.0.0.1:4173/robots.txt", chromeFlags: ["--headless=new", "--no-sandbox", "--disable-features=RenderDocument"] });
let failed = false; const rows = [];
for (const [name, path] of Object.entries(PAGES).filter(([n]) => !only.length || only.includes(n))) {
  let lhr;
  for (let attempt = 1; attempt <= 3; attempt++) { // Chrome sometimes records no paint for a page. That is a failed measurement, not a score.
    const chrome = await open();
    ({ lhr } = await lighthouse(`http://127.0.0.1:4173${path}`, { port: chrome.port, output: "json", logLevel: "error", skipAboutBlank: true }, desktop ? desktopConfig : undefined));
    await chrome.kill();
    const problem = lhr.runtimeError?.message ?? lhr.audits["largest-contentful-paint"].errorMessage;
    if (!problem) break;
    if (attempt === 3) console.log(`${name} could not be measured: ${problem.slice(0, 160)}`);
  }
  const score = Object.fromEntries(Object.entries(lhr.categories).map(([k, c]) => [k, Math.round(c.score * 100)]));
  if (lhr.audits["largest-contentful-paint"].errorMessage) { failed = true; rows.push({ page: name, performance: "not measured" }); continue; }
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
process.exit(failed ? 1 : 0);
