import { randomUUID } from "node:crypto";
import { anon, as, nowSec, rpc, service, user } from "./db.mjs";
export const contact = { email: "casey@rovado.test", phone: "+1 555 010 0000" };
export const address = { full_name: "Casey Customer", line1: "1 Test Street", city: "New York", region: "NY", postal_code: "10001", country: "US" };
/** Quotes, then orders with the quoted total, as the storefront does. */
export async function order(db, who, items, o = {}) {
  const addr = { ...address, ...o.address };
  return as(db.pool, who, async (c) => {
    const total = o.expected ?? (await rpc(c, "quote_cart", { p_items: items, p_country: addr.country, p_region: addr.region, p_coupon: o.coupon ?? null })).total;
    return rpc(c, "place_order", { p_items: items, p_contact: { ...contact, ...o.contact }, p_address: addr, p_payment_method: o.method ?? "demo", p_idempotency_key: o.key ?? randomUUID(), p_expected_total: total, p_coupon: o.coupon ?? null });
  });
}
/** Puts a test database in live mode. The go-live gate itself is tested separately. */
export const goLive = (db) => db.q("update public.store_settings set payment_mode='live', card_enabled=true; update public.shipping_methods set is_verified=true");
export const webhook = (db, kind, ref, amount, extra = {}) => as(db.pool, service(), (c) => rpc(c, "record_payment_event", {
  p_provider: "stripe", p_event_id: extra.id ?? `evt_${randomUUID()}`, p_kind: kind, p_order_ref: ref, p_payment_ref: extra.pi ?? "pi_1", p_amount: amount, p_currency: extra.currency ?? "usd", p_refund_ref: extra.refund ?? null }));
export const staleAuth = (id) => user(id, { amr: [{ method: "password", timestamp: nowSec() - 3600 }] });
export const code = (p) => p.then(() => "OK", (e) => e.hint || e.code);
export { anon };
