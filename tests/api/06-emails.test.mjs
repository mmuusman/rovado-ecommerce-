import http from "node:http";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../backend/src/app.js";
import { loadConfig } from "../../backend/src/config.js";
import { createMailer, renderEmail } from "../../backend/src/emails.js";
import { ANON_KEY, SERVICE_KEY, startApi } from "../harness/api.mjs";
import { anon, as, rpc, service, user } from "../harness/db.mjs";
import { ADMIN, CASEY, freshDb } from "../harness/fixture.mjs";
import { code, goLive, order, webhook } from "../harness/shop.mjs";

let db, api, provider, env, answer = [], inbox = [], keys = [];
beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = await freshDb(); api = await startApi({ dbUrl: db.url });
  provider = http.createServer((req, res) => {
    let body = ""; req.on("data", (d) => (body += d)).on("end", () => {
      const status = answer.shift() ?? 200; keys.push(req.headers["idempotency-key"]);
      if (status === 200) inbox.push({ ...JSON.parse(body), key: req.headers["idempotency-key"], auth: req.headers.authorization, path: req.url });
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(status === 200 ? { id: `mail_${inbox.length}` } : { message: "no" }));
    });
  });
  await new Promise((r) => provider.listen(0, "127.0.0.1", r));
  env = { APP_ENV: "production", SUPABASE_URL: api.url, SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, SITE_URL: "https://shop.test", EMAIL_API_KEY: "re_test", EMAIL_FROM: "ROVADO <orders@shop.test>", EMAIL_API_URL: `http://127.0.0.1:${provider.address().port}` };
  await db.q("update public.products set stock_quantity=100, stock='in'");
});
beforeEach(async () => { answer = []; inbox = []; keys = []; await db.q("delete from private.order_emails; delete from private.rate_limits; update public.store_settings set payment_mode='demo'"); });
afterAll(async () => { provider?.close(); await api?.stop(); await db?.close(); });
const mailer = (over = {}) => { const config = loadConfig({ ...env, ...over }); return createMailer({ config, db: createApp(config).serviceDb }); };
const place = (method, who = anon()) => order(db, who, [{ product_id: 1, qty: 2 }], { method });
const admin = (fn, args) => as(db.pool, user(ADMIN), (c) => rpc(c, fn, args));
const queue = () => db.q("select kind, status, attempts, next_attempt_at > now() waiting from private.order_emails order by id");
const due = () => db.q("update private.order_emails set next_attempt_at = now()");

