import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { anon, as, rpc, user } from "../harness/db.mjs";
import { ADMIN, CASEY, freshDb } from "../harness/fixture.mjs";
import { code, goLive, order, webhook } from "../harness/shop.mjs";

let db;
beforeAll(async () => { db = await freshDb(); });
afterAll(() => db.close());

it("rolls back with new-style orders present, keeping data and the old checkout working", async () => {
  await goLive(db);
  const { order: a } = await order(db, user(CASEY), [{ product_id: 1, qty: 1 }], { method: "card" });
  const { order: b } = await order(db, user(CASEY), [{ product_id: 2, qty: 1 }], { method: "card" });
  await webhook(db, "payment_succeeded", a.ref, a.total);
  const shared = async (from) => (await from.q("select md5(string_agg(pg_get_functiondef(p.oid), '' order by proname)) sum from pg_proc p where proname in ('is_admin','get_order_details','update_order_status_admin')"))[0].sum;
  const lockdownOnly = await freshDb("tpl_lockdown"), before = await shared(lockdownOnly); await lockdownOnly.close();
  expect(await shared(db)).not.toBe(before);
  const dir = path.resolve(import.meta.dirname, "../../supabase/rollback");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".sql")).sort().reverse()) await db.q(fs.readFileSync(path.join(dir, f), "utf8"));
  expect(await shared(db), "the functions the old site uses are as they were").toBe(before);
  expect((await db.q("select payment_status from public.orders where id=1"))[0].payment_status).toBe("paid");
  expect((await db.q("select count(*)::int n from public.orders"))[0].n).toBe(4);
  expect((await db.q("select status from public.orders where id=$1", [b.id]))[0].status).toBe("pending");
  const old = await as(db.pool, user(CASEY), (c) => rpc(c, "create_order_secure", { p_user_id: CASEY, p_items: [{ id: 1, qty: 1 }], p_billing: { email: "casey@rovado.test" } }));
  expect(old.success).toBe(true);
  expect((await as(db.pool, user(ADMIN), (c) => c.query("select 1 from public.orders"))).rows).toHaveLength(5);
  expect((await as(db.pool, anon(), (c) => c.query("select 1 from public.products"))).rows).toHaveLength(5);
  expect(await code(as(db.pool, user(CASEY), (c) => c.query("update public.profiles set role='admin' where id=$1", [CASEY])))).toBe("42501");
});
