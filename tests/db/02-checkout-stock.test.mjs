import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { anon, as, rpc, user } from "../harness/db.mjs";
import { CASEY, ROBIN, freshDb } from "../harness/fixture.mjs";
import { code, goLive, order } from "../harness/shop.mjs";

let db;
beforeAll(async () => { db = await freshDb(); });
afterAll(() => db.close());
const stock = async (id) => (await db.q("select stock_quantity s from public.products where id=$1", [id]))[0].s;
const setStock = (id, n) => db.q("update public.products set stock_quantity=$2 where id=$1", [id, n]);
beforeEach(() => db.q("truncate private.rate_limits"));

describe("pricing", () => {
  const quote = (items, o = {}) => as(db.pool, anon(), (c) => rpc(c, "quote_cart", { p_items: items, ...o }));
  it("uses database prices and exact decimals", async () => {
    const q = await quote([{ product_id: 2, qty: 3 }]);
    expect(q.subtotal).toBe(1498.5);
  });
  it("ignores a price sent by the browser", async () => {
    expect((await quote([{ product_id: 1, qty: 1, price: 0.01, unit_price: 0.01 }])).subtotal).toBe(999.99);
  });
  it("applies the configured shipping rule on both sides of the threshold", async () => {
    expect((await quote([{ product_id: 4, qty: 1 }], { p_country: "US" })).shipping).toBe(15);
    expect((await quote([{ product_id: 2, qty: 1 }], { p_country: "US" })).shipping).toBe(0);
  });
  it("charges no tax unless a rule exists, then rounds to the cent", async () => {
    expect((await quote([{ product_id: 1, qty: 1 }], { p_country: "US", p_region: "NY" })).tax).toBe(0);
    await db.q("insert into public.tax_rules (country, region, name, rate_bps) values ('US','NY','Test tax',888)");
    const q = await quote([{ product_id: 1, qty: 1 }], { p_country: "US", p_region: "ny" });
    expect(q.tax).toBe(88.8);
    expect(q.total).toBe(1088.79);
    await db.q("delete from public.tax_rules");
  });
  it("merges duplicate lines and flags unavailable items", async () => {
    const q = await quote([{ product_id: 1, qty: 2 }, { product_id: 1, qty: 1 }, { product_id: 5, qty: 1 }, { product_id: 987654, qty: 1 }]);
    expect(q.lines.map((l) => [l.qty, l.state])).toEqual([[3, "ok"], [1, "out_of_stock"], [1, "unavailable"]]);
    expect(q.all_available).toBe(false);
  });
  it.each([[[{ product_id: 1, qty: -1 }]], [[{ product_id: 1, qty: 1.5 }]], [[{ product_id: "1; drop table orders", qty: 1 }]], [["x"]], [{}]])("rejects a malformed cart %j", async (items) => {
    expect(["CART_INVALID", "CART_EMPTY"]).toContain(await code(quote(items)));
  });
});

