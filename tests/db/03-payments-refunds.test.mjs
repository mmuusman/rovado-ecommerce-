import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { anon, as, rpc, user } from "../harness/db.mjs";
import { ADMIN, CASEY, freshDb } from "../harness/fixture.mjs";
import { code, goLive, order, staleAuth, webhook } from "../harness/shop.mjs";

let db;
beforeAll(async () => { db = await freshDb(); await goLive(db); });
afterAll(() => db.close());
beforeEach(() => db.q("truncate private.rate_limits; update public.products set stock_quantity=50 where id in (1,2)"));
const row = async (ref) => (await db.q("select status, payment_status from public.orders where public_ref=$1", [ref]))[0];
const card = async (qty = 1) => (await order(db, user(CASEY), [{ product_id: 2, qty }], { method: "card" })).order;
const alerts = async (id) => (await db.q("select kind from public.order_alerts where order_id=$1", [id])).map((r) => r.kind);
const refund = (id, amount, key = randomUUID(), who = user(ADMIN)) => as(db.pool, who, (c) => rpc(c, "admin_request_refund", { p_id: id, p_amount: amount, p_reason: "test", p_idempotency_key: key }));

describe("payment events", () => {
  it("only the payment server can record them", async () => {
    const o = await card();
    for (const who of [anon(), user(CASEY), user(ADMIN)])
      expect(await code(as(db.pool, who, (c) => rpc(c, "record_payment_event", { p_provider: "stripe", p_event_id: "evt_x", p_kind: "payment_succeeded", p_order_ref: o.ref, p_payment_ref: "pi_x", p_amount: o.total, p_currency: "usd" })))).toBe("42501");
    expect((await row(o.ref)).payment_status).toBe("pending");
  });
  it("marks an order paid once, however often the event is delivered", async () => {
    const o = await card(); const id = "evt_same";
    const r = await Promise.all([1, 2, 3, 4].map(() => webhook(db, "payment_succeeded", o.ref, o.total, { id, pi: "pi_a" })));
    expect(r.map((x) => x.outcome).sort()).toEqual(["applied", "duplicate", "duplicate", "duplicate"]);
    expect(await row(o.ref)).toEqual({ status: "paid", payment_status: "paid" });
    expect(await db.q("select 1 from public.payments where order_id=$1", [o.id])).toHaveLength(1);
  });
  it("ignores a failure that arrives after the success", async () => {
    const o = await card();
    await webhook(db, "payment_succeeded", o.ref, o.total, { pi: "pi_b" });
    expect((await webhook(db, "payment_failed", o.ref, o.total, { pi: "pi_b" })).outcome).toBe("ignored");
    expect((await webhook(db, "payment_expired", o.ref, null, { pi: "pi_b" })).outcome).toBe("ignored");
    expect((await row(o.ref)).status).toBe("paid");
  });
  it("does not mark an order paid when the amount or currency is wrong", async () => {
    const a = await card(); const b = await card();
    expect((await webhook(db, "payment_succeeded", a.ref, 1, { pi: "pi_c" })).outcome).toBe("amount_mismatch");
    expect((await webhook(db, "payment_succeeded", b.ref, b.total, { pi: "pi_d", currency: "pkr" })).outcome).toBe("amount_mismatch");
    expect((await row(a.ref)).payment_status).toBe("pending");
    expect(await alerts(a.id)).toEqual(["amount_mismatch"]);
  });
  it("a failed payment never yields a paid order, and expiry returns the stock", async () => {
    const o = await card(3);
    await webhook(db, "payment_failed", o.ref, o.total, { pi: "pi_e" });
    expect(await row(o.ref)).toEqual({ status: "payment_pending", payment_status: "pending" });
    await webhook(db, "payment_expired", o.ref, null, { pi: "pi_e" });
    expect(await row(o.ref)).toEqual({ status: "failed", payment_status: "failed" });
    expect((await db.q("select stock_quantity s from public.products where id=2"))[0].s).toBe(50);
  });
  it("flags money that arrives after cancellation, and a second payment for one order", async () => {
    const late = await card();
    await as(db.pool, user(CASEY), (c) => rpc(c, "cancel_order", { p_ref: late.ref }));
    expect((await webhook(db, "payment_succeeded", late.ref, late.total, { pi: "pi_f" })).outcome).toBe("late_payment");
    expect(await row(late.ref)).toEqual({ status: "cancelled", payment_status: "paid" });
    const twice = await card();
    await webhook(db, "payment_succeeded", twice.ref, twice.total, { pi: "pi_g" });
    expect((await webhook(db, "payment_succeeded", twice.ref, twice.total, { pi: "pi_h" })).outcome).toBe("duplicate_payment");
    expect([await alerts(late.id), await alerts(twice.id)]).toEqual([["late_payment"], ["duplicate_payment"]]);
  });
  it("records disputes and unmatched events for staff", async () => {
    const o = await card();
    await webhook(db, "payment_succeeded", o.ref, o.total, { pi: "pi_i" });
    await webhook(db, "dispute_opened", null, o.total, { pi: "pi_i" });
    expect((await row(o.ref)).payment_status).toBe("disputed");
    await webhook(db, "dispute_lost", null, o.total, { pi: "pi_i" });
    expect((await row(o.ref)).payment_status).toBe("charged_back");
    expect((await webhook(db, "payment_succeeded", "RV-NOPE", 5, { pi: "pi_none" })).outcome).toBe("unmatched");
  });
});

