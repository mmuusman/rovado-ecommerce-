import { GitCompareArrows, Heart, LayoutGrid, Tag, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { GridSkeleton, Price, ProductGrid, StockBadge, useAddToCart } from "@/components/product/ProductCard";
import { ProductImage } from "@/components/product/ProductImage";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Badge, EmptyState, ErrorState, Loading, PageHeading } from "@/components/ui/Feedback";
import { Checkbox } from "@/components/ui/Field";
import { rpc } from "@/lib/api";
import { collectionKey, fetchByIds, fetchCollection } from "@/lib/catalog";
import { formatDate, formatMoney, t, tn } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import type { CatalogResult, Product } from "@/lib/types";
import { useAuth } from "@/state/auth";
import { clearCompare, compare, wishlist } from "@/state/lists";
import { useStorefront } from "@/state/storefront";
import { fetchProduct } from "./Product";

export function Wishlist() {
  const ids = wishlist.use();
  const { status } = useAuth();
  useSeo({ title: t("Wishlist"), noindex: true });
  const { data, error, refetch } = useQuery<CatalogResult>(
    ids.length ? `ids:${ids.join(",")}` : null,
    () => fetchByIds(ids),
    { keepPrevious: true },
  );
  if (!ids.length)
    return (
      <EmptyState
        level="h1"
        icon={Heart}
        title={t("Nothing saved yet")}
        action={<ButtonLink to="/search">{t("Browse products")}</ButtonLink>}
      >
        {t("Tap the heart on a product to keep it here.")}
      </EmptyState>
    );
  const items = data?.items.filter((p) => ids.includes(p.id)) ?? [];
  return (
    <div className="space-y-5">
      <PageHeading title={t("Wishlist")}>
        {tn(ids.length, "{n} saved product", "{n} saved products")}
        {status === "guest" && (
          <>
            {" "}
            {t("on this device.")}{" "}
            <Link to="/login?next=/wishlist" className="link">
              {t("Sign in")}
            </Link>{" "}
            {t("to keep them in your account.")}
          </>
        )}
      </PageHeading>
      {error && !data ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : !data ? (
        <GridSkeleton wide n={4} />
      ) : (
        <ProductGrid items={items} wide level="h2" />
      )}
      {data && items.length < ids.length && (
        <p className="text-sm text-muted">
          {tn(
            ids.length - items.length,
            "{n} saved product is no longer sold.",
            "{n} saved products are no longer sold.",
          )}{" "}
          <button type="button" className="link min-h-11" onClick={() => wishlist.set(items.map((i) => i.id))}>
            {t("Remove from list")}
          </button>
        </p>
      )}
    </div>
  );
}

