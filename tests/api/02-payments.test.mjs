import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../backend/src/app.js";
import { loadConfig } from "../../backend/src/config.js";
import { ANON_KEY, SERVICE_KEY, sign, startApi } from "../harness/api.mjs";
import { startFakeStripe } from "../harness/fake-stripe.mjs";
import { ADMIN, CASEY, freshDb } from "../harness/fixture.mjs";
import { as, nowSec, rpc, user } from "../harness/db.mjs";
import { anon, goLive, order } from "../harness/shop.mjs";
import Stripe from "../../backend/node_modules/stripe/esm/stripe.esm.node.js";

const SECRET = "whsec_test_secret";
const stripeLib = new Stripe("sk_test_x");
let db, api, fake, base, server, off, offBase;
const listen = (app) => new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const post = async (path, body, headers = {}, root = base) => { const r = await fetch(root + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const event = (type, object, id = `evt_${randomUUID()}`) => JSON.stringify({ id, object: "event", type, created: nowSec(), data: { object } });
const hook = (payload, o = {}) => post("/api/payments/webhook", payload, { "stripe-signature": o.signature ?? stripeLib.webhooks.generateTestHeaderString({ payload, secret: o.secret ?? SECRET, ...(o.timestamp && { timestamp: o.timestamp }) }) });
const paidEvent = (o, pi, over = {}) => event("checkout.session.completed", { object: "checkout.session", id: "cs_1", payment_status: "paid", client_reference_id: o.order.ref, payment_intent: pi, amount_total: Math.round(o.order.total * 100), currency: "usd", ...over });
const orderRow = async (ref) => (await db.q("select id, status, payment_status from public.orders where public_ref=$1", [ref]))[0];
const token = (id, extra = {}) => sign({ ...user(id), exp: nowSec() + 600, ...extra });

beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = await freshDb(); await goLive(db);
  await db.q("update public.products set stock = 100");
  api = await startApi({ dbUrl: db.url }); fake = await startFakeStripe();
  const env = { SUPABASE_URL: api.url, SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: SECRET, SITE_URL: "http://shop.test" };
  server = await listen(createApp(loadConfig(env), { stripeOptions: fake.options }).app); base = `http://127.0.0.1:${server.address().port}`;
  off = await listen(createApp(loadConfig({ ...env, STRIPE_SECRET_KEY: "" })).app); offBase = `http://127.0.0.1:${off.address().port}`;
});
afterAll(async () => { for (const s of [server, off]) { s?.closeAllConnections(); s?.close(); } await fake?.stop(); await api?.stop(); await db?.close(); });
const place = (qty = 1) => db.q("select id from public.products where status='published' order by id limit 1").then(([p]) => order(db, anon(), [{ product_id: p.id, qty }], { method: "card" }));

describe("starting a payment", () => {
  it("charges the order total held by the database, whatever the browser sends", async () => {
    const o = await place();
    const r = await post("/api/payments/session", { order_ref: o.order.ref, access_token: o.access_token, amount: 1, total: 0.01 });
    expect(r.status).toBe(200);
    expect(r.body.url).toMatch(/^https:\/\/checkout\.stripe\.test/);
    const { form } = fake.calls.at(-1);
    expect(Number(form["line_items[0][price_data][unit_amount]"])).toBe(Math.round(o.order.total * 100));
    expect(form.success_url).toContain(`http://shop.test/order/${o.order.ref}`);
    expect(JSON.stringify(form)).not.toMatch(/card_number|cvc/i);
  });
  it("gives a double click the same Stripe session", async () => {
    const o = await place(); const body = { order_ref: o.order.ref, access_token: o.access_token };
    const [a, b] = await Promise.all([post("/api/payments/session", body), post("/api/payments/session", body)]);
    expect(a.body.url).toBe(b.body.url);
  });
  it("refuses someone else's order", async () => {
    const o = await place();
    const r = await post("/api/payments/session", { order_ref: o.order.ref, access_token: "wrong" });
    expect(r.body.error.code).toBe("ORDER_NOT_FOUND");
  });
  it("answers malformed requests without internal detail", async () => {
    expect((await post("/api/payments/session", "{bad")).body.error).toEqual({ code: "INVALID_REQUEST", message: "The request could not be read." });
    expect((await post("/api/payments/session", {})).status).toBe(400);
  });
});

