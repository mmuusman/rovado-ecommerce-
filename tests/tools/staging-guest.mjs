// npm --prefix tests run staging:guest
// Uses the STAGING project's real web API the way an outside visitor can: with the public key only.
// Shops as a guest, then tries what a visitor must not be able to do. Places one demonstration order and cancels it.
// Address and public key come from tests/.env.staging (not in git). It refuses to run against the live project.
import fs from "node:fs";
import { randomUUID } from "node:crypto";

const LIVE = "mubgaawxyyeeksznyztp";
const file = new URL("../.env.staging", import.meta.url);
if (!process.env.STAGING_URL && fs.existsSync(file)) process.loadEnvFile(file);
const { STAGING_URL: base, STAGING_KEY: key } = process.env;
const stop = (m) => { console.error(`STOPPED: ${m}`); process.exit(1); };
if (!base || !key) stop("tests/.env.staging needs STAGING_URL and STAGING_KEY.");
if (base.includes(LIVE)) stop("That is the live shop. This check places an order, so it only runs on staging.");

async function call(method, path, body, headers = {}) {
  const raw = body instanceof Uint8Array;
  const r = await fetch(base + path, { method, signal: AbortSignal.timeout(20_000), body: raw ? body : body && JSON.stringify(body), headers: { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }), "Content-Type": "application/json", ...headers } });
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { ok: r.ok, status: r.status, data };
}
const rpc = (name, args = {}) => call("POST", `/rest/v1/rpc/${name}`, args);
let failed = 0;
const check = (name, pass, r) => { console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass ? "" : `  (${r?.status} ${JSON.stringify(r?.data)?.slice(0, 200)})`}`); if (!pass) failed++; };

// ------------------------------------------------------------------ shopping
let r = await rpc("get_storefront");
if (r.status === 404) stop("this project does not have migrations 2 to 7 yet.");
const shop = r.data; check("The shop opens in demonstration mode", r.ok && shop.payment_mode === "demo" && shop.payment_methods.includes("demo"), r);
check("Categories and countries are listed", shop.categories?.length > 0 && shop.countries?.length > 0, r);
r = await rpc("search_catalog", { p_in_stock: true, p_limit: 60 }); const item = r.data?.items?.find((i) => i.stock === "in"); check("The catalogue lists products in stock", Boolean(item), r);
if (!item) stop("nothing to buy on staging.");
const word = item.title.split(" ").find((w) => /^[a-z]{5,}$/i.test(w)) ?? item.brand; const typo = word.slice(0, 2) + word.slice(3);
r = await rpc("search_catalog", { p_query: typo }); check(`Search forgives a typo ("${typo}" for "${word}")`, r.data?.total > 0, r);
r = await rpc("suggest_products", { p_query: word.slice(0, 4) }); check("Suggestions appear while typing", r.data?.length > 0, r);
r = await rpc("get_product", { p_key: item.slug }); const before = r.data?.max_qty; check("A product page has its details", r.data?.id === item.id && r.data.price === item.price, r);

const items = [{ product_id: item.id, qty: 1 }], country = shop.countries.find((c) => c.code === "US")?.code ?? shop.countries[0].code;
r = await rpc("quote_cart", { p_items: items, p_country: country, p_region: "New York" }); const total = r.data?.total; check("The cart is priced by the database", r.ok && r.data.all_available && total >= item.price, r);
const order = { p_items: items, p_contact: { email: "staging-check@example.com", phone: "2025550143" }, p_address: { full_name: "Staging Check", line1: "1 Test Street", city: "New York", region: "New York", postal_code: "10001", country }, p_payment_method: "demo", p_idempotency_key: randomUUID(), p_expected_total: total };
r = await rpc("place_order", { ...order, p_expected_total: 1, p_idempotency_key: randomUUID() }); check("A changed total is refused", r.data?.hint === "PRICE_CHANGED", r);
r = await rpc("place_order", { ...order, p_payment_method: "card", p_idempotency_key: randomUUID() }); check("Card payment is refused while it is off", r.data?.hint === "PAYMENT_METHOD_UNAVAILABLE", r);
const both = await Promise.all([rpc("place_order", order), rpc("place_order", order)]); const placed = both.map((b) => b.data?.order?.ref);
check("The same order sent twice at once is placed once", both.every((b) => b.ok) && placed[0] === placed[1] && both.filter((b) => b.data.replayed).length === 1, both[0].ok ? both[1] : both[0]);
const { access_token: token } = both[0].data, ref = placed[0];
check("It is marked as a demonstration, not as paid", both[0].data.order?.is_demo && both[0].data.order.payment_status === "not_charged", both[0]);

// --------------------------------------------------------------- order access
r = await rpc("get_order", { p_ref: ref, p_token: token }); check("The private link opens the order", r.data?.ref === ref && r.data.email === order.p_contact.email, r);
r = await rpc("get_order", { p_ref: ref }); check("The order number alone does not", r.data?.hint === "ORDER_NOT_FOUND", r);
r = await rpc("get_order", { p_ref: ref, p_token: token.replace(/^./, (c) => (c === "0" ? "1" : "0")) }); check("A changed link does not", r.data?.hint === "ORDER_NOT_FOUND", r);
r = await rpc("track_order", { p_ref: ref, p_email: order.p_contact.email }); check("Number and email show the status, but no address", r.data?.status === "pending" && !("shipping_address" in r.data) && !("email" in r.data), r);
r = await rpc("track_order", { p_ref: ref, p_email: "someone@example.com" }); check("A wrong email shows nothing", r.ok && !r.data, r);
r = await rpc("cancel_order", { p_ref: ref, p_token: token }); check("The order can be cancelled", r.data?.status === "cancelled", r);
r = await rpc("get_product", { p_key: item.slug }); check("Its stock is back", r.data?.max_qty === before, r);

// ------------------------------------------------------ what must be refused
for (const t of ["orders", "order_items", "profiles", "addresses", "contacts", "payments", "refunds", "store_settings", "admin_audit_logs", "order_notes"]) {
  r = await call("GET", `/rest/v1/${t}?select=*&limit=1`); check(`A visitor cannot read ${t}`, !r.ok || r.data?.length === 0, r);
}
r = await call("GET", "/rest/v1/reviews?select=user_email&user_email=not.is.null"); check("No reviewer's email is public", r.ok && r.data.length === 0, r);
for (const t of ["review_emails", "secrets", "order_emails"]) { r = await call("GET", `/rest/v1/${t}?select=*`, undefined, { "Accept-Profile": "private" }); check(`The private table ${t} cannot be reached`, !r.ok, r); }
const refused = [["record_payment_event", { p_provider: "stripe", p_event_id: "evt_fake", p_kind: "payment_succeeded", p_order_ref: ref, p_payment_ref: "pi_fake", p_amount: total, p_currency: "USD" }], ["claim_order_emails", {}], ["get_payable_order", { p_ref: ref, p_token: token }],
  ["admin_order", { p_id: 1 }], ["admin_customers", {}], ["admin_set_role", { p_user_id: randomUUID(), p_role: "admin" }], ["admin_update_order", { p_id: 1, p_status: "shipped" }], ["get_order_details", { p_order_id: 1 }], ["update_order_status_admin", { p_order_id: 1, p_status: "delivered" }], ["create_order_secure", { p_user_id: null, p_items: items, p_billing: {} }]];
for (const [name, args] of refused) { r = await rpc(name, args); check(`A visitor cannot call ${name}`, [401, 403, 404].includes(r.status), r); }
r = await call("PATCH", `/rest/v1/products?id=eq.${item.id}`, { price: 1 }, { Prefer: "return=representation" }); check("A visitor cannot change a price", !r.ok || r.data?.length === 0, r);
const picture = new Uint8Array(Buffer.from("/9j/4AAQSkZJRgABAQEAYABgAAD/2Q==", "base64"));
for (const bucket of ["product-photos", "avatars"]) { r = await call("POST", `/storage/v1/object/${bucket}/visitor.jpg`, picture, { "Content-Type": "image/jpeg" }); check(`A visitor cannot upload to ${bucket}`, !r.ok, r); }

console.log(failed ? `\n${failed} CHECK(S) FAILED` : `\nGUEST SHOPPING AND ACCESS VERIFIED on ${new URL(base).hostname}`);
process.exitCode = failed ? 1 : 0;
