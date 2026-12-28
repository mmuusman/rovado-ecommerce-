import { ShoppingCart, Tag, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Totals } from "@/components/order/Totals";
import { ProductImage } from "@/components/product/ProductImage";
import { RecentlyViewed } from "@/components/product/RecentlyViewed";
import { Button, ButtonLink, buttonClass } from "@/components/ui/Button";
import { Quantity } from "@/components/ui/Controls";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Alert, EmptyState, PageHeading, Skeleton } from "@/components/ui/Feedback";
import { Field } from "@/components/ui/Field";
import { formatMoney, t, tn } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { fetchQuote, quoteKey } from "@/lib/quote";
import { useSeo } from "@/lib/seo";
import type { Quote, QuoteLine } from "@/lib/types";
import {
  cart,
  cartCount,
  clearCart,
  removeFromCart,
  restoreItem,
  setCoupon,
  setQty,
  syncWithQuote,
} from "@/state/cart";
import { useStorefront } from "@/state/storefront";
import { toast } from "@/state/toast";

export const lineProblem = (l: QuoteLine | undefined): string | null => {
  switch (l?.state) {
    case "unavailable":
      return t("This product is no longer sold. Remove it to continue.");
    case "out_of_stock":
      return t("This is out of stock. Remove it to continue.");
    case "insufficient_stock":
      return t("Only {n} left. Lower the quantity to continue.", { n: l.max_qty });
    case "over_limit":
      return t("You can order up to {n} of this item.", { n: l.max_qty });
    default:
      return null;
  }
};
export function CouponForm({ quote }: { quote: Quote | undefined }) {
  const code = cart.use().coupon;
  const [value, setValue] = useState("");
  const apply = () => {
    if (value.trim()) setCoupon(value.trim().toUpperCase());
  };
  if (code && quote?.coupon?.valid)
    return (
      <p className="flex items-center justify-between gap-3 rounded-control bg-brand-soft py-1 pl-3 text-sm">
        <span className="flex items-center gap-2">
          <Tag aria-hidden className="size-4" />
          {t("{code} applied", { code })}
        </span>
        <button
          type="button"
          className="min-h-11 px-3 font-semibold underline underline-offset-4"
          onClick={() => {
            setCoupon(null);
            setValue("");
          }}
        >
          {t("Remove")}
        </button>
      </p>
    );
  return (
    // Not a form: it also appears inside the checkout form, where pressing Enter here must not place the order.
    <div className="flex items-start gap-2">
      <Field
        className="flex-1"
        label={t("Offer code")}
        optional
        name="coupon"
        autoComplete="off"
        autoCapitalize="characters"
        value={value}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          apply();
        }}
        onChange={(e) => {
          setValue(e.target.value);
          if (code) setCoupon(null);
        }}
        error={code && quote?.coupon && !quote.coupon.valid ? quote.coupon.message : null}
      />
      <Button variant="secondary" className="mt-[1.625rem]" onClick={apply}>
        {t("Apply")}
      </Button>
    </div>
  );
}
export default function CartPage() {
  const c = cart.use();
  const { data: store } = useStorefront();
  const [confirm, setConfirm] = useState(false);
  useSeo({ title: t("Your cart"), noindex: true });
  const {
    data: quote,
    error,
    fetching,
    refetch,
  } = useQuery<Quote>(c.items.length ? quoteKey(c) : null, () => fetchQuote(c), {
    keepPrevious: true,
    staleMs: 15_000,
  });
  useEffect(() => {
    if (quote) syncWithQuote(quote);
  }, [quote]);
  if (!c.items.length)
    return (
      <div className="space-y-10">
        <EmptyState
          level="h1"
          icon={ShoppingCart}
          title={t("Your cart is empty")}
          action={<ButtonLink to="/search">{t("Browse products")}</ButtonLink>}
        >
          {t("Products you add will wait here, on this device, until you are ready.")}
        </EmptyState>
        <RecentlyViewed />
      </div>
    );
  const remove = (id: number) => {
    const index = c.items.findIndex((i) => i.id === id);
    const item = c.items[index]!;
    removeFromCart(id);
    toast(t("Removed {name}", { name: item.title }), {
      action: { label: t("Undo"), run: () => restoreItem(item, index) },
    });
  };
  const ready = Boolean(quote?.all_available) && !fetching && !error;
  return (
    <div className="space-y-5">
      <PageHeading
        title={t("Your cart")}
        actions={
          <Button variant="ghost" onClick={() => setConfirm(true)}>
            <Trash2 aria-hidden className="size-4" />
            {t("Empty cart")}
          </Button>
        }
      >
        {tn(cartCount(c), "{n} item", "{n} items")}
      </PageHeading>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <ul className="panel divide-y divide-line">
          {c.items.map((i) => {
            const line = quote?.lines.find((l) => l.product_id === i.id);
            const problem = lineProblem(line);
            const price = line?.unit_price ?? i.price;
            return (
              <li
                key={i.id}
                className="grid grid-cols-[80px_minmax(0,1fr)] gap-x-[16px] gap-y-3 p-4 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:p-5"
              >
                <Link to={`/product/${i.slug}`} tabIndex={-1} aria-hidden className="row-span-2 sm:row-span-1">
                  <ProductImage
                    src={i.image}
                    alt=""
                    size={104}
                    className="aspect-square w-full rounded-control border border-line p-1"
                  />
                </Link>
                <div className="min-w-0 space-y-1">
                  <h2 className="font-sans text-base font-semibold tracking-normal">
                    <Link to={`/product/${i.slug}`} className="hover:underline">
                      {i.title}
                    </Link>
                  </h2>
                  <p className="text-sm text-muted">
                    {t("{price} each", { price: formatMoney(price, quote?.currency) })}
                  </p>
                  {problem && (
                    <p className="text-sm font-medium text-danger" role="alert">
                      {problem}
                    </p>
                  )}
                </div>
                <div className="col-start-2 flex flex-wrap items-center justify-between gap-3 sm:col-start-3 sm:flex-col sm:items-end">
                  <p className="font-display text-lg font-bold tabular-nums">
                    {formatMoney(price * i.qty, quote?.currency)}
                  </p>
                  <div className="flex flex-wrap items-center gap-1">
                    <Quantity
                      value={i.qty}
                      max={Math.max(line?.max_qty ?? store?.max_qty_per_line ?? 10, 1)}
                      onChange={(n) => setQty(i.id, n)}
                      label={t("Quantity of {name}", { name: i.title })}
                    />
                    <button
                      type="button"
                      aria-label={t("Remove {name}", { name: i.title })}
                      className="grid size-[44px] place-items-center rounded-full text-muted hover:bg-ink/10 hover:text-danger"
                      onClick={() => remove(i.id)}
                    >
                      <Trash2 aria-hidden className="size-5" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <section aria-label={t("Order summary")} className="panel space-y-5 p-5 lg:sticky lg:top-20">
          <h2 className="text-lg">{t("Summary")}</h2>
          <CouponForm quote={quote} />
          {error ? (
            <Alert tone="danger" title={t("We could not check prices and stock")}>
              <p>{error.message}</p>
              <button
                type="button"
                className="min-h-11 font-semibold underline underline-offset-4"
                onClick={() => void refetch()}
              >
                {t("Try again")}
              </button>
            </Alert>
          ) : quote ? (
            <div aria-busy={fetching} className={fetching ? "opacity-60" : ""}>
              <Totals a={quote} coupon={quote.coupon?.valid ? quote.coupon.code : null} pending />
            </div>
          ) : (
            <Skeleton className="h-28" />
          )}
          {quote && !quote.all_available && <Alert tone="warn">{t("Fix the items marked above to continue.")}</Alert>}
          {ready ? (
            <ButtonLink to="/checkout" size="lg" className="w-full">
              {t("Go to checkout")}
            </ButtonLink>
          ) : (
            <Button size="lg" className="w-full" disabled>
              {t("Go to checkout")}
            </Button>
          )}
          <Link to="/search" className={buttonClass("ghost", "md", "w-full")}>
            {t("Keep shopping")}
          </Link>
        </section>
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t("Empty your cart?")}
        body={tn(c.items.length, "This removes {n} product.", "This removes {n} products.")}
        confirm={t("Empty cart")}
        danger
        onConfirm={clearCart}
      />
    </div>
  );
}