describe("refunds", () => {
  const paid = async (pi) => { const o = await card(2); await webhook(db, "payment_succeeded", o.ref, o.total, { pi }); return o; };
  it("cannot be run twice or exceed what was paid, even at the same moment", async () => {
    const o = await paid("pi_r1"); const key = randomUUID();
    const same = await Promise.all([refund(o.id, 100, key), refund(o.id, 100, key), refund(o.id, 100, key)]);
    expect(new Set(same.map((r) => r.refund_id)).size).toBe(1);
    const race = await Promise.all([1, 2, 3].map(() => code(refund(o.id, o.total - 100))));
    expect(race.filter((r) => r === "OK")).toHaveLength(1);
    expect(race.filter((r) => r === "REFUND_TOO_LARGE")).toHaveLength(2);
  });
  it("moves through pending, partial and full, restocking unshipped goods once", async () => {
    const o = await paid("pi_r2");
    await refund(o.id, 200);
    expect((await row(o.ref)).status).toBe("refund_pending");
    await webhook(db, "refund_succeeded", o.ref, 200, { pi: "pi_r2", refund: "re_1" });
    expect(await row(o.ref)).toEqual({ status: "partially_refunded", payment_status: "partially_refunded" });
    expect((await db.q("select stock_quantity s from public.products where id=2"))[0].s).toBe(48);
    await refund(o.id, o.total - 200);
    await webhook(db, "refund_succeeded", o.ref, o.total - 200, { pi: "pi_r2", refund: "re_2" });
    await webhook(db, "refund_succeeded", o.ref, o.total - 200, { pi: "pi_r2", refund: "re_2" });
    expect(await row(o.ref)).toEqual({ status: "refunded", payment_status: "refunded" });
    expect((await db.q("select stock_quantity s from public.products where id=2"))[0].s).toBe(50);
  });
  it("restores the previous state when the provider rejects a refund", async () => {
    const o = await paid("pi_r3");
    await refund(o.id, 50);
    await webhook(db, "refund_failed", o.ref, 50, { pi: "pi_r3", refund: "re_3" });
    expect(await row(o.ref)).toEqual({ status: "paid", payment_status: "paid" });
  });
  it("needs permission, a recent password check, and money to have been taken", async () => {
    const o = await paid("pi_r4"); const unpaid = await card();
    expect(await code(refund(o.id, 1, randomUUID(), user(CASEY)))).toBe("FORBIDDEN");
    expect(await code(refund(o.id, 1, randomUUID(), staleAuth(ADMIN)))).toBe("REAUTH_REQUIRED");
    expect(await code(refund(unpaid.id, 1))).toBe("NOTHING_TO_REFUND");
    expect(await code(refund(1, 1))).toBe("NOTHING_TO_REFUND"); // legacy simulated payment
  });
  it("a paid order cannot be cancelled past the refund process", async () => {
    const o = await paid("pi_r5");
    expect(await code(as(db.pool, user(CASEY), (c) => rpc(c, "cancel_order", { p_ref: o.ref })))).toBe("CANNOT_CANCEL");
    expect(await code(as(db.pool, user(ADMIN), (c) => rpc(c, "admin_update_order", { p_id: o.id, p_status: "cancelled" })))).toBe("REFUND_FIRST");
  });
});

describe("cash on delivery", () => {
  it("is unpaid until staff confirm the cash", async () => {
    const { order: o } = await order(db, user(CASEY), [{ product_id: 1, qty: 1 }], { method: "cod" });
    expect(o).toMatchObject({ payment_status: "due_on_delivery", is_demo: false });
    await as(db.pool, user(ADMIN), (c) => rpc(c, "admin_confirm_cash_received", { p_id: o.id }));
    expect((await row(o.ref)).payment_status).toBe("paid");
    expect(await code(as(db.pool, user(ADMIN), (c) => rpc(c, "admin_confirm_cash_received", { p_id: o.id })))).toBe("INVALID_TRANSITION");
  });
});