describe("placing an order", () => {
  it("records a demo order as not charged and tells the customer so", async () => {
    const { order: o, access_token } = await order(db, anon(), [{ product_id: 1, qty: 1 }]);
    expect(o).toMatchObject({ is_demo: true, payment_status: "not_charged", status: "pending", total: 999.99 });
    expect(o.history[0].note).toMatch(/No payment was taken/);
    expect(access_token).toMatch(/^[0-9a-f]{64}$/);
  });
  it("takes stock and writes the inventory ledger", async () => {
    await setStock(3, 3);
    const { order: o } = await order(db, user(CASEY), [{ product_id: 3, qty: 2 }]);
    expect(await stock(3)).toBe(1);
    const [m] = await db.q("select delta, quantity_after, reason, order_id::int from public.inventory_movements where product_id=3 order by id desc limit 1");
    expect(m).toEqual({ delta: -2, quantity_after: 1, reason: "order_placed", order_id: o.id });
  });
  it("refuses a stale total", async () => {
    expect(await code(order(db, anon(), [{ product_id: 1, qty: 1 }], { expected: 1 }))).toBe("PRICE_CHANGED");
  });
  it("reports each invalid field", async () => {
    const e = await order(db, anon(), [{ product_id: 1, qty: 1 }], { contact: { email: "nope" }, address: { postal_code: "ABC", region: "" } }).catch((x) => x);
    expect(e.hint).toBe("CHECKOUT_INVALID");
    expect(Object.keys(JSON.parse(e.detail)).sort()).toEqual(["email", "postal_code", "region"]);
  });
  it("refuses countries without a shipping method and card payment in demo mode", async () => {
    expect(await code(order(db, anon(), [{ product_id: 1, qty: 1 }], { address: { country: "DE", postal_code: "10115" } }))).toBe("SHIPPING_UNAVAILABLE");
    expect(await code(order(db, anon(), [{ product_id: 1, qty: 1 }], { method: "card" }))).toBe("PAYMENT_METHOD_UNAVAILABLE");
  });
  it("limits repeated orders from one address", async () => {
    await setStock(1, 100);
    const ip = "198.51.100.7"; const out = [];
    for (let i = 0; i < 13; i++) out.push(await code(order(db, anon(ip), [{ product_id: 1, qty: 1 }])));
    expect(out.slice(0, 12).every((x) => x === "OK")).toBe(true);
    expect(out[12]).toBe("RATE_LIMITED");
  });
});

describe("retries and concurrency", () => {
  it("creates one order for ten simultaneous submits of the same checkout", async () => {
    await setStock(1, 50);
    const key = randomUUID();
    const r = await Promise.all(Array.from({ length: 10 }, () => order(db, user(CASEY), [{ product_id: 1, qty: 1 }], { key })));
    expect(new Set(r.map((x) => x.order.ref)).size).toBe(1);
    expect(r.filter((x) => !x.replayed)).toHaveLength(1);
    expect(await stock(1)).toBe(49);
  });
  it("does not reveal an order to someone who replays another customer's key", async () => {
    const key = randomUUID();
    await order(db, user(CASEY), [{ product_id: 1, qty: 1 }], { key });
    expect(await code(order(db, user(ROBIN), [{ product_id: 1, qty: 1 }], { key }))).toBe("IDEMPOTENCY_CONFLICT");
  });
  it("never oversells: 40 shoppers, 7 units", async () => {
    await setStock(2, 7);
    const r = await Promise.all(Array.from({ length: 40 }, (_, i) => code(order(db, anon(`10.0.0.${i}`), [{ product_id: 2, qty: 1 }]))));
    expect(r.filter((x) => x === "OK")).toHaveLength(7);
    expect(r.filter((x) => x === "STOCK_CHANGED")).toHaveLength(33);
    expect(await stock(2)).toBe(0);
  });
  it("does not deadlock when carts list the same items in opposite orders", async () => {
    await setStock(1, 100); await setStock(2, 100);
    const r = await Promise.all(Array.from({ length: 24 }, (_, i) => code(order(db, anon(`10.1.0.${i}`), i % 2 ? [{ product_id: 1, qty: 1 }, { product_id: 2, qty: 1 }] : [{ product_id: 2, qty: 1 }, { product_id: 1, qty: 1 }]))));
    expect(r.every((x) => x === "OK")).toBe(true);
    expect([await stock(1), await stock(2)]).toEqual([76, 76]);
  });
  it("the ledger always adds up to the stock on hand", async () => {
    const rows = await db.q("select p.id, p.stock_quantity::int s, sum(m.delta)::int d from public.products p join public.inventory_movements m on m.product_id=p.id group by 1,2");
    for (const r of rows) expect(r.d).toBe(r.s);
  });
});

