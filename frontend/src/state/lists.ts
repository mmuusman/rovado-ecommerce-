import { createStore } from "@/lib/store";
import { read } from "@/lib/storage";
import { getSupabase, unwrap } from "@/lib/supabase";
import type { ProductCard } from "@/lib/types";

const ids = (v: unknown): number[] =>
  Array.isArray(v)
    ? [
        ...new Set(
          v
            .map((x) => Number(typeof x === "object" && x ? (x as { id: unknown }).id : x))
            .filter((n) => Number.isInteger(n) && n > 0),
        ),
      ]
    : [];

// ---- Wishlist: kept in the browser for guests, in the account once signed in.
export const wishlist = createStore<number[]>("rovado.wishlist.v2", [], () =>
  ids(read<unknown>("rovado.wishlist.v2", null) ?? read<unknown>("rovado.wishlist.v1", [])),
);

/** After signing in, items saved as a guest join the ones in the account. */
export async function mergeWishlist(userId: string) {
  const s = await getSupabase();
  const local = wishlist.get();
  if (local.length)
    await s.from("wishlist").upsert(
      local.map((product_id) => ({ user_id: userId, product_id })),
      { onConflict: "user_id,product_id", ignoreDuplicates: true },
    );
  const rows = await unwrap(s.from("wishlist").select("product_id").order("created_at", { ascending: false }));
  wishlist.set(ids(rows.map((r) => r.product_id)));
}
/** Shows the change at once and puts it back if the account could not be updated. */
export async function toggleWishlist(id: number, userId: string | null): Promise<"saved" | "removed"> {
  const had = wishlist.get().includes(id);
  const flip = (on: boolean) =>
    wishlist.set((w) => (on ? [id, ...w.filter((x) => x !== id)] : w.filter((x) => x !== id)));
  flip(!had);
  if (userId) {
    try {
      const s = await getSupabase();
      await unwrap(
        had
          ? s.from("wishlist").delete().eq("user_id", userId).eq("product_id", id)
          : s
              .from("wishlist")
              .upsert(
                { user_id: userId, product_id: id },
                { onConflict: "user_id,product_id", ignoreDuplicates: true },
              ),
      );
    } catch (e) {
      flip(had);
      throw e;
    }
  }
  return had ? "removed" : "saved";
}

// ---- Compare: one category at a time, so the specifications mean the same thing.
export const MAX_COMPARE = 4;
export interface Compare {
  category: string | null;
  categoryName: string | null;
  ids: number[];
}
export const compare = createStore<Compare>("rovado.compare", { category: null, categoryName: null, ids: [] });
export function toggleCompare(p: ProductCard): "added" | "removed" | "full" | "other_category" {
  const c = compare.get();
  if (c.ids.includes(p.id)) {
    const next = c.ids.filter((i) => i !== p.id);
    compare.set(next.length ? { ...c, ids: next } : { category: null, categoryName: null, ids: [] });
    return "removed";
  }
  if (c.ids.length && c.category !== p.category?.slug) return "other_category";
  if (c.ids.length >= MAX_COMPARE) return "full";
  compare.set({ category: p.category?.slug ?? null, categoryName: p.category?.name ?? null, ids: [...c.ids, p.id] });
  return "added";
}
export const clearCompare = () => compare.set({ category: null, categoryName: null, ids: [] });

// ---- Recently viewed products and searches stay on this device.
export const recentlyViewed = createStore<number[]>("rovado.recent", []);
export const noteViewed = (id: number) => {
  const v = recentlyViewed.get();
  if (v[0] !== id) recentlyViewed.set([id, ...v.filter((x) => x !== id)].slice(0, 12));
};
export const recentSearches = createStore<string[]>("rovado.searches", []);
export const noteSearch = (q: string) => {
  const v = q.trim();
  if (v.length > 1) recentSearches.set((s) => [v, ...s.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 6));
};
