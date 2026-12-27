import { rpc } from "./api";
import type { CatalogResult } from "./types";

export const PAGE_SIZE = 12;
export const SORTS = [
  ["relevance", "Best match"],
  ["price_asc", "Price: low to high"],
  ["price_desc", "Price: high to low"],
  ["newest", "Newest"],
  ["rating", "Highest rated"],
] as const;
export interface Filters {
  q: string;
  category: string | null;
  brands: string[];
  min: number | null;
  max: number | null;
  inStock: boolean;
  rating: number | null;
  sort: string;
  page: number;
}

const positive = (v: string | null) => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isFinite(n) && n >= 0 ? n : null;
};
/** The address bar holds every filter, so any view can be shared, bookmarked and reached with Back. */
export function parseFilters(p: URLSearchParams, category: string | null): Filters {
  const sort = p.get("sort") ?? "relevance";
  return {
    q: (p.get("q") ?? "").slice(0, 80),
    category: category ?? p.get("category"),
    brands: p.getAll("brand"),
    min: positive(p.get("min")),
    max: positive(p.get("max")),
    inStock: p.get("stock") === "1",
    rating: positive(p.get("rating")),
    sort: SORTS.some(([s]) => s === sort) ? sort : "relevance",
    page: Math.max(1, Math.floor(positive(p.get("page")) ?? 1)),
  };
}
export function toParams(f: Filters, categoryInPath: boolean): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.category && !categoryInPath) p.set("category", f.category);
  f.brands.forEach((b) => p.append("brand", b));
  if (f.min !== null) p.set("min", String(f.min));
  if (f.max !== null) p.set("max", String(f.max));
  if (f.inStock) p.set("stock", "1");
  if (f.rating !== null) p.set("rating", String(f.rating));
  if (f.sort !== "relevance") p.set("sort", f.sort);
  if (f.page > 1) p.set("page", String(f.page));
  return p;
}
export const activeCount = (f: Filters) =>
  f.brands.length + Number(f.min !== null || f.max !== null) + Number(f.inStock) + Number(f.rating !== null);
export const catalogKey = (f: Filters) => `catalog:${JSON.stringify(f)}`;
export const fetchCatalog = (f: Filters) =>
  rpc<CatalogResult>("search_catalog", {
    p_query: f.q || null,
    p_category: f.category,
    p_brands: f.brands.length ? f.brands : null,
    p_min: f.min,
    p_max: f.max,
    p_in_stock: f.inStock,
    p_min_rating: f.rating,
    p_sort: f.sort,
    p_limit: PAGE_SIZE,
    p_offset: (f.page - 1) * PAGE_SIZE,
  });
export const collectionKey = (c: string, limit: number) => `collection:${c}:${limit}`;
export const fetchCollection = (c: string, limit: number) =>
  rpc<CatalogResult>("search_catalog", { p_collection: c, p_limit: limit });
export const fetchByIds = (ids: number[]) => rpc<CatalogResult>("search_catalog", { p_ids: ids, p_limit: 60 });
