import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { headline, OrderBadge } from "@/components/order/status";
import { Button } from "@/components/ui/Button";
import { Alert, PageHeading } from "@/components/ui/Feedback";
import { Field } from "@/components/ui/Field";
import { asApiError, rpc } from "@/lib/api";
import { t } from "@/lib/i18n";
import { useSeo } from "@/lib/seo";
import type { Order } from "@/lib/types";
import { Timeline } from "./Order";

export default function Track() {
  const [params] = useSearchParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useSeo({
    title: t("Track an order"),
    description: "Check the status of a ROVADO order with your order number and email address.",
    path: "/track",
  });
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    setOrder(null);
    try {
      const o = await rpc<Order | null>("track_order", {
        p_ref: String(v.get("ref")).trim(),
        p_email: String(v.get("email")).trim(),
      });
      if (o) setOrder(o);
      else setError(t("No order matches that number and email. Check both and try again."));
    } catch (x) {
      setError(asApiError(x).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <PageHeading title={t("Track an order")}>
        {t("Enter your order number and the email you used at checkout.")}
      </PageHeading>
      <form onSubmit={submit} className="panel space-y-4 p-5">
        <Field
          label={t("Order number")}
          name="ref"
          required
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="RV-"
          defaultValue={params.get("ref") ?? ""}
        />
        <Field label={t("Email")} name="email" type="email" required autoComplete="email" />
        {error && <Alert tone="danger">{error}</Alert>}
        <Button type="submit" busy={busy} className="w-full">
          {t("Track order")}
        </Button>
      </form>
      {order && (
        <section aria-live="polite" className="panel space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg">{order.ref}</h2>
            <OrderBadge status={order.status} />
          </div>
          <p>{headline(order).join(". ").replace("..", ".")}</p>
          <Timeline history={order.history} />
          {order.tracking_number && (
            <p className="border-t border-line pt-4 text-sm">
              {t("Sent with {carrier}. Tracking number: {n}", {
                carrier: order.carrier ?? t("the courier"),
                n: order.tracking_number,
              })}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
