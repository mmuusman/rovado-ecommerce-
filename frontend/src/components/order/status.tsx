import { Badge, type BadgeTone } from "@/components/ui/Feedback";
import { t } from "@/lib/i18n";
import type { Order } from "@/lib/types";

const ORDER: Record<string, [string, BadgeTone]> = {
  pending: ["Received", "neutral"],
  payment_pending: ["Waiting for payment", "warn"],
  paid: ["Paid", "ok"],
  processing: ["Being prepared", "neutral"],
  shipped: ["Shipped", "neutral"],
  out_for_delivery: ["Out for delivery", "neutral"],
  delivered: ["Delivered", "ok"],
  cancelled: ["Cancelled", "danger"],
  refund_pending: ["Refund in progress", "warn"],
  refunded: ["Refunded", "neutral"],
  partially_refunded: ["Partly refunded", "neutral"],
  failed: ["Payment failed", "danger"],
};
const PAYMENT: Record<string, [string, BadgeTone]> = {
  pending: ["Waiting for payment", "warn"],
  paid: ["Paid", "ok"],
  failed: ["Payment failed", "danger"],
  not_charged: ["Not charged", "neutral"],
  due_on_delivery: ["Due on delivery", "neutral"],
  simulated: ["Simulated, not charged", "warn"],
  refund_pending: ["Refund in progress", "warn"],
  partially_refunded: ["Partly refunded", "neutral"],
  refunded: ["Refunded", "neutral"],
  disputed: ["Payment disputed", "danger"],
  charged_back: ["Charged back", "danger"],
};
const plain = (s: string) => s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
export const orderLabel = (s: string) => t(ORDER[s]?.[0] ?? plain(s));
export const paymentLabel = (s: string) => t(PAYMENT[s]?.[0] ?? plain(s));
export const OrderBadge = ({ status }: { status: string }) => (
  <Badge tone={ORDER[status]?.[1]}>{orderLabel(status)}</Badge>
);
export const PaymentBadge = ({ status }: { status: string }) => (
  <Badge tone={PAYMENT[status]?.[1]}>{paymentLabel(status)}</Badge>
);
export const ORDER_STATUSES = Object.keys(ORDER);

/** The heading states only what the server has confirmed. */
export function headline(o: Pick<Order, "status" | "payment_status" | "is_demo" | "payment_method">): [string, string] {
  if (o.status === "cancelled")
    return [
      t("This order was cancelled"),
      o.payment_status === "refunded" ? t("Your payment has been refunded.") : t("Nothing will be delivered."),
    ];
  if (o.is_demo)
    return [t("Demonstration order received"), t("Nothing has been charged and nothing will be delivered.")];
  if (o.status === "failed")
    return [
      t("Your payment did not go through"),
      t("You have not been charged for this order and the items have been released."),
    ];
  if (o.status === "payment_pending")
    return [t("Waiting for your payment"), t("We hold these items for a short time while you pay.")];
  if (o.payment_status === "refunded")
    return [t("This order was refunded"), t("Your bank decides how soon the money appears.")];
  if (
    o.payment_method === "cod" &&
    o.payment_status === "due_on_delivery" &&
    ["pending", "processing"].includes(o.status)
  )
    return [t("Order received"), t("Please have the total ready to pay the courier.")];
  if (o.status === "delivered")
    return [t("Your order was delivered"), t("Ask for a return below if something is not right.")];
  if (["shipped", "out_for_delivery"].includes(o.status))
    return [t("Your order is on its way"), t("See the latest updates below.")];
  return [
    t("Order confirmed"),
    o.payment_status === "paid"
      ? t("Your payment was received. We will prepare your items next.")
      : t("We will prepare your items next."),
  ];
}