export function Compare() {
  const c = compare.use();
  const add = useAddToCart();
  const [onlyDiff, setOnlyDiff] = useState(false);
  useSeo({ title: t("Compare products"), noindex: true });
  const {
    data: found,
    error,
    refetch,
  } = useQuery<Product[]>(
    c.ids.length ? `compare:${c.ids.join(",")}` : null,
    async () => (await Promise.all(c.ids.map((i) => fetchProduct(String(i))))).filter((p): p is Product => p !== null),
    { keepPrevious: true },
  );
  if (!c.ids.length)
    return (
      <EmptyState
        level="h1"
        icon={GitCompareArrows}
        title={t("Nothing to compare yet")}
        action={<ButtonLink to="/search">{t("Browse products")}</ButtonLink>}
      >
        {t(
          "Use the compare button on up to four products from the same category to see their specifications side by side.",
        )}
      </EmptyState>
    );
  if (error && !found) return <ErrorState error={error} retry={() => void refetch()} />;
  if (!found) return <Loading />;
  const items = found.filter((p) => c.ids.includes(p.id));
  const labels = [...new Set(items.flatMap((p) => p.specs.map((s) => s.label)))];
  const rows = [
    { label: t("Brand"), values: items.map((p) => p.brand ?? "–") },
    ...labels.map((label) => ({
      label,
      values: items.map((p) => p.specs.find((s) => s.label === label)?.value ?? "–"),
    })),
  ]
    .map((r) => ({ ...r, differs: new Set(r.values.map((v) => v.toLowerCase())).size > 1 }))
    .filter((r) => !onlyDiff || r.differs);
  const drop = (id: number) => {
    const ids = c.ids.filter((i) => i !== id);
    if (ids.length) compare.set({ ...c, ids });
    else clearCompare();
  };
  return (
    <div className="space-y-5">
      <PageHeading
        title={c.categoryName ? t("Compare {name}", { name: c.categoryName.toLowerCase() }) : t("Compare")}
        actions={
          <Button variant="secondary" onClick={clearCompare}>
            {t("Clear list")}
          </Button>
        }
      >
        {t("Rows marked “Different” are where these products are not the same.")}
      </PageHeading>
      {items.length > 1 && (
        <Checkbox
          label={t("Show only differences")}
          checked={onlyDiff}
          onChange={(e) => setOnlyDiff(e.target.checked)}
        />
      )}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- lets keyboard users scroll the table */}
      <div role="region" aria-label={t("Comparison table")} tabIndex={0} className="panel overflow-x-auto">
        <table
          className="w-full table-fixed border-collapse text-sm"
          style={{ minWidth: `${7 + items.length * 10}rem` }}
        >
          <thead>
            <tr className="align-top">
              <td className="sticky left-0 z-10 w-28 bg-surface sm:w-40" />
              {items.map((p) => (
                <th key={p.id} scope="col" className="border-l border-line p-3 text-left font-normal">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      aria-label={t("Remove {name} from comparison", { name: p.title })}
                      className="grid size-11 place-items-center rounded-full hover:bg-ink/10"
                      onClick={() => drop(p.id)}
                    >
                      <X aria-hidden className="size-4" />
                    </button>
                  </div>
                  <ProductImage src={p.image} alt="" size={120} className="mx-auto aspect-square w-28 rounded" />
                  <Link to={`/product/${p.slug}`} className="mt-2 block font-semibold hover:underline">
                    {p.title}
                  </Link>
                  <Price price={p.price} compareAt={p.compare_at} />
                  <div className="my-2">
                    <StockBadge stock={p.stock} />
                  </div>
                  <Button
                    className="w-full !px-2"
                    disabled={p.max_qty < 1 || p.stock === "unavailable"}
                    onClick={() => add(p, 1, p.max_qty)}
                  >
                    {t("Add to cart")}
                  </Button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-line align-top">
                <th scope="row" className="sticky left-0 z-10 bg-surface p-3 text-left font-semibold">
                  {r.label}
                  {r.differs && items.length > 1 && (
                    <span className="mt-1 block">
                      <Badge tone="warn">{t("Different")}</Badge>
                    </span>
                  )}
                </th>
                {r.values.map((v, i) => (
                  <td key={items[i]!.id} className="border-l border-line p-3">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.length < 2 && (
        <p className="text-muted">{t("Add another product from the same category to see the differences.")}</p>
      )}
    </div>
  );
}

interface Offer {
  code: string;
  name: string;
  kind: "percent" | "fixed";
  value: number;
  min_subtotal: number;
  ends_at: string | null;
}
export const fetchOffers = () => rpc<Offer[]>("get_public_offers");
export function Deals() {
  const { data: store } = useStorefront();
  const offers = useQuery<Offer[]>("offers", fetchOffers);
  const products = useQuery<CatalogResult>(collectionKey("offers", 24), () => fetchCollection("offers", 24));
  useSeo({
    title: t("Offers"),
    description: "Current ROVADO offers, with their real savings and end dates.",
    path: "/deals",
  });
  const error = offers.error ?? products.error;
  const money = (n: number) => formatMoney(n, store?.currency);
  const none = offers.data?.length === 0 && products.data?.items.length === 0;
  return (
    <div className="space-y-6">
      <PageHeading title={t("Offers")}>
        {t("Codes work at checkout. Savings are measured against prices we actually charged.")}
      </PageHeading>
      {error && !offers.data && !products.data ? (
        <ErrorState
          error={error}
          retry={() => {
            void offers.refetch();
            void products.refetch();
          }}
        />
      ) : none ? (
        <EmptyState
          icon={Tag}
          title={t("No offers right now")}
          action={<ButtonLink to="/search">{t("See all products")}</ButtonLink>}
        >
          {t("When we run one, it will be listed here with its conditions and end date.")}
        </EmptyState>
      ) : (
        <>
          {Boolean(offers.data?.length) && (
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {offers.data!.map((o) => (
                <li key={o.code} className="panel space-y-2 p-5">
                  <h2 className="text-lg">{o.name}</h2>
                  <p>
                    {o.kind === "percent" ? t("{n}% off", { n: o.value }) : t("{price} off", { price: money(o.value) })}{" "}
                    {t("with code")} <strong className="rounded bg-sunken px-2 py-1">{o.code}</strong>
                  </p>
                  <p className="text-sm text-muted">
                    {o.min_subtotal > 0 && `${t("Minimum spend {price}.", { price: money(o.min_subtotal) })} `}
                    {o.ends_at ? (
                      <span suppressHydrationWarning>{t("Ends {date}.", { date: formatDate(o.ends_at) })}</span>
                    ) : (
                      t("No end date.")
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {products.data ? (
            products.data.items.length > 0 && (
              <section aria-label={t("Products on offer")}>
                <h2 className="mb-3 text-xl">{t("Products on offer")}</h2>
                <ProductGrid items={products.data.items} wide />
              </section>
            )
          ) : (
            <GridSkeleton wide n={4} />
          )}
        </>
      )}
    </div>
  );
}

export function Categories() {
  const { data: store, error, refetch } = useStorefront();
  useSeo({ title: t("Categories"), description: "Browse every product category at ROVADO.", path: "/categories" });
  if (error && !store) return <ErrorState error={error} retry={() => void refetch()} />;
  return (
    <div className="space-y-5">
      <PageHeading title={t("Categories")} />
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {store?.categories.map((c) => (
          <li key={c.slug}>
            <Link
              to={`/category/${c.slug}`}
              className="panel flex min-h-20 items-center gap-4 p-5 hover:border-control"
            >
              <LayoutGrid aria-hidden className="size-6 text-brand-strong" />
              <span>
                <span className="block font-display text-lg font-bold">{c.name}</span>
                <span className="text-sm text-muted">{tn(c.count, "{n} product", "{n} products")}</span>
              </span>
            </Link>
          </li>
        ))}
        <li>
          <Link to="/deals" className="panel flex min-h-20 items-center gap-4 p-5 hover:border-control">
            <Tag aria-hidden className="size-6 text-brand-strong" />
            <span className="font-display text-lg font-bold">{t("Offers")}</span>
          </Link>
        </li>
        <li>
          <Link to="/compare" className="panel flex min-h-20 items-center gap-4 p-5 hover:border-control">
            <GitCompareArrows aria-hidden className="size-6 text-brand-strong" />
            <span className="font-display text-lg font-bold">{t("Compare")}</span>
          </Link>
        </li>
      </ul>
    </div>
  );
}
