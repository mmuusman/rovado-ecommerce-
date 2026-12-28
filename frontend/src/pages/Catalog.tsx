import { SearchX, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { GridSkeleton, ProductGrid } from "@/components/product/ProductCard";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Controls";
import { Dialog } from "@/components/ui/Dialog";
import { Breadcrumbs, EmptyState, ErrorState, PageHeading } from "@/components/ui/Feedback";
import { Checkbox, Field } from "@/components/ui/Field";
import {
  activeCount,
  catalogKey,
  fetchCatalog,
  PAGE_SIZE,
  parseFilters,
  SORTS,
  toParams,
  type Filters,
} from "@/lib/catalog";
import { formatMoney, t, tn } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { breadcrumbLd, useSeo } from "@/lib/seo";
import type { CatalogResult } from "@/lib/types";
import { useStorefront } from "@/state/storefront";
import NotFound from "./NotFound";

function FilterForm({
  f,
  facets,
  apply,
  idPrefix,
}: {
  f: Filters;
  facets: CatalogResult["facets"] | undefined;
  apply: (patch: Partial<Filters>) => void;
  idPrefix: string;
}) {
  const [min, setMin] = useState(f.min?.toString() ?? "");
  const [max, setMax] = useState(f.max?.toString() ?? "");
  useEffect(() => {
    setMin(f.min?.toString() ?? "");
    setMax(f.max?.toString() ?? "");
  }, [f.min, f.max]);
  const invalid = min !== "" && max !== "" && Number(min) > Number(max);
  const toNumber = (v: string) => (v === "" ? null : Math.max(0, Number(v)));
  const legend = "mb-1 font-display text-base font-bold";
  return (
    <div className="space-y-6">
      <Checkbox label={t("In stock only")} checked={f.inStock} onChange={(e) => apply({ inStock: e.target.checked })} />
      {Boolean(facets?.brands.length) && (
        <fieldset>
          <legend className={legend}>{t("Brand")}</legend>
          {facets!.brands.map((b) => (
            <Checkbox
              key={b.name}
              label={
                <>
                  {b.name} <span className="text-muted">({b.count})</span>
                </>
              }
              checked={f.brands.includes(b.name)}
              onChange={(e) =>
                apply({ brands: e.target.checked ? [...f.brands, b.name] : f.brands.filter((x) => x !== b.name) })
              }
            />
          ))}
        </fieldset>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid) apply({ min: toNumber(min), max: toNumber(max) });
        }}
      >
        <fieldset>
          <legend className={legend}>{t("Price")}</legend>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={t("From")}
              name={`${idPrefix}-min`}
              type="number"
              inputMode="numeric"
              min={0}
              value={min}
              placeholder={facets?.price_min?.toString()}
              onChange={(e) => setMin(e.target.value)}
            />
            <Field
              label={t("To")}
              name={`${idPrefix}-max`}
              type="number"
              inputMode="numeric"
              min={0}
              value={max}
              placeholder={facets?.price_max?.toString()}
              onChange={(e) => setMax(e.target.value)}
            />
          </div>
          {invalid && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {t("The lowest price must not be above the highest.")}
            </p>
          )}
          <Button type="submit" variant="secondary" className="mt-3 w-full">
            {t("Apply price")}
          </Button>
        </fieldset>
      </form>
      {facets?.has_ratings && (
        <fieldset>
          <legend className={legend}>{t("Customer rating")}</legend>
          <Checkbox
            label={t("4 stars and up")}
            checked={f.rating === 4}
            onChange={(e) => apply({ rating: e.target.checked ? 4 : null })}
          />
        </fieldset>
      )}
    </div>
  );
}

