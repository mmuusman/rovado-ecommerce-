import { GitCompareArrows, Heart, Mail, ZoomIn } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import {
  onCompare,
  Price,
  ProductGrid,
  StockBadge,
  useAddToCart,
  useToggleWishlist,
} from "@/components/product/ProductCard";
import { ProductImage } from "@/components/product/ProductImage";
import { RecentlyViewed } from "@/components/product/RecentlyViewed";
import { Reviews } from "@/components/product/Reviews";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Accordion, Quantity, Stars } from "@/components/ui/Controls";
import { Dialog } from "@/components/ui/Dialog";
import { Breadcrumbs, ErrorState, Loading } from "@/components/ui/Feedback";
import { track } from "@/lib/analytics";
import { rpc } from "@/lib/api";
import { countryName, formatMoney, t } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { breadcrumbLd, SITE_URL, useSeo } from "@/lib/seo";
import type { Product as P, Storefront } from "@/lib/types";
import { cart } from "@/state/cart";
import { compare, noteViewed, wishlist } from "@/state/lists";
import { useStorefront } from "@/state/storefront";
import NotFound from "./NotFound";

export const productKey = (slug: string) => `product:${slug}`;
export const fetchProduct = (slug: string) => rpc<P | null>("get_product", { p_key: slug });

