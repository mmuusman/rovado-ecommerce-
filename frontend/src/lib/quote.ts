import { rpc } from "./api";
import type { Quote } from "./types";
import { toOrderItems, type Cart } from "@/state/cart";
export interface QuoteArgs {
  country?: string;
  region?: string;
  method?: number | null;
}
export const quoteKey = (c: Cart, a: QuoteArgs = {}) =>
  `quote:${JSON.stringify([toOrderItems(c), c.coupon, a.country ?? null, a.region ?? null, a.method ?? null])}`;
export const fetchQuote = (c: Cart, a: QuoteArgs = {}) =>
  rpc<Quote>("quote_cart", {
    p_items: toOrderItems(c),
    p_country: a.country ?? null,
    p_region: a.region ?? null,
    p_shipping_method: a.method ?? null,
    p_coupon: c.coupon,
  });