describe("order emails", () => {
  it("follow a real order from placing to refund, once each", async () => {
    await goLive(db); const deliver = mailer();
    const o = await place("card"); const { ref, total, id } = o.order;
    expect(await deliver()).toBe(0); // nothing is confirmed until the provider says it is paid
    const pi = `pi_${randomUUID()}`, paid = randomUUID();
    await webhook(db, "payment_succeeded", ref, total, { pi, id: paid }); await webhook(db, "payment_succeeded", ref, total, { pi, id: paid });
    await deliver(); await deliver();
    expect(inbox.map((m) => m.subject)).toEqual([`Payment received for order ${ref}`]);
    expect(inbox[0]).toMatchObject({ to: ["casey@rovado.test"], from: "ROVADO <orders@shop.test>", path: "/emails", auth: "Bearer re_test" });
    expect(inbox[0].text).toContain(`https://shop.test/order/${ref}#t=${o.access_token}`);
    await admin("admin_update_order", { p_id: id, p_status: "processing" });
    await admin("admin_update_order", { p_id: id, p_status: "shipped", p_carrier: "DHL", p_tracking_number: "JD-123" });
    await admin("admin_update_order", { p_id: id, p_status: "delivered" });
    const { refund_id: refund } = await admin("admin_request_refund", { p_id: id, p_amount: 5, p_reason: "Goodwill", p_idempotency_key: randomUUID() });
    expect(refund).toBeTruthy();
    await webhook(db, "refund_succeeded", ref, 5, { pi, refund: "re_1" });
    await deliver();
    expect(inbox.slice(1).map((m) => m.subject)).toEqual([`Order ${ref} is on its way`, `Order ${ref} was delivered`, `Refund for order ${ref}`]);
    expect(inbox[1].text).toContain("DHL"); expect(inbox[1].text).toContain("JD-123");
    expect(inbox[3].text).toContain("$5.00");
    expect(new Set(inbox.map((m) => m.key)).size).toBe(4);
    expect((await admin("admin_order", { p_id: id })).emails.map((e) => e.status)).toEqual(Array(4).fill("accepted"));
  });
  it("confirm cash orders, cancellations and returns", async () => {
    await goLive(db); const deliver = mailer();
    const o = await place("cod"); await deliver();
    expect(inbox[0].subject).toBe(`We have your order ${o.order.ref}`); expect(inbox[0].text).toMatch(/pay .* on delivery/i);
    await as(db.pool, anon(), (c) => rpc(c, "cancel_order", { p_ref: o.order.ref, p_token: o.access_token })); await deliver();
    expect(inbox[1].subject).toBe(`Order ${o.order.ref} was cancelled`);
    const r = await place("cod", user(CASEY));
    for (const s of ["processing", "shipped", "delivered"]) await admin("admin_update_order", { p_id: r.order.id, p_status: s });
    const { returns: [ret] } = await as(db.pool, user(CASEY), (c) => rpc(c, "request_return", { p_ref: r.order.ref, p_reason: "damaged" }));
    await admin("admin_update_return", { p_id: ret.id, p_status: "approved", p_note: "Use the <b>prepaid</b> label" });
    await deliver();
    expect(inbox.at(-2).subject).toBe(`We have your return request for order ${r.order.ref}`);
    expect(inbox.at(-1).subject).toBe(`Your return for order ${r.order.ref} was approved`);
    expect(inbox.at(-1).html).toContain("Use the &lt;b&gt;prepaid&lt;/b&gt; label");
  });
  it("never go out for demonstration orders", async () => {
    await place("demo"); await place("cod");
    expect(await queue()).toEqual([]);
  });
  it("try again later when the provider is down, then stop and let staff resend", async () => {
    await goLive(db); const deliver = mailer(); const o = await place("cod");
    answer = [500]; await deliver();
    expect(await queue()).toMatchObject([{ status: "queued", attempts: 1, waiting: true }]);
    expect(await deliver()).toBe(0);
    answer = [429, 503, 500, 500, 500]; for (let i = 0; i < 5; i++) { await due(); await deliver(); }
    expect(await queue()).toMatchObject([{ status: "failed", attempts: 6 }]);
    await due(); expect(await deliver()).toBe(0);
    const [e] = (await admin("admin_order", { p_id: o.order.id })).emails;
    expect(await code(as(db.pool, user(CASEY), (c) => rpc(c, "admin_retry_order_email", { p_id: e.id })))).toBe("FORBIDDEN");
    await admin("admin_retry_order_email", { p_id: e.id }); await deliver();
    expect(inbox).toHaveLength(1); expect(await queue()).toMatchObject([{ status: "accepted" }]);
    // Automatic attempts share a key, so none is sent twice. "Send again" is a new message: the provider refuses an old key with changed content.
    expect(new Set(keys.slice(0, 6)).size).toBe(1); expect(keys[6]).not.toBe(keys[0]);
  });
  it("give up at once on an address the provider refuses, without holding up the others", async () => {
    await goLive(db); await place("cod"); await place("cod");
    answer = [422]; await mailer()();
    expect((await queue()).map((q) => q.status)).toEqual(["failed", "accepted"]);
  });
  it("are picked up by one server only, and again if that server stopped halfway", async () => {
    await goLive(db); for (let i = 0; i < 6; i++) await place("cod");
    await Promise.all([mailer()(), mailer()(), mailer()()]);
    expect(inbox).toHaveLength(6); expect(new Set(inbox.map((m) => m.key)).size).toBe(6);
    await place("cod"); await as(db.pool, service(), (c) => rpc(c, "claim_order_emails", { p_limit: 5 }));
    expect(await mailer()()).toBe(0); await due(); expect(await mailer()()).toBe(1);
  });
  it("are dropped when they are too old to be useful, for example when a provider is connected months later", async () => {
    await goLive(db); await place("cod"); await db.q("update private.order_emails set created_at = now() - interval '4 days'");
    expect(await mailer()()).toBe(0); expect((await queue())[0].status).toBe("expired");
  });
  it("cannot be read or triggered by shoppers", async () => {
    for (const who of [anon(), user(CASEY), user(ADMIN)]) for (const [f, a] of [["claim_order_emails", {}], ["finish_order_email", { p_id: 1, p_outcome: "accepted" }]]) expect(await code(as(db.pool, who, (c) => rpc(c, f, a)))).toBe("42501");
  });
  it("go only to the test address outside production, and stay off without one", async () => {
    await goLive(db); await place("cod");
    expect(loadConfig({ ...env, APP_ENV: "staging" })).toMatchObject({ emailsReady: false, problems: [expect.stringMatching(/EMAIL_TEST_RECIPIENT/)] });
    await mailer({ APP_ENV: "staging", EMAIL_TEST_RECIPIENT: "me@shop.test" })();
    expect(inbox[0].to).toEqual(["me@shop.test"]); expect(inbox[0].subject).toMatch(/^\[staging\] /);
  });
  it("escape everything that came from a person", () => {
    const m = renderEmail({ kind: "order_received", token: "t", detail: {}, store: {}, order: { ref: "RV-1", currency: "USD", total: 1, subtotal: 1, items: [{ title: "<script>x</script>", qty: 1, price: 1 }], shipping_address: { full_name: "<img src=x>" } } }, "https://shop.test");
    expect(m.html).not.toMatch(/<script|<img/);
  });
});
