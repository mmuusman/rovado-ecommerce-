import { PassThrough } from "node:stream";
import { renderToPipeableStream } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import { App } from "./app/App";
import { catalogKey, collectionKey, fetchCatalog, fetchCollection, parseFilters } from "./lib/catalog";
import { rpc } from "./lib/api";
import { clearQueries, dehydrateQueries, setQueryData } from "./lib/query";
import { collected, fullTitle, jsonForHtml, metaTags, SITE_URL } from "./lib/seo";
import type { Storefront } from "./lib/types";
import { HOME_COLLECTIONS } from "./pages/Home";
import { fetchOffers } from "./pages/Lists";
import { fetchProduct, productKey } from "./pages/Product";
import { fetchStorefront } from "./state/storefront";

export { jsonForHtml, SITE_URL };
export interface RenderedPage {
  html: string;
  head: string;
  data: string;
  title: string;
  noindex: boolean;
}
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export const loadStorefront = fetchStorefront;
export const loadProducts = async () => {
  const slugs: { slug: string; image: string | null }[] = [];
  for (let offset = 0; ; offset += 60) {
    const r = await rpc<{ total: number; items: { slug: string; image: string | null }[] }>("search_catalog", {
      p_limit: 60,
      p_offset: offset,
      p_sort: "newest",
    });
    slugs.push(...r.items.map(({ slug, image }) => ({ slug, image })));
    if (slugs.length >= r.total || !r.items.length) return slugs;
  }
};
/** Fetches what a page needs, renders it to HTML and returns its metadata and data for the browser. */
export async function render(path: string, storefront: Storefront | null): Promise<RenderedPage> {
  clearQueries();
  collected.current = null;
  if (storefront) {
    setQueryData("storefront", storefront);
    const [, kind, slug] = path.split("/");
    if (path === "/")
      await Promise.all(
        HOME_COLLECTIONS.map(async ([c, n]) => setQueryData(collectionKey(c, n), await fetchCollection(c, n))),
      );
    if (kind === "category" && slug) {
      const f = parseFilters(new URLSearchParams(), slug);
      setQueryData(catalogKey(f), await fetchCatalog(f));
    }
    if (kind === "product" && slug) setQueryData(productKey(slug), await fetchProduct(slug));
    if (path === "/deals") {
      setQueryData("offers", await fetchOffers());
      setQueryData(collectionKey("offers", 24), await fetchCollection("offers", 24));
    }
  }
  const html = await new Promise<string>((resolve, reject) => {
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on("data", (c: Buffer) => chunks.push(c));
    out.on("end", () => resolve(Buffer.concat(chunks).toString()));
    out.on("error", reject);
    const stream = renderToPipeableStream(
      <StaticRouter location={path}>
        <App />
      </StaticRouter>,
      { onAllReady: () => stream.pipe(out), onError: reject, progressiveChunkSize: Infinity },
    );
  });
  const seo = collected.current as import("./lib/seo").Seo | null;
  if (!seo) throw new Error(`${path} did not set its page metadata`);
  const head = [
    `<title>${escape(fullTitle(seo))}</title>`,
    ...metaTags(seo).map(
      ({ tag, attrs }) =>
        `<${tag} data-seo ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${escape(v)}"`)
          .join(" ")} />`,
    ),
    ...(seo.jsonLd ?? []).map((d) => `<script data-seo type="application/ld+json">${jsonForHtml(d)}</script>`),
  ].join("\n    ");
  return { html, head, data: jsonForHtml(dehydrateQueries()), title: seo.title, noindex: Boolean(seo.noindex) };
}
