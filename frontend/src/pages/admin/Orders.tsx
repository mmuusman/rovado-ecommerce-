import { useRef, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useReauth } from "@/components/Reauth";
import { OrderBadge, orderLabel, ORDER_STATUSES, PaymentBadge } from "@/components/order/status";
import { Totals } from "@/components/order/Totals";
import { Button } from "@/components/ui/Button";
import { Table } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Alert, Badge, Breadcrumbs, PageHeading, type BadgeTone } from "@/components/ui/Feedback";
import { Field, SelectField, TextareaField } from "@/components/ui/Field";
import { rpc, serverApi } from "@/lib/api";
import { countryName, formatDateTime, formatMoney, t } from "@/lib/i18n";
import { invalidate, setQueryData, useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import { uuid } from "@/lib/storage";
import type { AdminOrder } from "@/lib/types";
import { Timeline } from "@/pages/Order";
import { useAuth } from "@/state/auth";
import { likeTerm, PAGE, Pager, Result, useAct, useList } from "./kit";

interface Row {
  id: number;
  public_ref: string;
  email: string | null;
  status: string;
  payment_status: string;
  total: number;
  currency: string;
  created_at: string;
  is_demo: boolean;
}
export function AdminOrders() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "",
    status = params.get("status") ?? "",
    page = Math.max(1, Number(params.get("page")) || 1);
  useSeo({ title: t("Orders"), noindex: true });
  const list = useList<Row>(`orders:${q}:${status}:${page}`, async (s) => {
    let b = s
      .from("orders")
      .select("id,public_ref,email,status,payment_status,total,currency,created_at,is_demo", { count: "exact" });
    if (status === "open") b = b.in("status", ["pending", "paid", "processing"]);
    else if (status === "alerts") {
      const { data } = await s.from("order_alerts").select("order_id").is("resolved_at", null);
      b = b.in("id", (data ?? []).map((a) => a.order_id as number).concat(0));
    } else if (status) b = b.eq("status", status);
    if (likeTerm(q)) b = b.or(`public_ref.ilike.*${likeTerm(q)}*,email.ilike.*${likeTerm(q)}*`);
    return b.order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  });
  const go = (patch: Record<string, string>) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries({ page: "", ...patch }))
      if (v) n.set(k, v);
      else n.delete(k);
    setParams(n);
  };
  return (
    <>
      <PageHeading title={t("Orders")} />
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go({ q: String(new FormData(e.currentTarget).get("q")) });
        }}
        className="flex flex-wrap items-end gap-3"
      >
        <Field
          className="min-w-[min(15rem,100%)] flex-1"
          label={t("Order number or email")}
          name="q"
          type="search"
          key={q}
          defaultValue={q}
        />
        <SelectField label={t("Status")} value={status} onChange={(e) => go({ status: e.target.value })}>
          <option value="">{t("All")}</option>
          <option value="open">{t("To fulfil")}</option>
          <option value="alerts">{t("With payment alerts")}</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {orderLabel(s)}
            </option>
          ))}
        </SelectField>
        <Button type="submit" variant="secondary">
          {t("Search")}
        </Button>
      </form>
      <Result q={list}>
        {({ items, total }) => (
          <>
            <Table
              caption={t("Orders")}
              head={[t("Order"), t("Placed"), t("Customer"), t("Status"), t("Payment"), t("Total")]}
            >
              {items.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link to={`/admin/orders/${o.id}`} className="link">
                      {o.public_ref}
                    </Link>
                    {o.is_demo && (
                      <>
                        {" "}
                        <Badge tone="warn">{t("Demo")}</Badge>
                      </>
                    )}
                  </td>
                  <td className="whitespace-nowrap">{formatDateTime(o.created_at)}</td>
                  <td>{o.email ?? "–"}</td>
                  <td>
                    <OrderBadge status={o.status} />
                  </td>
                  <td>
                    <PaymentBadge status={o.payment_status} />
                  </td>
                  <td className="tabular-nums">{formatMoney(o.total, o.currency)}</td>
                </tr>
              ))}
              {!items.length && (
                <tr>
                  <td colSpan={6} className="text-center text-muted">
                    {t("No orders match.")}
                  </td>
                </tr>
              )}
            </Table>
            <Pager page={page} total={total} onPage={(p) => go({ page: String(p) })} />
          </>
        )}
      </Result>
    </>
  );
}