function Gallery({ p }: { p: P }) {
  const all = [p.image, ...p.images].filter((x): x is string => Boolean(x));
  const [at, setAt] = useState(0);
  const [zoom, setZoom] = useState(false);
  const src = all[at] ?? null;
  return (
    <div className="space-y-3">
      <div className="panel relative overflow-hidden bg-white p-4 sm:p-8">
        <ProductImage src={src} alt={p.title} size={560} priority className="mx-auto aspect-square w-full max-w-md" />
        {src && (
          <button
            type="button"
            onClick={() => setZoom(true)}
            className="absolute bottom-3 right-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-[#7a889a] bg-white px-4 text-sm font-semibold text-[#061f42]"
          >
            <ZoomIn aria-hidden className="size-4" />
            {t("Enlarge")}
          </button>
        )}
      </div>
      {all.length > 1 && (
        <ul className="scroll-row flex gap-2 overflow-x-auto p-1">
          {all.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                aria-label={t("Photo {n} of {total}", { n: i + 1, total: all.length })}
                aria-current={i === at ? "true" : undefined}
                onClick={() => setAt(i)}
                className={`block overflow-hidden rounded-control border-2 bg-white ${i === at ? "border-brand" : "border-line"}`}
              >
                <ProductImage src={s} alt="" size={72} className="size-[4.5rem] p-1" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={zoom} onClose={() => setZoom(false)} title={p.title} size="lg">
        <ProductImage src={src} alt={p.title} size={1000} className="mx-auto w-full" />
      </Dialog>
    </div>
  );
}
function jsonLd(p: P, store: Storefront | undefined) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.title,
    ...(p.sku && { sku: p.sku }),
    ...(p.brand && { brand: { "@type": "Brand", name: p.brand } }),
    ...(p.image && { image: [p.image, ...p.images].map((i) => (i.startsWith("/") ? SITE_URL + i : i)) }),
    description: p.summary ?? p.description ?? p.title,
    // Ratings appear only when they come from real, approved customer reviews.
    ...(p.rating && {
      aggregateRating: { "@type": "AggregateRating", ratingValue: p.rating.average, reviewCount: p.rating.count },
    }),
    // A demonstration store must not advertise offers that cannot be bought.
    ...(store?.payment_mode === "live" && {
      offers: {
        "@type": "Offer",
        url: `${SITE_URL}/product/${p.slug}`,
        price: p.price,
        priceCurrency: store.currency,
        availability: `https://schema.org/${p.stock === "in" ? "InStock" : p.stock === "low" ? "LimitedAvailability" : "OutOfStock"}`,
      },
    }),
  };
}
/** On phones, keeps the price and button at hand while the main button and the footer are both out of view. */
function BuyBar({
  mainButton,
  title,
  price,
  onAdd,
}: {
  mainButton: RefObject<HTMLElement | null>;
  title: string;
  price: string;
  onAdd: () => void;
}) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const inView = new Set<Element>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) inView.add(e.target);
          else inView.delete(e.target);
        setShow(inView.size === 0);
      },
      { rootMargin: "-64px 0px -56px" },
    );
    for (const el of [mainButton.current, document.querySelector("footer")]) if (el) observer.observe(el);
    return () => observer.disconnect();
  }, [mainButton]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-buy-bar", show); // notifications move above the bar
    return () => document.documentElement.removeAttribute("data-buy-bar");
  }, [show]);
  if (!show) return null;
  return (
    <div className="no-print fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 flex items-center gap-3 border-t border-line bg-surface px-3 py-2 md:hidden">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">{title}</p>
        <p className="font-display font-bold">{price}</p>
      </div>
      <Button onClick={onAdd}>{t("Add to cart")}</Button>
    </div>
  );
}
export default function Product() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const { data: store } = useStorefront();
  const { data: p, error, loading, refetch } = useQuery<P | null>(productKey(slug), () => fetchProduct(slug));
  const [qty, setQty] = useState(1);
  const mainButton = useRef<HTMLDivElement>(null);
  const add = useAddToCart();
  const toggle = useToggleWishlist();
  const saved = wishlist.use().includes(p?.id ?? 0);
  const comparing = compare.use().ids.includes(p?.id ?? 0);
  const inCart = cart.use().items.find((i) => i.id === p?.id)?.qty ?? 0;
  const id = p?.id;
  useEffect(() => {
    setQty(1);
    if (id) {
      noteViewed(id);
      track("product_view", { productId: id, once: String(id) });
    }
  }, [id]);
  const crumbs = p
    ? [
        { name: t("Home"), path: "/" },
        ...(p.category ? [{ name: p.category.name, path: `/category/${p.category.slug}` }] : []),
        { name: p.title, path: `/product/${p.slug}` },
      ]
    : [];
  useSeo(
    p
      ? {
          title: p.title,
          description: (p.summary || p.description || p.title).slice(0, 155),
          path: `/product/${p.slug}`,
          image: p.image,
          type: "product",
          jsonLd: [jsonLd(p, store), breadcrumbLd(crumbs)],
        }
      : { title: p === null ? t("Product not found") : t("Product"), noindex: p === null },
  );

  if (error && p === undefined) return <ErrorState error={error} retry={() => void refetch()} />;
  if (loading) return <Loading label={t("Loading product")} />;
  if (!p) return <NotFound title={t("That product is no longer available")} />;
  if (slug !== p.slug) return <Navigate to={`/product/${p.slug}`} replace />; // older links used product numbers
  const canBuy = p.max_qty > 0 && (p.stock === "in" || p.stock === "low");
  const ship = store?.shipping[0];
  const buyNow = () => {
    if (!inCart) add(p, qty, p.max_qty);
    navigate("/checkout");
  };
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Breadcrumbs items={crumbs} />
        <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2 lg:gap-8">
          <Gallery p={p} />
          <div className="panel space-y-5 p-5 sm:p-7">
            <div className="space-y-2">
              <p className="text-sm text-muted">{p.brand}</p>
              <h1 className="text-2xl leading-tight sm:text-3xl">{p.title}</h1>
              {p.rating && (
                <a href="#reviews" className="inline-flex min-h-8 items-center">
                  <Stars value={p.rating.average} count={p.rating.count} />
                </a>
              )}
              {p.summary && <p className="text-muted">{p.summary}</p>}
            </div>
            {p.specs.length > 0 && (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-line py-4 text-sm">
                {p.specs.slice(0, 4).map((s) => (
                  <div key={s.label}>
                    <dt className="text-muted">{s.label}</dt>
                    <dd className="font-semibold">{s.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Price price={p.price} compareAt={p.compare_at} currency={store?.currency} large />
              <StockBadge stock={p.stock} />
            </div>
            {canBuy ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Quantity value={qty} max={p.max_qty} onChange={setQty} label={t("Quantity")} />
                  {p.max_qty <= 5 && (
                    <span className="text-sm text-muted">{t("Up to {n} per order", { n: p.max_qty })}</span>
                  )}
                </div>
                <div ref={mainButton} className="grid gap-3 xs:grid-cols-2">
                  <Button size="lg" onClick={() => add(p, qty, p.max_qty)}>
                    {t("Add to cart")}
                  </Button>
                  <Button size="lg" variant="secondary" onClick={buyNow}>
                    {t("Buy now")}
                  </Button>
                </div>
                {inCart > 0 && (
                  <p className="text-sm">
                    {t("{n} in your cart.", { n: inCart })}{" "}
                    <Link to="/cart" className="link">
                      {t("View cart")}
                    </Link>
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm">
                  {p.stock === "unavailable"
                    ? t("This product cannot be ordered online.")
                    : t(
                        "This is out of stock. Save it to your wishlist to check again later, or look at similar products below.",
                      )}
                </p>
                {p.stock === "unavailable" && (
                  <ButtonLink to="/contact" variant="secondary">
                    <Mail aria-hidden className="size-4" />
                    {t("Ask about this product")}
                  </ButtonLink>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-1 border-t border-line pt-3">
              <Button variant="ghost" className="!px-3" aria-pressed={saved} onClick={() => void toggle(p.id)}>
                <Heart aria-hidden className={`size-5 ${saved ? "fill-coral text-coral" : ""}`} />
                {saved ? t("Saved") : t("Save")}
              </Button>
              <Button variant="ghost" className="!px-3" aria-pressed={comparing} onClick={() => onCompare(p)}>
                <GitCompareArrows aria-hidden className="size-5" />
                {comparing ? t("Comparing") : t("Compare")}
              </Button>
              {comparing && (
                <Link to="/compare" className="link inline-flex min-h-11 items-center px-2 text-sm">
                  {t("View comparison")}
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.4fr_1fr] lg:gap-8">
        <section aria-labelledby="specs" className="panel p-5 sm:p-7">
          <h2 id="specs" className="text-xl">
            {t("Specifications")}
          </h2>
          {p.specs.length ? (
            <table className="mt-3 w-full text-sm">
              <tbody className="divide-y divide-line">
                {p.specs.map((s) => (
                  <tr key={s.label}>
                    <th scope="row" className="w-2/5 py-3 pr-4 text-left align-top font-normal text-muted">
                      {s.label}
                    </th>
                    <td className="py-3 font-medium">{s.value}</td>
                  </tr>
                ))}
                {p.sku && (
                  <tr>
                    <th scope="row" className="py-3 pr-4 text-left font-normal text-muted">
                      {t("Product code")}
                    </th>
                    <td className="py-3 font-medium">{p.sku}</td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <p className="mt-2 text-muted">{t("No specifications have been published for this product yet.")}</p>
          )}
          {p.description && p.description !== p.summary && (
            <div className="mt-6">
              <h2 className="text-xl">{t("Description")}</h2>
              <p className="mt-2 max-w-prose whitespace-pre-line leading-relaxed text-muted">{p.description}</p>
            </div>
          )}
        </section>
        <section aria-label={t("Delivery, returns and payment")} className="panel px-5 py-2 sm:px-7">
          <Accordion open title={t("Delivery")}>
            {ship && store ? (
              <p>
                {t("Available in {places}.", { places: store.countries.map((c) => countryName(c.code)).join(", ") })}{" "}
                {t("{name}: {price}.", { name: ship.name, price: formatMoney(ship.price, store.currency) })}{" "}
                {ship.free_over && t("Free from {over}.", { over: formatMoney(ship.free_over, store.currency) })}
              </p>
            ) : (
              <p>{t("Delivery options are shown at checkout.")}</p>
            )}{" "}
            <Link className="link" to="/shipping">
              {t("Delivery details")}
            </Link>
          </Accordion>
          <Accordion title={t("Returns")}>
            <p>
              {store?.return_window_days
                ? t("You can ask for a return within {n} days of delivery.", { n: store.return_window_days })
                : t("You can ask for a return from your order page after delivery.")}
            </p>
            <Link className="link" to="/returns">
              {t("How returns work")}
            </Link>
          </Accordion>
          <Accordion title={t("Payment")}>
            <p>
              {store?.payment_mode === "demo"
                ? t("This is a demonstration store, so no payment is taken.")
                : t("Payment options are shown at checkout.")}
            </p>
            <Link className="link" to="/payments">
              {t("Payment details")}
            </Link>
          </Accordion>
        </section>
      </div>
      <Reviews product={p} onChange={() => void refetch()} />
      {p.related.length > 0 && (
        <section aria-label={t("Similar products")}>
          <h2 className="mb-3 text-xl sm:text-2xl">{t("Similar products")}</h2>
          <ProductGrid items={p.related.slice(0, 4)} wide />
        </section>
      )}
      <RecentlyViewed exclude={p.id} />
      {canBuy && (
        <BuyBar
          mainButton={mainButton}
          title={p.title}
          price={formatMoney(p.price, store?.currency)}
          onAdd={() => add(p, qty, p.max_qty)}
        />
      )}
    </div>
  );
}
