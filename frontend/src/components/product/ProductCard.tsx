import { GitCompareArrows, Heart } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Stars } from "@/components/ui/Controls";
import { Badge, Skeleton } from "@/components/ui/Feedback";
import { asApiError } from "@/lib/api";
import { formatMoney, t } from "@/lib/i18n";
import type { ProductCard as Card, Stock } from "@/lib/types";
import { useAuth } from "@/state/auth";
import { addToCart } from "@/state/cart";
import { compare, MAX_COMPARE, toggleCompare, toggleWishlist, wishlist } from "@/state/lists";
import { useStorefront } from "@/state/storefront";
import { toast } from "@/state/toast";
import { ProductImage } from "./ProductImage";

export function Price({
  price,
  compareAt,
  currency = "USD",
  large,
}: {
  price: number;
  compareAt?: number | null;
  currency?: string;
  large?: boolean;
}) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <span className={`font-display font-bold tabular-nums ${large ? "text-3xl" : "text-lg"}`}>
        {formatMoney(price, currency)}
      </span>
      {compareAt && (
        <>
          <s className="text-sm text-muted">
            <span className="sr-only">{t("Previously")} </span>
            {formatMoney(compareAt, currency)}
          </s>
          <span className="text-sm font-semibold text-brand-strong">
            {t("Save {amount}", { amount: formatMoney(compareAt - price, currency) })}
          </span>
        </>
      )}
    </p>
  );
}
export function StockBadge({ stock }: { stock: Stock }) {
  if (stock === "in") return <Badge tone="ok">{t("In stock")}</Badge>;
  if (stock === "low") return <Badge tone="warn">{t("Low stock")}</Badge>;
  return <Badge tone="neutral">{stock === "out" ? t("Out of stock") : t("Not on sale")}</Badge>;
}
export function useAddToCart() {
  const max = useStorefront().data?.max_qty_per_line ?? 10;
  return (p: Pick<Card, "id" | "title" | "slug" | "image" | "price">, qty = 1, limit = max) => {
    const result = addToCart(p, qty, limit);
    if (result === "added") toast(t("Added to your cart"));
    if (result === "limit") toast(t("Your cart already has the most you can order of this item"), { tone: "error" });
    if (result === "full") toast(t("Your cart is full. Remove an item to add another."), { tone: "error" });
  };
}
export function useToggleWishlist() {
  const { user } = useAuth();
  return async (id: number) => {
    try {
      toast(
        (await toggleWishlist(id, user?.id ?? null)) === "saved"
          ? t("Saved to your wishlist")
          : t("Removed from your wishlist"),
      );
    } catch (e) {
      toast(asApiError(e).message, { tone: "error" });
    }
  };
}
export function onCompare(p: Card) {
  const r = toggleCompare(p);
  if (r === "added") toast(t("Added to compare"));
  if (r === "removed") toast(t("Removed from compare"));
  if (r === "full") toast(t("You can compare up to {n} products", { n: MAX_COMPARE }), { tone: "error" });
  if (r === "other_category")
    toast(t("Compare works within one category. Clear your list to start another."), { tone: "error" });
}
export function ProductCard({ p, priority, level: H = "h3" }: { p: Card; priority?: boolean; level?: "h2" | "h3" }) {
  const add = useAddToCart();
  const toggle = useToggleWishlist();
  const saved = wishlist.use().includes(p.id);
  const comparing = compare.use().ids.includes(p.id);
  const canBuy = p.stock === "in" || p.stock === "low";
  const tool = "grid size-11 place-items-center rounded-full bg-surface/90 hover:bg-surface";
  return (
    <article className="panel group relative flex h-full flex-col overflow-hidden focus-within:border-control hover:border-control">
      <div className="bg-white p-3">
        <ProductImage
          src={p.image}
          alt=""
          priority={priority}
          className={`mx-auto aspect-square w-full max-w-60 ${canBuy ? "" : "opacity-60"}`}
        />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 border-t border-line p-3 sm:p-4">
        <p className="text-sm text-muted">{p.brand}</p>
        <H className="text-[0.9375rem] leading-snug">
          <Link to={`/product/${p.slug}`} className="after:absolute after:inset-0">
            {p.title}
          </Link>
        </H>
        {p.summary && <p className="line-clamp-2 text-sm text-muted">{p.summary}</p>}
        {p.rating && <Stars value={p.rating.average} count={p.rating.count} />}
        <div className="mt-auto space-y-2 pt-2">
          <Price price={p.price} compareAt={p.compare_at} />
          <div className="flex flex-wrap gap-1.5">
            <StockBadge stock={p.stock} />
            {p.is_new && <Badge>{t("New")}</Badge>}
          </div>
          <Button variant="secondary" className="relative w-full !px-2" disabled={!canBuy} onClick={() => add(p)}>
            {canBuy ? t("Add to cart") : t("Unavailable")}
            <span className="sr-only">: {p.title}</span>
          </Button>
        </div>
      </div>
      <div className="absolute right-1.5 top-1.5 flex flex-col gap-1 text-[#061f42]">
        <button
          type="button"
          aria-pressed={saved}
          aria-label={t("Save {name} to wishlist", { name: p.title })}
          className={`${tool} !bg-white/90`}
          onClick={() => void toggle(p.id)}
        >
          <Heart aria-hidden className={`size-5 ${saved ? "fill-[#ff5a45] text-[#c8321f]" : ""}`} />
        </button>
        <button
          type="button"
          aria-pressed={comparing}
          aria-label={t("Compare {name}", { name: p.title })}
          className={`${tool} !bg-white/90 ${comparing ? "ring-2 ring-[#061f42]" : ""}`}
          onClick={() => onCompare(p)}
        >
          <GitCompareArrows aria-hidden className="size-5" />
        </button>
      </div>
    </article>
  );
}
const GRID = "grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3";
export function ProductGrid({
  items,
  wide,
  level,
  eager = 0,
}: {
  items: Card[];
  wide?: boolean;
  level?: "h2" | "h3";
  eager?: number;
}) {
  return (
    <ul className={`${GRID} ${wide ? "lg:grid-cols-4" : "xl:grid-cols-4"}`}>
      {items.map((p, i) => (
        <li key={p.id}>
          <ProductCard p={p} level={level} priority={i < eager} />
        </li>
      ))}
    </ul>
  );
}
export function GridSkeleton({ n = 8, wide }: { n?: number; wide?: boolean }) {
  return (
    <div role="status" className={`${GRID} ${wide ? "lg:grid-cols-4" : "xl:grid-cols-4"}`}>
      <span className="sr-only">{t("Loading products")}</span>
      {Array.from({ length: n }, (_, i) => (
        <Skeleton key={i} className="h-[24rem]" />
      ))}
    </div>
  );
}
