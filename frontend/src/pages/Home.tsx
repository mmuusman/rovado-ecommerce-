import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { GridSkeleton, ProductGrid } from "@/components/product/ProductCard";
import { ProductImage } from "@/components/product/ProductImage";
import { RecentlyViewed } from "@/components/product/RecentlyViewed";
import { buttonClass } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/Feedback";
import { collectionKey, fetchCollection } from "@/lib/catalog";
import { countryName, formatMoney, t, tn } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { SITE_URL, useSeo } from "@/lib/seo";
import type { CatalogResult } from "@/lib/types";
import { useStorefront } from "@/state/storefront";

export const HOME_COLLECTIONS = [
  ["featured", 8],
  ["new", 4],
  ["popular", 4],
  ["offers", 4],
] as const;
const useCollection = (c: (typeof HOME_COLLECTIONS)[number][0], n: number) =>
  useQuery<CatalogResult>(collectionKey(c, n), () => fetchCollection(c, n));

function Section({
  title,
  to,
  link,
  items,
}: {
  title: string;
  to: string;
  link: string;
  items: CatalogResult["items"] | undefined;
}) {
  if (!items?.length) return null; // a section with nothing to show is left out rather than filled
  return (
    <section aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="text-xl sm:text-2xl">{title}</h2>
        <Link to={to} className="link inline-flex min-h-11 items-center text-sm">
          {link}
        </Link>
      </div>
      <ProductGrid items={items} wide />
    </section>
  );
}
export default function Home() {
  const { data: store } = useStorefront();
  const featured = useCollection("featured", 8);
  const fresh = useCollection("new", 4);
  const popular = useCollection("popular", 4);
  const offers = useCollection("offers", 4);
  useSeo({
    title: "ROVADO: phones and laptops with the specs up front",
    description:
      "Compare phones and laptops by price, brand and specification. Clear prices, live stock and no surprises at checkout.",
    path: "/",
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "ROVADO",
        url: SITE_URL,
        potentialAction: {
          "@type": "SearchAction",
          target: `${SITE_URL}/search?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
    ],
  });
  const hero = featured.data?.items.find((p) => p.image && p.stock !== "out");
  const pictures = new Map(
    (featured.data?.items ?? []).map((p): [string | undefined, string | null] => [p.category?.slug, p.image]).reverse(),
  );
  const ship = store?.shipping[0];
  return (
    <div className="space-y-10">
      <section className="on-dark relative grid grid-cols-1 overflow-hidden rounded-panel bg-navy text-white md:grid-cols-[1.1fr_1fr]">
        <div className="flex flex-col justify-center gap-5 px-5 py-8 sm:px-10 sm:py-14">
          <h1 className="text-[2rem] leading-[1.08] sm:text-5xl">{t("Phones and laptops, with the specs up front")}</h1>
          <p className="max-w-md text-white/85 sm:text-lg">
            {t("See the processor, memory, screen and price before you click. Put up to four side by side.")}
          </p>
          <div className="flex flex-wrap gap-3">
            {store?.categories.map((c, i) => (
              <Link
                key={c.slug}
                to={`/category/${c.slug}`}
                className={buttonClass(
                  "primary",
                  "lg",
                  i === 0
                    ? "!bg-white !text-[#061f42] hover:!bg-white/90"
                    : "!border !border-white/60 !bg-transparent !text-white hover:!bg-white/10",
                )}
              >
                {t("Shop {name}", { name: c.name.toLowerCase() })}
              </Link>
            ))}
          </div>
        </div>
        {/* The slope repeats the cut in the ROVADO mark. */}
        <div className="relative min-h-64 bg-white [clip-path:polygon(0_12%,100%_0,100%_100%,0_100%)] md:min-h-[26rem] md:[clip-path:polygon(18%_0,100%_0,100%_100%,0_100%)]">
          <div
            aria-hidden
            className="absolute bottom-0 left-0 size-24 bg-[#ff5a45] [clip-path:polygon(0_0,100%_100%,0_100%)] md:size-40"
          />
          {hero && (
            <Link
              to={`/product/${hero.slug}`}
              className="absolute inset-0 grid place-items-center p-8 text-[#061f42] md:pl-24"
            >
              <ProductImage
                src={hero.image}
                alt=""
                size={420}
                priority
                className="max-h-48 w-auto max-w-full md:max-h-72"
              />
              <span className="absolute bottom-3 right-4 max-w-[60%] text-right text-sm font-semibold">
                <span className="line-clamp-2">{hero.title}</span>
                <span>{formatMoney(hero.price, store?.currency)}</span>
              </span>
            </Link>
          )}
        </div>
      </section>

      {store && store.categories.length > 0 && (
        <nav aria-label={t("Categories")}>
          <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4">
            {store.categories.map((c) => (
              <li key={c.slug}>
                <Link
                  to={`/category/${c.slug}`}
                  className="panel flex items-center gap-[16px] overflow-hidden pr-[16px] hover:border-control"
                >
                  <ProductImage
                    src={pictures.get(c.slug) ?? null}
                    alt=""
                    size={96}
                    className="size-[96px] shrink-0 p-2"
                  />
                  <span className="min-w-0 flex-1 hyphens-auto [overflow-wrap:anywhere]">
                    <span className="block font-display text-lg font-bold">{c.name}</span>
                    <span className="text-sm text-muted">{tn(c.count, "{n} product", "{n} products")}</span>
                  </span>
                  <ArrowRight aria-hidden className="size-5" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {featured.error && !featured.data ? (
        <ErrorState error={featured.error} retry={() => void featured.refetch()} />
      ) : featured.loading ? (
        <GridSkeleton wide />
      ) : (
        <Section title={t("Featured")} to="/search" link={t("See all products")} items={featured.data?.items} />
      )}
      <Section title={t("New arrivals")} to="/search?sort=newest" link={t("See newest")} items={fresh.data?.items} />
      <Section title={t("Popular choices")} to="/search" link={t("See all products")} items={popular.data?.items} />
      <Section title={t("Current offers")} to="/deals" link={t("See all offers")} items={offers.data?.items} />
      <RecentlyViewed />
      {store && (
        <section aria-label={t("How buying works")} className="panel grid grid-cols-1 gap-6 p-5 sm:grid-cols-3 sm:p-7">
          <div>
            <h2 className="text-base">{t("Delivery")}</h2>
            <p className="mt-1 text-sm text-muted">
              {ship
                ? `${t("We deliver to {places}.", { places: store.countries.map((c) => countryName(c.code)).join(", ") })} ${ship.free_over ? t("{price} per order, free from {over}.", { price: formatMoney(ship.price, store.currency), over: formatMoney(ship.free_over, store.currency) }) : ""}`
                : t("Delivery options are not available yet.")}{" "}
              <Link className="link" to="/shipping">
                {t("Delivery details")}
              </Link>
            </p>
          </div>
          <div>
            <h2 className="text-base">{t("Returns")}</h2>
            <p className="mt-1 text-sm text-muted">
              {store.return_window_days
                ? t("You can ask for a return within {n} days of delivery.", { n: store.return_window_days })
                : t("You can ask for a return from your order page.")}{" "}
              <Link className="link" to="/returns">
                {t("How returns work")}
              </Link>
            </p>
          </div>
          <div>
            <h2 className="text-base">{t("Your order")}</h2>
            <p className="mt-1 text-sm text-muted">
              {t("Follow every step from your account, or with your order number and email.")}{" "}
              <Link className="link" to="/track">
                {t("Track an order")}
              </Link>
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
