import express, { Router } from "express";
import Stripe from "stripe";
import { HttpError, bearer, isText, logError, rateLimit, route } from "./http.js";

const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);
export const toMinor = (amount, currency) => Math.round(Number(amount) * (ZERO_DECIMAL.has(currency.toUpperCase()) ? 1 : 100));
export const fromMinor = (minor, currency) => (ZERO_DECIMAL.has(currency.toUpperCase()) ? minor : minor / 100);

/** Translates a verified Stripe event into the store's own vocabulary. Returns null for events we do not act on. */
export function normaliseEvent({ id, type, created, data: { object: o } }) {
  const id_ = (v) => (typeof v === "string" ? v : v?.id ?? null);
  const base = { p_provider: "stripe", p_event_id: id, p_occurred_at: new Date(created * 1000).toISOString(), p_refund_ref: null };
  const money = (minor) => ({ p_amount: minor == null ? null : fromMinor(minor, o.currency), p_currency: o.currency });
  const session = (kind) => ({ ...base, p_kind: kind, p_order_ref: o.client_reference_id, p_payment_ref: id_(o.payment_intent) ?? o.id, ...money(o.amount_total) });
  switch (type) {
    case "checkout.session.completed": return o.payment_status === "paid" ? session("payment_succeeded") : null; // delayed methods confirm later
    case "checkout.session.async_payment_succeeded": return session("payment_succeeded");
    case "checkout.session.async_payment_failed": return session("payment_failed");
    case "checkout.session.expired": return session("payment_expired");
    case "payment_intent.payment_failed": return { ...base, p_kind: "payment_failed", p_order_ref: o.metadata?.order_ref ?? null, p_payment_ref: o.id, ...money(o.amount) };
    case "refund.created": case "refund.updated": case "refund.failed":
      if (!["succeeded", "failed", "canceled"].includes(o.status)) return null;
      return { ...base, p_kind: o.status === "succeeded" ? "refund_succeeded" : "refund_failed", p_order_ref: o.metadata?.order_ref ?? null, p_payment_ref: id_(o.payment_intent), p_refund_ref: o.id, ...money(o.amount) };
    case "charge.dispute.created": return { ...base, p_kind: "dispute_opened", p_order_ref: null, p_payment_ref: id_(o.payment_intent), ...money(o.amount) };
    case "charge.dispute.closed": return { ...base, p_kind: o.status === "won" ? "dispute_won" : "dispute_lost", p_order_ref: null, p_payment_ref: id_(o.payment_intent), ...money(o.amount) };
    default: return null;
  }
}

export function paymentRoutes({ config, db, stripeOptions }) {
  const router = Router();
  if (!config.paymentsReady) {
    router.use((_req, _res, next) => next(new HttpError(503, "PAYMENTS_DISABLED", "Card payments are not available. No payment has been taken.")));
    return router;
  }
  const stripe = new Stripe(config.stripeSecretKey, { maxNetworkRetries: 2, timeout: 15_000, ...stripeOptions });

  // Stripe signs the exact bytes it sends, so this route must see the raw body.
  router.post("/webhook", express.raw({ type: "*/*", limit: "1mb" }), route(async (req, res) => {
    let event;
    try { event = stripe.webhooks.constructEvent(req.body, req.get("stripe-signature") ?? "", config.stripeWebhookSecret); } catch { throw new HttpError(400, "INVALID_SIGNATURE", "Invalid signature."); }
    const args = normaliseEvent(event);
    // A failure here returns 500, so Stripe retries; the event id makes retries harmless.
    const result = args ? await db.rpc("record_payment_event", args) : { outcome: "not_applicable" };
    if (["amount_mismatch", "unmatched", "late_payment", "duplicate_payment"].includes(result.outcome)) logError("payments.reconcile", { code: result.outcome, message: `Event ${event.id} needs review` });
    res.json({ received: true, outcome: result.outcome });
  }));

  router.use(express.json({ limit: "10kb" }));

  // Card details are typed on Stripe's own page. They never reach this server.
  router.post("/session", rateLimit({ max: 20, windowMs: 60_000 }), route(async (req, res) => {
    const { order_ref, access_token } = req.body ?? {};
    if (!isText(order_ref, 20) || !isText(access_token, 100)) throw new HttpError(400, "INVALID_REQUEST", "The order details are missing.");
    const order = await db.rpc("get_payable_order", { p_ref: order_ref, p_token: access_token });
    const back = `${config.siteUrl}/order/${encodeURIComponent(order.ref)}`;
    const session = await stripe.checkout.sessions.create({
      mode: "payment", client_reference_id: order.ref, customer_email: order.email,
      // One line for the exact order total: the order, not this request, decides what is charged.
      line_items: [{ quantity: 1, price_data: { currency: order.currency.toLowerCase(), unit_amount: toMinor(order.total, order.currency), product_data: { name: `ROVADO order ${order.ref}` } } }],
      metadata: { order_ref: order.ref }, payment_intent_data: { metadata: { order_ref: order.ref } },
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60, // Stripe's minimum is 30 minutes
      success_url: `${back}?payment=return#t=${access_token}`, cancel_url: `${back}?payment=cancelled#t=${access_token}`,
    }, { idempotencyKey: `session-${order.ref}` });
    res.json({ url: session.url });
  }));

  // The amount and permission were checked when staff created the refund record; this executes that record.
  router.post("/refund", rateLimit({ max: 30, windowMs: 60_000 }), route(async (req, res) => {
    const token = bearer(req);
    if (!token) throw new HttpError(401, "SIGN_IN_REQUIRED", "Please sign in.");
    if (!/^[0-9a-f-]{36}$/i.test(req.body?.refund_id ?? "")) throw new HttpError(400, "INVALID_REQUEST", "Refund not found.");
    const access = await db.rpc("my_access", {}, token).catch(() => null);
    if (!access?.permissions?.includes("refunds.manage")) throw new HttpError(403, "FORBIDDEN", "You do not have permission to do this.");
    const [refund] = await db.select(`refunds?id=eq.${req.body.refund_id}&select=id,order_id,amount,status,provider`);
    if (!refund || refund.provider !== "stripe") throw new HttpError(404, "NOT_FOUND", "Refund not found.");
    if (refund.status !== "requested") return res.json({ status: refund.status });
    const [[payment], [order]] = await Promise.all([
      db.select(`payments?order_id=eq.${refund.order_id}&provider=eq.stripe&status=in.(succeeded,disputed)&select=provider_ref,currency&order=id.asc&limit=1`),
      db.select(`orders?id=eq.${refund.order_id}&select=public_ref`),
    ]);
    const result = await stripe.refunds.create({ payment_intent: payment.provider_ref, amount: toMinor(refund.amount, payment.currency), metadata: { order_ref: order.public_ref, refund_id: refund.id } }, { idempotencyKey: `refund-${refund.id}` });
    res.json({ status: result.status === "failed" ? "failed" : "requested" }); // the webhook confirms completion
  }));
  return router;
}
