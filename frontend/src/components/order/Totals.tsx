import type { ReactNode } from "react";
import { formatMoney, t } from "@/lib/i18n";

interface Amounts {
  currency: string;
  subtotal: number;
  discount: number;
  shipping: number | null;
  tax: number | null;
  total: number;
}
/** Every amount shown here was calculated by the database. */
export function Totals({
  a,
  coupon,
  method,
  pending,
  taxes,
}: {
  a: Amounts;
  coupon?: string | null;
  method?: string | null;
  pending?: boolean;
  taxes?: { name: string; amount: number }[] | null;
}) {
  const row = (label: ReactNode, value: string, cls = "") => (
    <div className={`flex justify-between gap-4 ${cls}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
  return (
    <dl className="space-y-2 text-sm">
      {row(t("Items"), formatMoney(a.subtotal, a.currency))}
      {a.discount > 0 &&
        row(
          <>
            {t("Discount")}
            {coupon && ` (${coupon})`}
          </>,
          `−${formatMoney(a.discount, a.currency)}`,
          "font-medium text-brand-strong",
        )}
      {row(
        method ?? t("Delivery"),
        pending || a.shipping === null
          ? t("Shown at checkout")
          : a.shipping === 0
            ? t("Free")
            : formatMoney(a.shipping, a.currency),
      )}
      {taxes?.length
        ? taxes.map((x) => (
            <div key={x.name} className="flex justify-between gap-4">
              <dt>{x.name}</dt>
              <dd className="tabular-nums">{formatMoney(x.amount, a.currency)}</dd>
            </div>
          ))
        : Boolean(a.tax) && row(t("Tax"), formatMoney(a.tax!, a.currency))}
      {row(
        pending ? t("Total so far") : t("Total"),
        `${formatMoney(a.total, a.currency)} ${a.currency}`,
        "border-t border-line pt-3 font-display text-lg font-bold",
      )}
    </dl>
  );
}
