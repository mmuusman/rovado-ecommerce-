import { useState } from "react";
import { Link } from "react-router-dom";
import { Table } from "@/components/ui/Controls";
import { Alert, PageHeading } from "@/components/ui/Feedback";
import { rpc } from "@/lib/api";
import { formatMoney, formatNumber, t } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import { useStorefront } from "@/state/storefront";
import { Result } from "./kit";

interface Metrics {
  revenue: number;
  orders: number;
  demo_orders: number;
  demo_value: number;
  customers: number;
  products: number;
  to_fulfil: number;
  open_returns: number;
  open_support: number;
  pending_reviews: number;
  open_alerts: number;
  low_stock: { id: number; title: string; stock: number }[];
  daily: { day: string; orders: number }[];
  funnel: Record<string, number>;
}
const FUNNEL: [string, string][] = [
  ["product_view", "Viewed a product"],
  ["add_to_cart", "Added to cart"],
  ["checkout_start", "Started checkout"],
  ["purchase", "Placed an order"],
  ["checkout_failure", "Had a checkout error"],
];
export default function Dashboard() {
  const [days, setDays] = useState(30);
  const { data: store } = useStorefront();
  const q = useQuery<Metrics>(`admin:metrics:${days}`, () => rpc("admin_metrics", { p_days: days }), {
    keepPrevious: true,
    staleMs: 30_000,
  });
  useSeo({ title: t("Overview"), noindex: true });
  return (
    <>
      <PageHeading
        title={t("Overview")}
        actions={
          <label className="text-sm font-semibold">
            {t("Period")}{" "}
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="ml-2 min-h-11 rounded-control border border-control bg-surface px-3"
            >
              {[7, 30, 90, 365].map((d) => (
                <option key={d} value={d}>
                  {t("Last {n} days", { n: d })}
                </option>
              ))}
            </select>
          </label>
        }
      />
      <Result q={q}>
        {(m) => {
          const todo: [string, number, string][] = [
            ["Orders to fulfil", m.to_fulfil, "/admin/orders?status=open"],
            ["Payment alerts", m.open_alerts, "/admin/orders?status=alerts"],
            ["Open returns", m.open_returns, "/admin/returns"],
            ["Open messages", m.open_support, "/admin/support"],
            ["Reviews to check", m.pending_reviews, "/admin/reviews"],
          ];
          const max = Math.max(1, ...m.daily.map((d) => d.orders));
          const total = m.daily.reduce((n, d) => n + d.orders, 0);
          return (
            <>
              {store?.payment_mode === "demo" && (
                <Alert tone="warn">
                  {t(
                    "The store is in demonstration mode. In this period it received {n} demonstration orders worth {v}; none of it is revenue.",
                    { n: m.demo_orders, v: formatMoney(m.demo_value) },
                  )}
                </Alert>
              )}
              <section aria-labelledby="todo">
                <h2 id="todo" className="mb-2 text-lg">
                  {t("Needs attention")}
                </h2>
                <ul className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                  {todo.map(([label, n, to]) => (
                    <li key={label}>
                      <Link
                        to={to}
                        className={`panel block h-full p-4 hover:border-control ${n ? "border-warn/60" : ""}`}
                      >
                        <span className="block font-display text-2xl font-bold tabular-nums">{formatNumber(n)}</span>
                        <span className="text-sm text-muted">{t(label)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
              <dl className="panel grid grid-cols-2 gap-5 p-5 lg:grid-cols-4">
                {(
                  [
                    ["Revenue received", formatMoney(m.revenue, store?.currency)],
                    ["Orders", formatNumber(m.orders)],
                    ["Customer accounts", formatNumber(m.customers)],
                    ["Products on sale", formatNumber(m.products)],
                  ] as const
                ).map(([l, v]) => (
                  <div key={l}>
                    <dt className="text-sm text-muted">{t(l)}</dt>
                    <dd className="font-display text-xl font-bold tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              <section aria-labelledby="daily" className="panel p-5">
                <h2 id="daily" className="text-lg">
                  {t("Orders per day")}
                </h2>
                <p className="mb-4 text-sm text-muted">
                  {t("{n} orders in this period, including demonstration orders. Busiest day: {max}.", {
                    n: total,
                    max: total ? max : 0,
                  })}
                </p>
                <div aria-hidden className="flex h-28 items-end gap-px border-b border-line">
                  {m.daily.map((d) => (
                    <div
                      key={d.day}
                      title={`${d.day}: ${d.orders}`}
                      className="min-w-0 flex-1 rounded-t-sm bg-brand"
                      style={{ height: `${(d.orders / max) * 100}%` }}
                    />
                  ))}
                </div>
              </section>
              <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
                <section aria-labelledby="stock">
                  <h2 id="stock" className="mb-2 text-lg">
                    {t("Low stock")}
                  </h2>
                  {m.low_stock.length ? (
                    <ul className="panel divide-y divide-line">
                      {m.low_stock.map((p) => (
                        <li key={p.id}>
                          <Link
                            to={`/admin/products/${p.id}`}
                            className="flex min-h-12 items-center justify-between gap-4 px-4 text-sm hover:bg-sunken"
                          >
                            <span className="truncate">{p.title}</span>
                            <strong className={p.stock ? "" : "text-danger"}>{p.stock}</strong>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="panel p-4 text-sm text-muted">{t("Every product has more than 5 in stock.")}</p>
                  )}
                </section>
                <section aria-labelledby="steps">
                  <h2 id="steps" className="mb-2 text-lg">
                    {t("Shopping steps")}
                  </h2>
                  <Table caption={t("Visitors who agreed to be counted, by step")} head={[t("Step"), t("Visitors")]}>
                    {FUNNEL.map(([k, l]) => (
                      <tr key={k}>
                        <td>{t(l)}</td>
                        <td className="tabular-nums">{formatNumber(m.funnel[k] ?? 0)}</td>
                      </tr>
                    ))}
                  </Table>
                  <p className="mt-2 text-sm text-muted">{t("Only visitors who allowed counting are included.")}</p>
                </section>
              </div>
            </>
          );
        }}
      </Result>
    </>
  );
}
