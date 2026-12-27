import { beforeEach, describe, expect, it } from "vitest";
import type { ProductCard, Quote } from "@/lib/types";
import {
  addToCart,
  cart,
  cartCount,
  clearCart,
  loadCart,
  MAX_LINES,
  removeFromCart,
  restoreItem,
  setQty,
  syncWithQuote,
} from "@/state/cart";
import {
  clearCompare,
  compare,
  noteSearch,
  noteViewed,
  recentlyViewed,
  recentSearches,
  toggleCompare,
  toggleWishlist,
  wishlist,
} from "@/state/lists";
import { headline } from "@/components/order/status";

const product = (id: number, category = "laptops") =>
  ({
    id,
    title: `P${id}`,
    slug: `p-${id}`,
    image: null,
    price: 10,
    category: { slug: category, name: category },
  }) as ProductCard;

describe("cart", () => {
  beforeEach(clearCart);
  it("adds, merges and removes", () => {
    expect(addToCart(product(1), 2)).toBe("added");
    expect(addToCart(product(1), 1)).toBe("added");
    addToCart(product(2));
    expect(cartCount(cart.get())).toBe(4);
    setQty(1, 0);
    expect(cart.get().items.map((i) => i.id)).toEqual([2]);
  });
  it("stops at the stock limit and says so", () => {
    expect(addToCart(product(1), 5, 3)).toBe("limit");
    expect(cart.get().items[0]!.qty).toBe(3);
    expect(addToCart(product(1), 1, 3)).toBe("limit");
  });
  it("limits the number of different products", () => {
    for (let i = 1; i <= MAX_LINES; i++) addToCart(product(i));
    expect(addToCart(product(999))).toBe("full");
  });
  it("puts a removed item back in its place", () => {
    [1, 2, 3].forEach((i) => addToCart(product(i)));
    const item = cart.get().items[1]!;
    removeFromCart(2);
    restoreItem(item, 1);
    restoreItem(item, 1);
    expect(cart.get().items.map((i) => i.id)).toEqual([1, 2, 3]);
  });
  it("carries over a cart from the previous site once", () => {
    localStorage.clear();
    localStorage.setItem(
      "rovado.cart.v1",
      JSON.stringify([
        { id: "7", qty: 2, title: "Old", price: "5" },
        { id: "x", qty: 1 },
      ]),
    );
    expect(loadCart().items).toMatchObject([{ id: 7, qty: 2, title: "Old" }]);
    expect(localStorage.getItem("rovado.cart.v1")).toBeNull();
  });
  it("drops damaged entries", () => {
    localStorage.setItem(
      "rovado.cart.v2",
      JSON.stringify({ items: [{ id: -1, qty: 1 }, { id: 3, qty: 0 }, null, { id: 4, qty: 1 }] }),
    );
    expect(loadCart().items).toHaveLength(1);
  });
  it("follows the server's prices", () => {
    addToCart(product(1));
    syncWithQuote({
      lines: [{ product_id: 1, title: "New name", slug: "n", image: null, unit_price: 25 }],
    } as unknown as Quote);
    expect(cart.get().items[0]).toMatchObject({ title: "New name", price: 25 });
  });
});
describe("lists", () => {
  it("compares up to four products of one kind", () => {
    clearCompare();
    expect([1, 2, 3, 4, 5].map((i) => toggleCompare(product(i)))).toEqual(["added", "added", "added", "added", "full"]);
    expect(toggleCompare(product(9, "cellphones"))).toBe("other_category");
    [1, 2, 3, 4].forEach((i) => toggleCompare(product(i)));
    expect(compare.get().category).toBeNull();
  });
  it("saves and removes wishlist items without an account", async () => {
    expect(await toggleWishlist(5, null)).toBe("saved");
    expect(wishlist.get()).toEqual([5]);
    expect(await toggleWishlist(5, null)).toBe("removed");
  });
  it("keeps recent items short and free of repeats", () => {
    for (let i = 1; i <= 20; i++) noteViewed(i);
    noteViewed(15);
    expect(recentlyViewed.get()).toHaveLength(12);
    expect(recentlyViewed.get()[0]).toBe(15);
    ["Pixel", "pixel", " x ", "Dell"].forEach(noteSearch);
    expect(recentSearches.get()).toEqual(["Dell", "pixel"]);
  });
});
describe("order headline", () => {
  const h = (o: object) =>
    headline({
      status: "pending",
      payment_status: "pending",
      is_demo: false,
      payment_method: "card",
      ...o,
    } as Parameters<typeof headline>[0])[0];
  it("never claims payment before it is confirmed", () =>
    expect(h({ status: "payment_pending" })).toBe("Waiting for your payment"));
  it("labels demonstration orders", () =>
    expect(h({ is_demo: true, payment_status: "simulated" })).toBe("Demonstration order received"));
  it("reports failure and cancellation", () =>
    expect([h({ status: "failed" }), h({ status: "cancelled", is_demo: true })]).toEqual([
      "Your payment did not go through",
      "This order was cancelled",
    ]));
});
