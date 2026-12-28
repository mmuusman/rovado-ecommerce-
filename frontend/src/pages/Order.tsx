import { CircleCheck, CircleDashed, Copy, Printer } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { orderToken } from "@/components/order/access";
import { headline, OrderBadge, orderLabel, PaymentBadge } from "@/components/order/status";
import { Totals } from "@/components/order/Totals";
import { ProductImage } from "@/components/product/ProductImage";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Alert, Badge, EmptyState, ErrorState, Loading } from "@/components/ui/Feedback";
import { SelectField, TextareaField } from "@/components/ui/Field";
import { asApiError, rpc, serverApi } from "@/lib/api";
import { countryName, formatDateTime, formatMoney, t } from "@/lib/i18n";
import { invalidate, setQueryData, useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import type { Order as O } from "@/lib/types";
import { useAuth } from "@/state/auth";
import { useStorefront } from "@/state/storefront";
import { toast } from "@/state/toast";
import { PackageSearch } from "lucide-react";

export function Timeline({ history }: { history: O["history"] }) {
  return (
    <ol className="space-y-0">
      {history.map((h, i) => {
        const last = i === history.length - 1;
        const Icon = last ? CircleDashed : CircleCheck;
        return (
          <li key={`${h.status}-${h.at}`} className="relative flex gap-3 pb-5 last:pb-0">
            {!last && <span aria-hidden className="absolute bottom-0 left-[0.5625rem] top-6 w-0.5 bg-line" />}
            <Icon aria-hidden className={`mt-0.5 size-5 shrink-0 ${last ? "text-ink" : "text-brand-strong"}`} />
            <div className="text-sm">
              <p className="font-semibold">
                {orderLabel(h.status)}
                {last && <span className="sr-only"> ({t("latest")})</span>}
              </p>
              <p className="text-muted">
                <time dateTime={h.at}>{formatDateTime(h.at)}</time>
              </p>
              {h.note && <p className="mt-0.5">{h.note}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
const REASONS: [string, string][] = [
  ["damaged", "Arrived damaged"],
  ["wrong_item", "Wrong item"],
  ["not_as_described", "Not as described"],
  ["changed_mind", "Changed my mind"],
  ["other", "Something else"],
];
const RETURN_STATUS: Record<string, string> = {
  requested: "Waiting for review",
  approved: "Approved",
  rejected: "Declined",
  received: "Items received",
  closed: "Closed",
};

export default function Order() {
  const { data: store } = useStorefront();
  const { ref = "" } = useParams();
  const [params] = useSearchParams();
  const token = useMemo(() => orderToken(ref), [ref]);
  const { status } = useAuth();
  const key = `order:${ref}`;
  const {
    data: o,
    error,
    refetch,
  } = useQuery<O>(status === "loading" && !token ? null : key, () => rpc("get_order", { p_ref: ref, p_token: token }), {
    staleMs: 10_000,
  });
  const [dialog, setDialog] = useState<"cancel" | "return" | null>(null);
  const [busy, setBusy] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [polls, setPolls] = useState(0);
  useSeo({ title: t("Order {ref}", { ref }), noindex: true });

  // The payment provider tells our server when money arrives. Coming back from its page proves nothing by itself.
  const confirming = params.get("payment") === "return" && o?.status === "payment_pending" && polls < 40;
  useEffect(() => {
    if (!confirming) return;
    const h = setTimeout(
      () => {
        setPolls((n) => n + 1);
        void refetch();
      },
      1500 + polls * 100,
    );
    return () => clearTimeout(h);
  }, [confirming, polls, refetch]);

  if (error && !o)
    return error.code === "ORDER_NOT_FOUND" ? (
      <EmptyState
        level="h1"
        icon={PackageSearch}
        title={t("We could not open that order")}
        action={
          <>
            <ButtonLink to="/track">{t("Track with your email")}</ButtonLink>
            {status === "guest" && (
              <ButtonLink variant="secondary" to={`/login?next=/order/${ref}`}>
                {t("Sign in")}
              </ButtonLink>
            )}
          </>
        }
      >
        {error.message}
      </EmptyState>
    ) : (
      <ErrorState error={error} retry={() => void refetch()} />
    );
  if (!o) return <Loading label={t("Loading your order")} />;
  const [title, detail] = confirming
    ? [
        t("Your payment is being confirmed"),
        t("This usually takes a few seconds. You can close this page; the result will be saved."),
      ]
    : headline(o);
  const act = async (fn: () => Promise<O>, done: string) => {
    try {
      setQueryData(key, await fn());
      invalidate("orders");
      toast(done);
      return true;
    } catch (e) {
      toast(asApiError(e).message, { tone: "error" });
      void refetch();
      return false;
    }
  };
  const pay = async () => {
    setBusy(true);
    try {
      const { url } = await serverApi<{ url: string }>("/api/payments/session", {
        order_ref: o.ref,
        access_token: token,
      });
      window.location.assign(url);
    } catch (e) {
      toast(asApiError(e).message, { tone: "error" });
      void refetch();
      setBusy(false);
    }
  };
  const sendReturn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = new FormData(e.currentTarget);
    setBusy(true);
    setReturnError(null);
    try {
      setQueryData(
        key,
        await rpc<O>("request_return", {
          p_ref: ref,
          p_reason: v.get("reason"),
          p_details: v.get("details") || null,
          p_token: token,
        }),
      );
      setDialog(null);
      toast(t("Return requested"));
    } catch (x) {
      setReturnError(asApiError(x).message);
    } finally {
      setBusy(false);
    }
  };
  const a = o.shipping_address;
  const canPay =
    o.payment_method === "card" &&
    o.status === "payment_pending" &&
    !confirming &&
    token &&
    o.reserved_until &&
    new Date(o.reserved_until) > new Date();
  return (
    <div className="space-y-5">
      <section className="panel space-y-4 p-5 sm:p-7">
        <div role="status">
          <h1 className="text-2xl sm:text-3xl">{title}</h1>
          <p className="mt-1 text-muted">{detail}</p>
        </div>
        {params.get("payment") === "cancelled" && o.status === "payment_pending" && (
          <Alert tone="info">{t("You left the payment page. You have not been charged.")}</Alert>
        )}
        {params.get("payment") === "return" && o.status === "payment_pending" && !confirming && (
          <Alert tone="warn">
            {t(
              "We have not heard from the payment provider yet. Please do not pay again; check this page in a few minutes or contact support.",
            )}
          </Alert>
        )}
        {canPay && (
          <div className="flex flex-wrap items-center gap-3">
            <Button busy={busy} onClick={() => void pay()}>
              {t("Pay {amount}", { amount: formatMoney(o.total, o.currency) })}
            </Button>
            <p className="text-sm text-muted">
              {t("Items are held until {time}.", { time: formatDateTime(o.reserved_until!) })}
            </p>
          </div>
        )}
        <dl className="grid grid-cols-2 gap-4 border-t border-line pt-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-muted">{t("Order number")}</dt>
            <dd className="font-semibold">{o.ref}</dd>
          </div>
          <div>
            <dt className="text-muted">{t("Placed")}</dt>
            <dd className="font-semibold">{formatDateTime(o.created_at)}</dd>
          </div>
          <div>
            <dt className="text-muted">{t("Status")}</dt>
            <dd className="mt-0.5">
              <OrderBadge status={o.status} />
            </dd>
          </div>
          <div>
            <dt className="text-muted">{t("Payment")}</dt>
            <dd className="mt-0.5">
              <PaymentBadge status={o.payment_status} />
            </dd>
          </div>
        </dl>
        {store?.order_emails && !o.is_demo && o.email && (
          <p className="text-sm text-muted">{t("We email updates about this order to {email}.", { email: o.email })}</p>
        )}
        {status === "guest" && token && (
          <Alert tone="info" title={t("Keep this link to come back to your order")}>
            <p>
              {t(
                "Anyone with the link can see this order, so keep it private. You can also track it with your order number and email.",
              )}
            </p>
            <Button
              variant="secondary"
              className="no-print mt-2"
              onClick={() =>
                navigator.clipboard.writeText(`${window.location.origin}/order/${o.ref}#t=${token}`).then(
                  () => toast(t("Link copied")),
                  () => toast(t("Copy the address from your browser's address bar."), { tone: "error" }),
                )
              }
            >
              <Copy aria-hidden className="size-4" />
              {t("Copy link")}
            </Button>
          </Alert>
        )}
      </section>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          <section aria-labelledby="o-items" className="panel p-5">
            <h2 id="o-items" className="text-lg">
              {t("Items")}
            </h2>
            <ul className="mt-2 divide-y divide-line">
              {o.items.map((i, n) => (
                <li key={n} className="flex gap-4 py-4">
                  <ProductImage
                    src={i.image}
                    alt=""
                    size={72}
                    className="size-[4.5rem] rounded border border-line p-1"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {i.slug ? (
                        <Link className="hover:underline" to={`/product/${i.slug}`}>
                          {i.title}
                        </Link>
                      ) : (
                        i.title
                      )}
                    </p>
                    <p className="text-sm text-muted">
                      {t("{n} × {price}", { n: i.qty, price: formatMoney(i.price, o.currency) })}
                    </p>
                  </div>
                  <p className="font-semibold tabular-nums">{formatMoney(i.price * i.qty, o.currency)}</p>
                </li>
              ))}
            </ul>
            <div className="border-t border-line pt-4">
              <Totals a={o} coupon={o.coupon_code} method={o.shipping_method} />
              {o.refunded > 0 && (
                <p className="mt-3 text-sm font-medium">
                  {t("Refunded so far: {amount}", { amount: formatMoney(o.refunded, o.currency) })}
                </p>
              )}
            </div>
          </section>
          {Boolean(o.returns?.length) && (
            <section aria-labelledby="o-returns" className="panel p-5">
              <h2 id="o-returns" className="text-lg">
                {t("Returns")}
              </h2>
              <ul className="mt-2 space-y-3 text-sm">
                {o.returns!.map((r) => (
                  <li key={r.id}>
                    <Badge>{t(RETURN_STATUS[r.status] ?? r.status)}</Badge>{" "}
                    <span className="ml-1">
                      {t(REASONS.find(([k]) => k === r.reason)?.[1] ?? r.reason)}, {formatDateTime(r.created_at)}
                    </span>
                    {r.resolution_note && <p className="mt-1 text-muted">{r.resolution_note}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="space-y-5">
          <section aria-labelledby="o-progress" className="panel p-5">
            <h2 id="o-progress" className="mb-4 text-lg">
              {t("Progress")}
            </h2>
            <Timeline history={o.history} />
            {o.tracking_number && (
              <p className="mt-4 border-t border-line pt-4 text-sm">
                {t("Sent with {carrier}. Tracking number: {n}", {
                  carrier: o.carrier ?? t("the courier"),
                  n: o.tracking_number,
                })}
              </p>
            )}
          </section>
          {a && (
            <section aria-labelledby="o-address" className="panel p-5 text-sm">
              <h2 id="o-address" className="mb-2 text-lg">
                {t("Delivery address")}
              </h2>
              <address className="not-italic leading-relaxed">
                {[
                  a.full_name,
                  a.line1,
                  a.line2,
                  [a.city, a.region, a.postal_code].filter(Boolean).join(", "),
                  a.country && countryName(a.country),
                ]
                  .filter(Boolean)
                  .map((l) => (
                    <span key={l} className="block">
                      {l}
                    </span>
                  ))}
              </address>
              {o.email && <p className="mt-2 break-words text-muted">{o.email}</p>}
            </section>
          )}
          <section aria-labelledby="o-help" className="no-print panel space-y-3 p-5">
            <h2 id="o-help" className="text-lg">
              {t("Need something?")}
            </h2>
            {o.can_return && (
              <Button variant="secondary" className="w-full" onClick={() => setDialog("return")}>
                {t("Request a return")}
              </Button>
            )}
            {o.can_cancel && (
              <Button variant="danger" className="w-full" onClick={() => setDialog("cancel")}>
                {t("Cancel order")}
              </Button>
            )}
            <Button variant="secondary" className="w-full" onClick={() => window.print()}>
              <Printer aria-hidden className="size-4" />
              {t("Print order summary")}
            </Button>
            <ButtonLink variant="ghost" className="w-full" to={`/contact?order=${o.ref}`}>
              {t("Contact support")}
            </ButtonLink>
            {!store?.policies_confirmed && (
              <p className="text-sm text-muted">{t("This summary is not a tax invoice.")}</p>
            )}
          </section>
        </div>
      </div>
      <ConfirmDialog
        open={dialog === "cancel"}
        onClose={() => setDialog(null)}
        title={t("Cancel this order?")}
        body={t("The items go back on sale. This cannot be undone.")}
        confirm={t("Cancel order")}
        danger
        onConfirm={async () => {
          await act(() => rpc<O>("cancel_order", { p_ref: ref, p_token: token }), t("Order cancelled"));
        }}
      />
      <Dialog open={dialog === "return"} onClose={() => setDialog(null)} title={t("Request a return")} size="sm">
        <form onSubmit={sendReturn} className="space-y-4">
          <SelectField label={t("Reason")} name="reason" required>
            {REASONS.map(([v, l]) => (
              <option key={v} value={v}>
                {t(l)}
              </option>
            ))}
          </SelectField>
          <TextareaField label={t("What happened?")} name="details" optional maxLength={2000} />
          {returnError && <Alert tone="danger">{returnError}</Alert>}
          <p className="text-sm text-muted">{t("We review each request before asking you to send anything back.")}</p>
          <Button type="submit" busy={busy} className="w-full">
            {t("Send request")}
          </Button>
        </form>
      </Dialog>
    </div>
  );
}
