import { fetchByIds } from "@/lib/catalog";
import { t } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import type { CatalogResult } from "@/lib/types";
import { recentlyViewed } from "@/state/lists";
import { ProductGrid } from "./ProductCard";

export function RecentlyViewed({ exclude }: { exclude?: number }) {
  const ids = recentlyViewed
    .use()
    .filter((i) => i !== exclude)
    .slice(0, 4);
  const { data } = useQuery<CatalogResult>(ids.length ? `ids:${ids.join(",")}` : null, () => fetchByIds(ids));
  if (!data?.items.length) return null;
  return (
    <section aria-label={t("Recently viewed")}>
      <h2 className="mb-3 text-xl sm:text-2xl">{t("Recently viewed")}</h2>
      <ProductGrid items={data.items} wide />
    </section>
  );
}
