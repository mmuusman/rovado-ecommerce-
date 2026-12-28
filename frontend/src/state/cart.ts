import { track } from "@/lib/analytics";
import { createStore } from "@/lib/store";
import { read, write } from "@/lib/storage";
import type { ProductCard, Quote } from "@/lib/types";

export interface CartItem {
  id: number;
  qty: number;
  title: string;
  slug: string;
  image: string | null;
  price: number;
}
export interface Cart {
  items: CartItem[];
  coupon: string | null;
}
const EMPTY: Cart = { items: [], coupon: null };
export const MAX_LINES = 50;

const clean = (v: unknown): Cart => {
  const c = v as Partial<Cart> | null;
  const items = Array.isArray(c?.items)
    ? c.items.filter((i) => Number.isInteger(i?.id) && i.id > 0 && Number.isInteger(i.qty) && i.qty > 0)
    : [];
  return { items: items.slice(0, MAX_LINES), coupon: typeof c?.coupon === "string" ? c.coupon : null };
};
/** Carts saved by the previous version of the site are carried over once. */
export function loadCart(): Cart {
  const saved = read<unknown>("rovado.cart.v2", null);
  if (saved) return clean(saved);
  const old = read<{ id: unknown; qty: unknown; title?: string; image?: string; price?: unknown }[]>(
    "rovado.cart.v1",
    [],
  );
  if (!Array.isArray(old) || old.length === 0) return EMPTY;
  write("rovado.cart.v1", null);
  const cart = clean({
    items: old.map((i) => ({
      id: Number(i.id),
      qty: Number(i.qty) || 1,
      title: String(i.title ?? "Product"),
      slug: String(i.id),
      image: i.image ?? null,
      price: Number(i.price) || 0,
    })),
    coupon: null,
  });
  write("rovado.cart.v2", cart);
  return cart;
}
export const cart = createStore<Cart>("rovado.cart.v2", EMPTY, loadCart);
export const cartCount = (c: Cart) => c.items.reduce((n, i) => n + i.qty, 0);
export const cartKey = (c: Cart) => c.items.map((i) => `${i.id}x${i.qty}`).join(",");
export const toOrderItems = (c: Cart) => c.items.map((i) => ({ product_id: i.id, qty: i.qty }));

export function addToCart(
  p: Pick<ProductCard, "id" | "title" | "slug" | "image" | "price">,
  qty = 1,
  max = 100,
): "added" | "limit" | "full" {
  const items = cart.get().items;
  const existing = items.find((i) => i.id === p.id);
  if (!existing && items.length >= MAX_LINES) return "full";
  const next = Math.min((existing?.qty ?? 0) + qty, Math.max(max, 1));
  if (existing && next === existing.qty) return "limit";
  const line = { id: p.id, title: p.title, slug: p.slug, image: p.image, price: p.price, qty: next };
  cart.set((c) => ({ ...c, items: existing ? c.items.map((i) => (i.id === p.id ? line : i)) : [...c.items, line] }));
  track("add_to_cart", { productId: p.id });
  return next < (existing?.qty ?? 0) + qty ? "limit" : "added";
}
export const setQty = (id: number, qty: number) =>
  cart.set((c) => ({
    ...c,
    items: qty < 1 ? c.items.filter((i) => i.id !== id) : c.items.map((i) => (i.id === id ? { ...i, qty } : i)),
  }));
export const removeFromCart = (id: number) => setQty(id, 0);
export const restoreItem = (item: CartItem, index: number) =>
  cart.set((c) => (c.items.some((i) => i.id === item.id) ? c : { ...c, items: c.items.toSpliced(index, 0, item) }));
export const setCoupon = (coupon: string | null) => cart.set((c) => ({ ...c, coupon }));
export const clearCart = () => cart.set(EMPTY);
/** Prices, names and photos in the cart always follow the server's quote. */
export function syncWithQuote(q: Quote) {
  const lines = new Map(q.lines.map((l) => [l.product_id, l]));
  const c = cart.get();
  const items = c.items.map((i) => {
    const l = lines.get(i.id);
    return l?.title && l.unit_price !== null
      ? { ...i, title: l.title, slug: l.slug ?? i.slug, image: l.image, price: l.unit_price }
      : i;
  });
  if (JSON.stringify(items) !== JSON.stringify(c.items)) cart.set({ ...c, items });
}