describe("webhooks", () => {
  it("marks an order paid only after a correctly signed event", async () => {
    const o = await place();
    const payload = paidEvent(o, "pi_ok");
    for (const forged of [{ signature: "t=1,v1=bad" }, { signature: "" }, { secret: "whsec_other" }, { timestamp: nowSec() - 3600 }]) {
      const r = await hook(payload, forged);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe("INVALID_SIGNATURE");
    }
    expect((await orderRow(o.order.ref)).payment_status).toBe("pending");
    expect((await hook(payload)).status).toBe(200);
    expect(await orderRow(o.order.ref)).toMatchObject({ status: "paid", payment_status: "paid" });
  });
  it("rejects a body changed after signing", async () => {
    const o = await place(); const payload = paidEvent(o, "pi_t");
    const signature = stripeLib.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    expect((await hook(payload.replace("pi_t", "pi_x"), { signature })).status).toBe(400);
  });
  it("applies a replayed event once", async () => {
    const o = await place(); const payload = paidEvent(o, "pi_replay");
    const outcomes = [(await hook(payload)).body.outcome, (await hook(payload)).body.outcome, (await hook(payload)).body.outcome];
    expect(new Set(outcomes.slice(1)).size).toBe(1);
    expect(outcomes[1]).not.toBe(outcomes[0]);
    const { id } = await orderRow(o.order.ref);
    expect(await db.q("select count(*)::int n from public.payments where order_id=$1 and status='succeeded'", [id])).toEqual([{ n: 1 }]);
  });
  it("does not mark an underpaid order as paid", async () => {
    const o = await place();
    const r = await hook(paidEvent(o, "pi_low", { amount_total: 100 }));
    expect(r.body.outcome).toBe("amount_mismatch");
    expect((await orderRow(o.order.ref)).payment_status).not.toBe("paid");
  });
  it("asks Stripe to retry when the database is down", async () => {
    const o = await place(); const payload = paidEvent(o, "pi_retry");
    api.faults.failNext = "record_payment_event";
    const r = await hook(payload);
    expect(r.status).toBe(500);
    expect(r.body.error.message).not.toMatch(/Injected|database/i);
    expect((await hook(payload)).status).toBe(200);
    expect((await orderRow(o.order.ref)).payment_status).toBe("paid");
  });
});

describe("refunds", () => {
  const request = async (o, amount) => { const { id } = await orderRow(o.order.ref); return as(db.pool, user(ADMIN), (c) => rpc(c, "admin_request_refund", { p_id: id, p_amount: amount, p_reason: "Test refund", p_idempotency_key: randomUUID() })); };
  it("sends the amount staff approved once, and completes only on the webhook", async () => {
    const o = await place(); await hook(paidEvent(o, "pi_refund"));
    await request(o, 10);
    const { id } = await orderRow(o.order.ref);
    const [refund] = await db.q("select id from public.refunds where order_id=$1", [id]);
    const headers = { Authorization: `Bearer ${token(ADMIN)}` };
    const before = fake.calls.length;
    const [a, b] = await Promise.all([post("/api/payments/refund", { refund_id: refund.id, amount: 99999 }, headers), post("/api/payments/refund", { refund_id: refund.id }, headers)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const sent = fake.calls.slice(before);
    expect(new Set(sent.map((c) => c.key)).size).toBe(1); // Stripe executes one refund per idempotency key
    expect(sent[0].form).toMatchObject({ amount: "1000", payment_intent: "pi_refund" });
    expect((await orderRow(o.order.ref)).payment_status).toBe("refund_pending");
    await hook(event("refund.updated", { object: "refund", id: "re_done", status: "succeeded", amount: 1000, currency: "usd", payment_intent: "pi_refund", metadata: { order_ref: o.order.ref } }));
    expect((await orderRow(o.order.ref)).payment_status).toBe("partially_refunded");
  });
  it("refuses guests, customers and forged tokens", async () => {
    const id = randomUUID();
    expect((await post("/api/payments/refund", { refund_id: id })).status).toBe(401);
    expect((await post("/api/payments/refund", { refund_id: id }, { Authorization: `Bearer ${token(CASEY)}` })).status).toBe(403);
    expect((await post("/api/payments/refund", { refund_id: id }, { Authorization: `Bearer ${token(ADMIN)}x` })).status).toBe(403);
  });
});

describe("when payments are not configured", () => {
  it("says so and never pretends a payment happened", async () => {
    for (const path of ["session", "webhook", "refund"]) {
      const r = await post(`/api/payments/${path}`, {}, {}, offBase);
      expect(r.status).toBe(503);
      expect(r.body.error.message).toMatch(/No payment has been taken/);
    }
  });
});

describe("transport", () => {
  it("allows only configured origins", async () => {
    const h = async (origin) => (await fetch(`${base}/api/health`, { headers: { Origin: origin } })).headers.get("access-control-allow-origin");
    expect(await h("http://shop.test")).toBe("http://shop.test");
    expect(await h("https://evil.example")).toBeNull();
  });
  it("sends security headers and hides the framework", async () => {
    const r = await fetch(`${base}/api/health`);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("x-powered-by")).toBeNull();
  });
  it("reports readiness from the real database", async () => {
    expect(await (await fetch(`${base}/api/ready`)).json()).toEqual({ database: true, payments: true, emails: false, assistant: false });
    api.faults.failNext = "get_storefront";
    expect((await fetch(`${base}/api/ready`)).status).toBe(503);
  });
  it("limits repeated requests", async () => {
    const codes = []; for (let i = 0; i < 25; i++) codes.push((await post("/api/payments/session", {})).status);
    expect(codes).toContain(429);
  });
});
