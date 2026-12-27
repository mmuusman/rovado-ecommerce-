// Turns the built app into real HTML pages, so shoppers see content at once and crawlers can read it.
// Also writes the sitemap, robots.txt, the 404 page and an empty shell for private pages.
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadEnv } from "vite";

Object.assign(process.env, { ...loadEnv("production", process.cwd(), ""), ...process.env });
const dist = path.resolve("dist");
const { render, loadStorefront, loadProducts, jsonForHtml, SITE_URL } = await import(
  pathToFileURL(path.resolve(".ssr/entry-server.js")).href
);
const template = await fs.readFile(path.join(dist, "index.html"), "utf8");
const INFO = [
  "/about",
  "/contact",
  "/help",
  "/shipping",
  "/returns",
  "/warranty",
  "/payments",
  "/privacy",
  "/terms",
  "/cookies",
  "/accessibility",
  "/track",
];

let store = null,
  products = [];
try {
  store = await loadStorefront();
  products = await loadProducts();
} catch (e) {
  // Stopping here keeps the previous release online instead of publishing a shop that cannot load its catalogue.
  if (!process.env.ALLOW_OFFLINE_BUILD) {
    console.error(
      `\nThe store database did not answer as this version expects (${e.message}).\nApply the migrations in supabase/migrations first, and check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.\nTo build without catalogue pages, set ALLOW_OFFLINE_BUILD=1.\n`,
    );
    process.exit(1);
  }
  console.warn("Building without the catalogue: product and category pages will be rendered in the browser.");
}
const put = async (file, html) => {
  const to = path.join(dist, file);
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.writeFile(to, html);
};
const fill = (page, route) =>
  template
    .replace("<!--head-->", () => page.head)
    .replace(
      '<div id="root"><!--app--></div>',
      () => `<div id="root"${route ? ` data-path="${route}"` : ""}>${page.html}</div>`,
    )
    .replace("<!--data-->", () =>
      page.data ? `<script type="application/json" id="rovado-data">${page.data}</script>` : "",
    );

const routes = [
  "/",
  ...INFO,
  ...(store
    ? [
        "/categories",
        "/deals",
        ...store.categories.map((c) => `/category/${c.slug}`),
        ...products.map((p) => `/product/${p.slug}`),
      ]
    : []),
];
const indexed = [];
for (const route of routes) {
  const page = await render(route, store);
  if (route !== "/" && page.title.startsWith("Product not found")) throw new Error(`${route} rendered as missing`);
  await put(route === "/" ? "index.html" : `${route.slice(1)}.html`, fill(page, route));
  if (!page.noindex) indexed.push(route);
}
await put(
  "404.html",
  fill({ ...(await render("/404", store)), data: jsonForHtml(store ? { storefront: store } : {}) }, null),
);
// Carts, accounts, search and admin share this shell. It is never indexed.
await put(
  "app.html",
  fill(
    {
      html: '<p role="status" style="position:absolute;left:-999px">Loading</p>',
      head: '<title>ROVADO</title>\n    <meta data-seo name="robots" content="noindex" />',
      data: store ? jsonForHtml({ storefront: store }) : "",
    },
    null,
  ),
);
const today = new Date().toISOString().slice(0, 10);
await put(
  "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexed.map((r) => `  <url><loc>${SITE_URL}${r === "/" ? "/" : r}</loc><lastmod>${today}</lastmod></url>`).join("\n")}\n</urlset>\n`,
);
await put(
  "robots.txt",
  `User-agent: *\nDisallow: /admin\nDisallow: /account\nDisallow: /checkout\nDisallow: /order/\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
);
console.log(`Wrote ${routes.length} pages (${products.length} products), ${indexed.length} in the sitemap.`);
process.exit(0);