export default function Catalog() {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState(false);
  const { data: store, loading: storeLoading } = useStorefront();
  // Controls answer at once; the address follows, and stays the only lasting record of the filters.
  const [chosen, setChosen] = useState<Filters | null>(null);
  useEffect(() => setChosen(null), [params, slug]);
  const f = chosen ?? parseFilters(params, slug ?? null);
  const category = store?.categories.find((c) => c.slug === slug);
  const missing = Boolean(slug && store && !category);
  const { data, error, loading, fetching, refetch } = useQuery<CatalogResult>(
    missing ? null : catalogKey(f),
    () => fetchCatalog(f),
    { keepPrevious: true },
  );
  const base = slug ? `/category/${slug}` : "/search";
  const href = (n: Filters) => {
    const q = toParams(n, Boolean(slug)).toString();
    return q ? `${base}?${q}` : base;
  };
  const apply = (patch: Partial<Filters>) => {
    const next = { ...f, page: 1, ...patch };
    setChosen(next);
    setParams(toParams(next, Boolean(slug)), { preventScrollReset: true });
  };
  const cleared: Filters = { ...f, brands: [], min: null, max: null, inStock: false, rating: null, page: 1 };
  const title = category?.name ?? (f.q ? t("Results for “{q}”", { q: f.q }) : slug ? t("Products") : t("All products"));
  const crumbs = [
    { name: t("Home"), path: "/" },
    { name: slug ? title : t("Search"), path: base },
  ];
  const n = activeCount(f);
  const pages = data ? Math.ceil(data.total / PAGE_SIZE) : 1;
  useSeo({
    title: slug ? `${title}: compare specifications and prices` : title,
    path: base,
    noindex: !slug || params.size > 0,
    description: category
      ? category.description || `Compare ${category.name.toLowerCase()} by price, brand and specification at ROVADO.`
      : undefined,
    jsonLd: slug ? [breadcrumbLd(crumbs)] : undefined,
  });
  if (missing) return <NotFound title={t("We do not sell that category")} />;

  const chips: [string, Partial<Filters>][] = [
    ...f.brands.map((b): [string, Partial<Filters>] => [b, { brands: f.brands.filter((x) => x !== b) }]),
    ...(f.min !== null || f.max !== null
      ? [
          [
            f.min !== null && f.max !== null
              ? `${formatMoney(f.min)} – ${formatMoney(f.max)}`
              : f.min !== null
                ? t("From {p}", { p: formatMoney(f.min) })
                : t("Up to {p}", { p: formatMoney(f.max!) }),
            { min: null, max: null },
          ] as [string, Partial<Filters>],
        ]
      : []),
    ...(f.inStock ? [[t("In stock"), { inStock: false }] as [string, Partial<Filters>]] : []),
    ...(f.rating ? [[t("4 stars and up"), { rating: null }] as [string, Partial<Filters>]] : []),
  ];
  return (
    <div className="space-y-4">
      <Breadcrumbs items={crumbs} />
      <PageHeading title={title}>
        <span role="status">
          {data ? tn(data.total, "{n} product", "{n} products") : storeLoading || loading ? t("Loading products") : ""}
        </span>
      </PageHeading>
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
        <aside aria-label={t("Filters")} className="panel hidden p-5 md:block">
          <FilterForm f={f} facets={data?.facets} apply={apply} idPrefix="side" />
        </aside>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" className="md:hidden" onClick={() => setSheet(true)}>
              <SlidersHorizontal aria-hidden className="size-4" />
              {n ? t("Filters ({n})", { n }) : t("Filters")}
            </Button>
            {chips.map(([label, patch]) => (
              <button
                key={label}
                type="button"
                aria-label={t("Remove filter {name}", { name: label })}
                onClick={() => apply(patch)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-control bg-surface px-3.5 text-sm hover:border-ink"
              >
                {label}
                <X aria-hidden className="size-4" />
              </button>
            ))}
            {n > 0 && (
              <button
                type="button"
                className="min-h-11 px-2 text-sm font-semibold underline underline-offset-4"
                onClick={() => apply(cleared)}
              >
                {t("Clear all")}
              </button>
            )}
            <label className="ml-auto flex items-center gap-2 text-sm">
              <span className="sr-only sm:not-sr-only">{t("Sort by")}</span>
              <select
                value={f.sort}
                onChange={(e) => apply({ sort: e.target.value })}
                className="min-h-11 rounded-control border border-control bg-surface px-3 text-base sm:text-sm"
              >
                {SORTS.filter(([s]) => s !== "rating" || data?.facets.has_ratings).map(([v, label]) => (
                  <option key={v} value={v}>
                    {t(label)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error && !data ? (
            <ErrorState error={error} retry={() => void refetch()} />
          ) : loading || !data ? (
            <GridSkeleton />
          ) : data.items.length ? (
            <div className={fetching && data ? "transition-opacity" : ""} aria-busy={fetching}>
              <ProductGrid items={data.items} level="h2" eager={4} />
            </div>
          ) : (
            <EmptyState
              icon={SearchX}
              title={f.q ? t("Nothing matches “{q}”", { q: f.q }) : t("No products match these filters")}
              action={
                n > 0 ? (
                  <Button onClick={() => apply(cleared)}>{t("Clear filters")}</Button>
                ) : (
                  <ButtonLink to="/search">{t("See all products")}</ButtonLink>
                )
              }
            >
              {n > 0
                ? t("Remove a filter to see more products.")
                : t("Check the spelling, or try a brand name such as Apple or a spec such as 16GB.")}
            </EmptyState>
          )}
          {data && <Pagination page={f.page} pages={pages} hrefFor={(p) => href({ ...f, page: p })} />}
        </div>
      </div>
      <Dialog
        open={sheet}
        onClose={() => setSheet(false)}
        title={t("Filters")}
        footer={
          <>
            <Button variant="secondary" disabled={!n} onClick={() => apply(cleared)}>
              {t("Clear all")}
            </Button>
            <Button onClick={() => setSheet(false)}>
              {data ? tn(data.total, "Show {n} product", "Show {n} products") : t("Show products")}
            </Button>
          </>
        }
      >
        <FilterForm f={f} facets={data?.facets} apply={apply} idPrefix="sheet" />
      </Dialog>
    </div>
  );
}