describe("cancelling", () => {
  it("returns stock exactly once, even when cancelled twice at the same moment", async () => {
    await setStock(1, 10);
    const { order: o, access_token: t } = await order(db, anon(), [{ product_id: 1, qty: 4 }]);
    expect(await stock(1)).toBe(6);
    const cancel = () => code(as(db.pool, anon(), (c) => rpc(c, "cancel_order", { p_ref: o.ref, p_token: t })));
    const r = await Promise.all([cancel(), cancel(), cancel()]);
    expect(r.filter((x) => x === "OK")).toHaveLength(1);
    expect(await stock(1)).toBe(10);
  });
  it("needs the guest link or the owning account", async () => {
    const { order: o, access_token: t } = await order(db, user(CASEY), [{ product_id: 1, qty: 1 }]);
    const get = (who, tok) => code(as(db.pool, who, (c) => rpc(c, "get_order", { p_ref: o.ref, p_token: tok ?? null })));
    expect([await get(user(CASEY)), await get(anon(), t), await get(user(ROBIN)), await get(anon()), await get(anon(), "0".repeat(64))]).toEqual(["OK", "OK", "ORDER_NOT_FOUND", "ORDER_NOT_FOUND", "ORDER_NOT_FOUND"]);
  });
  it("tracking by email shows status but no personal details", async () => {
    const { order: o } = await order(db, anon(), [{ product_id: 1, qty: 1 }]);
    const track = (email) => as(db.pool, anon("192.0.2.9"), (c) => rpc(c, "track_order", { p_ref: o.ref, p_email: email }));
    const t = await track("CASEY@rovado.test");
    expect(t.status).toBe("pending");
    expect(JSON.stringify(t)).not.toMatch(/Test Street|Casey|0100000|10001|rovado\.test/);
    expect(await track("someone@else.test")).toBeNull();
  });
});

describe("coupons", () => {
  it("applies limits server-side, including under concurrency", async () => {
    await setStock(1, 100);
    await db.q("insert into public.promotions (code,name,kind,value,usage_limit,per_customer_limit) values ('SAVE10','Ten percent off','percent',10,3,null)");
    const q = await as(db.pool, anon(), (c) => rpc(c, "quote_cart", { p_items: [{ product_id: 1, qty: 1 }], p_coupon: "save10" }));
    expect(q.discount).toBe(100);
    const r = await Promise.all(Array.from({ length: 9 }, (_, i) => code(order(db, anon(`10.2.0.${i}`), [{ product_id: 1, qty: 1 }], { coupon: "SAVE10" }))));
    expect(r.filter((x) => x === "OK")).toHaveLength(3);
  });
  it("refuses expired codes and enforces one use per customer", async () => {
    await db.q("insert into public.promotions (code,name,kind,value,starts_at,ends_at) values ('OLD','Old','fixed',5,now()-interval '2 day',now()-interval '1 day'); insert into public.promotions (code,name,kind,value) values ('ONCE','Once','fixed',5)");
    expect(await code(order(db, anon(), [{ product_id: 1, qty: 1 }], { coupon: "OLD" }))).toBe("COUPON_INVALID");
    expect(await code(order(db, anon(), [{ product_id: 1, qty: 1 }], { coupon: "ONCE" }))).toBe("OK");
    expect(await code(order(db, anon("10.3.0.1"), [{ product_id: 1, qty: 1 }], { coupon: "ONCE", expected: 994.99 }))).toBe("COUPON_INVALID");
  });
});

describe("abandoned payment", () => {
  it("holds stock, then releases it once when the reservation expires", async () => {
    const live = await freshDb();
    await goLive(live);
    const { order: o } = await order(live, anon(), [{ product_id: 4, qty: 1 }], { method: "card" });
    expect(o).toMatchObject({ status: "payment_pending", payment_status: "pending", is_demo: false });
    expect(await code(order(live, anon(), [{ product_id: 4, qty: 1 }], { method: "card", expected: 135 }))).toBe("STOCK_CHANGED");
    await live.q("update public.orders set reserved_until = now() - interval '1 minute' where public_ref=$1", [o.ref]);
    const n = await Promise.all([1, 2, 3].map(() => live.q("select public.release_expired_reservations() n").then((r) => r[0].n)));
    expect(n.reduce((a, b) => a + b, 0)).toBe(1);
    expect((await live.q("select stock_quantity s from public.products where id=4"))[0].s).toBe(1);
    await live.close();
  });
});
