// Proves each critical finding against a replica of the schema that is live
// today, then proves the same request is refused after the migrations.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, as, rpc, user } from "../harness/db.mjs";
import { CASEY, ROBIN, freshDb } from "../harness/fixture.mjs";

const billing = { first_name: "X", last_name: "Y", email: "x@y.test" };
const attacks = {
  "customer promotes self to admin": async (db) => {
    await as(db.pool, user(CASEY), (c) => c.query("update public.profiles set role='admin' where id=$1", [CASEY]));
    return (await db.q("select role from public.profiles where id=$1", [CASEY]))[0].role === "admin";
  },
  "anonymous visitor changes any order's status": async (db) => {
    await as(db.pool, anon(), (c) => rpc(c, "update_order_status_admin", { p_order_id: 1, p_status: "delivered" }));
    return (await db.q("select status from public.orders where id=1"))[0].status === "delivered";
  },
  "anonymous visitor reads another customer's order and address": async (db) =>
    (await as(db.pool, anon(), (c) => rpc(c, "get_order_details", { p_order_id: 1 })))?.billing?.email === "casey@rovado.test",
  "anonymous visitor creates an order owned by someone else": async (db) => {
    const r = await as(db.pool, anon(), (c) => rpc(c, "create_order_secure", { p_user_id: ROBIN, p_items: [{ id: 1, qty: 1 }], p_billing: billing }));
    return r.order.user_id === ROBIN;
  },
  "shopper names their own price": async (db) => {
    const r = await as(db.pool, user(CASEY), (c) => rpc(c, "create_order_secure", { p_user_id: CASEY, p_items: [{ id: 999999, title: "MacBook", price: 0.01, qty: 1 }], p_billing: billing }));
    return r.success === true;
  },
  "order is recorded as paid without any payment": async (db) => {
    const r = await as(db.pool, user(CASEY), (c) => rpc(c, "create_order_secure", { p_user_id: CASEY, p_items: [{ id: 1, qty: 1 }], p_billing: billing, p_transaction: { status: "succeeded" } }));
    return r.order.payment_status === "paid";
  },
  "shopper inserts a paid order row directly": async (db) => {
    await as(db.pool, user(CASEY), (c) => c.query("insert into public.orders (user_id,total,status,payment_status) values ($1,1,'delivered','paid')", [CASEY]));
    return (await db.q("select 1 from public.orders where total=1")).length === 1;
  },
  "public reads reviewers' email addresses": async (db) =>
    (await as(db.pool, anon(), (c) => c.query("select user_email from public.reviews"))).rows.some((r) => r.user_email),
  "customer deletes another customer's avatar": async (db) =>
    (await as(db.pool, user(ROBIN), (c) => c.query("delete from storage.objects where name like $1", [`${CASEY}/%`]))).rowCount > 0,
  "two shoppers both buy the last unit": async (db) => {
    const buy = (id) => as(db.pool, user(id), (c) => rpc(c, "create_order_secure", { p_user_id: id, p_items: [{ id: 4, qty: 1 }], p_billing: billing })).then(() => 1, () => 0);
    let sold = 0;
    for (let round = 0; round < 15 && sold < 2; round++) {
      await db.q("update public.products set stock_quantity=1, stock='in' where id=4");
      sold = (await Promise.all([CASEY, ROBIN, CASEY, ROBIN, CASEY, ROBIN].map(buy))).reduce((a, b) => a + b, 0);
    }
    return sold > 1;
  },
};

for (const [label, template, expected] of [["live schema (before)", "tpl_before", true], ["security migration alone", "tpl_lockdown", false], ["after migrations", "tpl_after", false]]) {
  describe(label, () => {
    let db;
    beforeAll(async () => { db = await freshDb(template); });
    afterAll(() => db.close());
    for (const [name, attack] of Object.entries(attacks)) {
      it(`${name}: ${expected ? "SUCCEEDS" : "refused"}`, async () => {
        expect(await attack(db).catch(() => false)).toBe(expected);
      });
    }
  });
}
