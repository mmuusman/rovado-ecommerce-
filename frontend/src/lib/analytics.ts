import { rpc } from "./api";
import { createStore } from "./store";
import { uuid } from "./storage";

/** Counts shopping steps only after the visitor agrees. No names, emails, addresses or payment details are sent. */
export const consent = createStore<"granted" | "denied" | null>("rovado.analytics-consent", null);
const visitor = createStore<string | null>("rovado.visitor", null);
type EventName = "product_view" | "add_to_cart" | "checkout_start" | "purchase" | "checkout_failure";

export function setConsent(value: "granted" | "denied") {
  consent.set(value);
  if (value === "denied") visitor.set(null);
}
const sent = new Set<string>();
/** `once` stops the same step being counted twice on this page load; the database also rejects repeated keys. */
export function track(
  name: EventName,
  { productId, once, key }: { productId?: number; once?: string; key?: string } = {},
) {
  if (consent.get() !== "granted") return;
  if (once) {
    if (sent.has(`${name}:${once}`)) return;
    sent.add(`${name}:${once}`);
  }
  if (!visitor.get()) visitor.set(uuid());
  rpc("track_event", {
    p_name: name,
    p_dedupe_key: key ?? uuid(),
    p_visitor: visitor.get(),
    p_product_id: productId ?? null,
  }).catch(() => {}); // never interrupts shopping
}