const EMAIL_KINDS: Record<string, string> = {
  order_received: "Order received",
  order_paid: "Payment received",
  payment_failed: "Payment not completed",
  order_shipped: "Shipped",
  order_delivered: "Delivered",
  order_cancelled: "Cancelled",
  refund_made: "Refund made",
  return_requested: "Return requested",
  return_approved: "Return approved",
  return_rejected: "Return declined",
  return_received: "Return received",
};
const EMAIL_STATES: Record<AdminOrder["emails"][number]["status"], [string, BadgeTone]> = {
  queued: ["Waiting", "neutral"],
  sending: ["Sending", "neutral"],
  accepted: ["Handed over", "ok"],
  failed: ["Not sent", "danger"],
  expired: ["Too old to send", "warn"],
};
export function AdminOrderDetail() {
  const { id } = useParams();
  const oid = Number(id);
  const key = `admin:order:${oid}`;
  const { can } = useAuth();
  const guard = useReauth();
  const { busy, run } = useAct();
  const q = useQuery<AdminOrder>(key, () => rpc("admin_order", { p_id: oid }), { staleMs: 10_000 });
  const [dialog, setDialog] = useState<"ship" | "refund" | "cancel" | "cash" | null>(null);
  const refundKey = useRef(uuid());
  useSeo({ title: q.data ? t("Order {ref}", { ref: q.data.ref }) : t("Order"), noindex: true });
  const change = (fn: () => Promise<AdminOrder>, done: string) =>
    run(async () => {
      try {
        setQueryData(key, await fn());
        invalidate("admin:orders");
        invalidate("admin:metrics");
      } catch (e) {
        void q.refetch();
        throw e;
      }
    }, done);
  const move = (status: string, extra: Record<string, unknown> = {}) =>
    change(() => rpc("admin_update_order", { p_id: oid, p_status: status, ...extra }), t("Order updated"));
  const NEXT: Record<string, string> = {
    processing: t("Start preparing"),
    shipped: t("Mark as shipped"),
    out_for_delivery: t("Mark as out for delivery"),
    delivered: t("Mark as delivered"),
  };
  return (
    <Result q={q}>
      {(o) => {
        const left = o.total - (o.refunds ?? []).filter((r) => r.status !== "failed").reduce((n, r) => n + r.amount, 0);
        const steps = o.next_statuses.filter((s) => s !== "cancelled" && o.status !== "payment_pending");
        const a = o.shipping_address;
        const canRefund =
          can("refunds.manage") &&
          !o.is_demo &&
          ["paid", "partially_refunded", "refund_pending"].includes(o.payment_status) &&
          left > 0;
        return (
          <>
            <Breadcrumbs
              items={[
                { name: t("Orders"), path: "/admin/orders" },
                { name: o.ref, path: `/admin/orders/${id}` },
              ]}
            />
            <PageHeading title={o.ref}>
              <span className="flex flex-wrap gap-2">
                <OrderBadge status={o.status} />
                <PaymentBadge status={o.payment_status} />
                {o.is_demo && <Badge tone="warn">{t("Demonstration order")}</Badge>}
              </span>
            </PageHeading>
            {o.alerts
              .filter((x) => !x.resolved_at)
              .map((x) => (
                <Alert
                  key={x.id}
                  tone="danger"
                  title={t("Payment needs review: {kind}", { kind: x.kind.replaceAll("_", " ") })}
                >
                  <p>{x.detail}</p>
                  {can("refunds.manage") && (
                    <Button
                      variant="secondary"
                      busy={busy}
                      className="mt-2"
                      onClick={() =>
                        void change(async () => {
                          await rpc("admin_resolve_alert", { p_alert_id: x.id });
                          return rpc("admin_order", { p_id: oid });
                        }, t("Alert resolved"))
                      }
                    >
                      {t("Mark as resolved")}
                    </Button>
                  )}
                </Alert>
              ))}
            <section aria-label={t("Actions")} className="no-print flex flex-wrap gap-3">
              {can("orders.fulfil") &&
                steps.map((s) => (
                  <Button key={s} busy={busy} onClick={() => (s === "shipped" ? setDialog("ship") : void move(s))}>
                    {NEXT[s] ?? orderLabel(s)}
                  </Button>
                ))}
              {can("refunds.manage") &&
                o.payment_method === "cod" &&
                !o.is_demo &&
                o.payment_status === "due_on_delivery" &&
                !["cancelled", "failed"].includes(o.status) && (
                  <Button variant="secondary" onClick={() => setDialog("cash")}>
                    {t("Confirm cash received")}
                  </Button>
                )}
              {canRefund && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    refundKey.current = uuid();
                    setDialog("refund");
                  }}
                >
                  {t("Refund")}
                </Button>
              )}
              {can("orders.cancel") &&
                o.next_statuses.includes("cancelled") &&
                !["paid", "partially_refunded", "refund_pending"].includes(o.payment_status) && (
                  <Button variant="danger" onClick={() => setDialog("cancel")}>
                    {t("Cancel order")}
                  </Button>
                )}
            </section>
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <div className="space-y-5">
                <Table caption={t("Items")} head={[t("Item"), t("Product code"), t("Quantity"), t("Price")]}>
                  {o.items.map((i, n) => (
                    <tr key={n}>
                      <td>{i.title}</td>
                      <td>{i.sku ?? "–"}</td>
                      <td>{i.qty}</td>
                      <td className="tabular-nums">{formatMoney(i.price, o.currency)}</td>
                    </tr>
                  ))}
                </Table>
                <section aria-label={t("Amounts")} className="panel p-5">
                  <Totals a={o} coupon={o.coupon_code} method={o.shipping_method} />
                </section>
                <section aria-labelledby="pay">
                  <h2 id="pay" className="mb-2 text-lg">
                    {t("Payments and refunds")}
                  </h2>
                  <Table
                    caption={t("Payments and refunds")}
                    head={[t("Type"), t("Amount"), t("Status"), t("Reference"), t("Date")]}
                  >
                    {o.payments.map((p) => (
                      <tr key={p.id}>
                        <td>
                          {t("Payment")}, {p.provider}
                        </td>
                        <td className="tabular-nums">{formatMoney(p.amount, p.currency)}</td>
                        <td>{p.status}</td>
                        <td className="break-all">{p.provider_ref}</td>
                        <td>{formatDateTime(p.created_at)}</td>
                      </tr>
                    ))}
                    {o.refunds?.map((r) => (
                      <tr key={r.created_at}>
                        <td>{t("Refund")}</td>
                        <td className="tabular-nums">−{formatMoney(r.amount, o.currency)}</td>
                        <td>{r.status}</td>
                        <td>–</td>
                        <td>{formatDateTime(r.created_at)}</td>
                      </tr>
                    ))}
                    {!o.payments.length && !o.refunds?.length && (
                      <tr>
                        <td colSpan={5} className="text-muted">
                          {t("No money has been recorded for this order.")}
                        </td>
                      </tr>
                    )}
                  </Table>
                </section>
                <section aria-labelledby="notes" className="panel space-y-4 p-5">
                  <h2 id="notes" className="text-lg">
                    {t("Internal notes")}
                  </h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = e.currentTarget;
                      void change(
                        () => rpc("admin_add_order_note", { p_id: oid, p_body: new FormData(f).get("body") }),
                        t("Note added"),
                      ).then((ok) => ok && f.reset());
                    }}
                    className="space-y-3"
                  >
                    <TextareaField
                      label={t("New note")}
                      name="body"
                      required
                      maxLength={2000}
                      rows={2}
                      hint={t("Customers cannot see notes.")}
                    />
                    <Button type="submit" variant="secondary" busy={busy}>
                      {t("Add note")}
                    </Button>
                  </form>
                  <ul className="space-y-3 text-sm">
                    {o.internal_notes.map((n, i) => (
                      <li key={i}>
                        <p className="whitespace-pre-line">{n.body}</p>
                        <p className="text-muted">
                          {n.author ?? t("Staff")}, {formatDateTime(n.at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
              <div className="space-y-5">
                <section aria-labelledby="who" className="panel space-y-2 p-5 text-sm">
                  <h2 id="who" className="text-lg">
                    {t("Customer")}
                  </h2>
                  <p className="break-words">{o.email ?? "–"}</p>
                  {a && (
                    <address className="not-italic leading-relaxed">
                      {[
                        a.full_name,
                        a.line1,
                        a.line2,
                        [a.city, a.region, a.postal_code].filter(Boolean).join(", "),
                        a.country && countryName(a.country),
                        a.phone,
                      ]
                        .filter(Boolean)
                        .map((l) => (
                          <span key={l} className="block">
                            {l}
                          </span>
                        ))}
                    </address>
                  )}
                  {o.notes && (
                    <p className="border-t border-line pt-2">
                      {t("Delivery notes")}: {o.notes}
                    </p>
                  )}
                </section>
                {o.emails.length > 0 && (
                  <section aria-labelledby="mails" className="panel space-y-3 p-5 text-sm">
                    <h2 id="mails" className="text-lg">
                      {t("Emails to the customer")}
                    </h2>
                    <ul className="space-y-3">
                      {o.emails.map((m) => (
                        <li key={m.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {t(EMAIL_KINDS[m.kind] ?? m.kind.replaceAll("_", " "))}
                            <span className="block text-muted">{formatDateTime(m.at)}</span>
                          </span>
                          <Badge tone={EMAIL_STATES[m.status][1]}>{t(EMAIL_STATES[m.status][0])}</Badge>
                          {(m.status === "failed" || m.status === "expired") && can("orders.fulfil") && (
                            <Button
                              variant="secondary"
                              busy={busy}
                              onClick={() =>
                                void change(async () => {
                                  await rpc("admin_retry_order_email", { p_id: m.id });
                                  return rpc("admin_order", { p_id: oid });
                                }, t("The email will be sent again"))
                              }
                            >
                              {t("Send again")}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p className="text-muted">
                      {t("“Handed over” means the email service accepted it, not that it was read.")}
                    </p>
                  </section>
                )}
                <section aria-labelledby="hist" className="panel p-5">
                  <h2 id="hist" className="mb-4 text-lg">
                    {t("History")}
                  </h2>
                  <Timeline history={o.history} />
                  {o.tracking_number && (
                    <p className="mt-3 text-sm">
                      {o.carrier}: {o.tracking_number}
                    </p>
                  )}
                </section>
              </div>
            </div>
            <Dialog open={dialog === "ship"} onClose={() => setDialog(null)} title={t("Mark as shipped")} size="sm">
              <form
                onSubmit={(e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  const v = new FormData(e.currentTarget);
                  void move("shipped", {
                    p_carrier: v.get("carrier"),
                    p_tracking_number: v.get("tracking"),
                    p_note: v.get("note"),
                  }).then((ok) => ok && setDialog(null));
                }}
                className="space-y-4"
              >
                <Field label={t("Courier")} name="carrier" optional maxLength={80} />
                <Field label={t("Tracking number")} name="tracking" optional maxLength={80} />
                <Field
                  label={t("Message for the customer")}
                  name="note"
                  optional
                  maxLength={500}
                  hint={t("Shown on the order page.")}
                />
                <Button type="submit" busy={busy} className="w-full">
                  {t("Mark as shipped")}
                </Button>
              </form>
            </Dialog>
            <Dialog open={dialog === "refund"} onClose={() => setDialog(null)} title={t("Refund")} size="sm">
              <form
                onSubmit={(e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  const v = new FormData(e.currentTarget);
                  void run(async () => {
                    const r = await guard(() =>
                      rpc<{ refund_id: string; provider: string }>("admin_request_refund", {
                        p_id: oid,
                        p_amount: Number(v.get("amount")),
                        p_reason: v.get("reason"),
                        p_idempotency_key: refundKey.current,
                      }),
                    );
                    if (r.provider === "stripe") await serverApi("/api/payments/refund", { refund_id: r.refund_id });
                  }, t("Refund recorded")).then((ok) => {
                    void q.refetch();
                    if (ok) setDialog(null);
                  });
                }}
                className="space-y-4"
              >
                <Field
                  label={t("Amount ({currency})", { currency: o.currency })}
                  name="amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={left}
                  defaultValue={left}
                  required
                  hint={t("Up to {n} can be refunded.", { n: formatMoney(left, o.currency) })}
                />
                <Field label={t("Reason")} name="reason" required minLength={3} maxLength={500} />
                <p className="text-sm text-muted">
                  {o.payment_method === "cod"
                    ? t("Return the cash yourself first. This records that it was done.")
                    : t(
                        "The money is returned through the payment provider. The order shows it as complete once the provider confirms.",
                      )}
                </p>
                <Button type="submit" busy={busy} className="w-full">
                  {t("Refund")}
                </Button>
              </form>
            </Dialog>
            <ConfirmDialog
              open={dialog === "cancel"}
              onClose={() => setDialog(null)}
              title={t("Cancel this order?")}
              body={t("The items go back on sale. This cannot be undone.")}
              confirm={t("Cancel order")}
              danger
              onConfirm={async () => {
                await move("cancelled");
              }}
            />
            <ConfirmDialog
              open={dialog === "cash"}
              onClose={() => setDialog(null)}
              title={t("Confirm cash received?")}
              body={t("Confirm only when {n} has been handed over by the courier.", {
                n: formatMoney(o.total, o.currency),
              })}
              confirm={t("Cash received")}
              onConfirm={async () => {
                await change(() => rpc("admin_confirm_cash_received", { p_id: oid }), t("Payment recorded"));
              }}
            />
          </>
        );
      }}
    </Result>
  );
}
