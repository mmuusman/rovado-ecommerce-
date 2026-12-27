import { useEffect } from "react";

export const SITE_URL = (import.meta.env.VITE_SITE_URL || "https://rovado.vercel.app").replace(/\/$/, "");
export interface Seo {
  title: string;
  description?: string;
  path?: string;
  noindex?: boolean;
  image?: string | null;
  type?: "website" | "product";
  jsonLd?: object[];
}

/** During the build each page leaves its metadata here for the page template. */
export const collected: { current: Seo | null } = { current: null };
const absolute = (url: string) => (/^https?:/.test(url) ? url : SITE_URL + url);
export const fullTitle = (s: Seo) => (s.path === "/" ? s.title : `${s.title} | ROVADO`);

export function metaTags(s: Seo): { tag: "meta" | "link"; attrs: Record<string, string> }[] {
  const canonical = s.path && !s.noindex ? SITE_URL + s.path : null;
  const meta = (key: "name" | "property", k: string, content?: string | null) =>
    content ? [{ tag: "meta" as const, attrs: { [key]: k, content } }] : [];
  return [
    ...meta("name", "description", s.description),
    ...meta("name", "robots", s.noindex ? "noindex" : null),
    ...(canonical ? [{ tag: "link" as const, attrs: { rel: "canonical", href: canonical } }] : []),
    ...meta("property", "og:site_name", "ROVADO"),
    ...meta("property", "og:title", fullTitle(s)),
    ...meta("property", "og:description", s.description),
    ...meta("property", "og:type", s.type ?? "website"),
    ...meta("property", "og:url", canonical),
    ...meta("property", "og:image", absolute(s.image || "/og.png")),
    ...meta("name", "twitter:card", s.type === "product" ? "summary" : "summary_large_image"),
  ];
}
/** Escapes `<` so catalogue text can never close the script element. */
export const jsonForHtml = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

export function useSeo(seo: Seo) {
  if (import.meta.env.SSR) collected.current = seo;
  const key = JSON.stringify(seo);
  useEffect(() => {
    const s = JSON.parse(key) as Seo;
    document.title = fullTitle(s);
    document.head.querySelectorAll("[data-seo]").forEach((el) => el.remove());
    const add = (tag: string, attrs: Record<string, string>, text?: string) => {
      const el = document.createElement(tag);
      el.setAttribute("data-seo", "");
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      if (text) el.textContent = text;
      document.head.append(el);
    };
    metaTags(s).forEach(({ tag, attrs }) => add(tag, attrs));
    s.jsonLd?.forEach((d) => add("script", { type: "application/ld+json" }, jsonForHtml(d)));
  }, [key]);
}
export const breadcrumbLd = (items: { name: string; path: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map((i, n) => ({
    "@type": "ListItem",
    position: n + 1,
    name: i.name,
    item: SITE_URL + i.path,
  })),
});
