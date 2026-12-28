// The security migration goes to the live database first, while the old site is still running on it.
import fs from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { anon, as, rpc, service, user } from "../harness/db.mjs";
import { ADMIN, CASEY, ROBIN, freshDb } from "../harness/fixture.mjs";
import { code } from "../harness/shop.mjs";

let db;
beforeAll(async () => { db = await freshDb("tpl_lockdown"); });
afterAll(() => db.close());
const q = (who, s, v) => as(db.pool, who, (c) => c.query(s, v));

it("keeps everything the old site does for shoppers", async () => {
  expect((await q(anon(), "select * from public.products where is_active = true")).rows).toHaveLength(5);
  expect((await q(anon(), "select * from public.categories")).rows.length).toBeGreaterThan(0);
  expect((await q(anon(), "select * from public.reviews where product_id=1")).rows.length).toBeGreaterThan(0);
  expect((await q(anon(), "insert into public.contacts (first_name,last_name,email,message) values ('A','B','a@b.test','Hello there')")).rowCount).toBe(1);
  // Sign-up writes its own profile again as a safeguard.
  expect((await q(user(CASEY), "insert into public.profiles (id,email,full_name,role) values ($1,'casey@rovado.test','Casey C','customer') on conflict (id) do update set email=excluded.email, full_name=excluded.full_name, role=excluded.role", [CASEY])).rowCount).toBe(1);
  expect((await q(user(CASEY), "update public.profiles set full_name='Casey New', phone='+1', updated_at=now() where id=$1", [CASEY])).rowCount).toBe(1);
  expect((await q(user(CASEY), "insert into storage.objects (bucket_id,name) values ('avatars',$1)", [`${CASEY}/avatar-1.png`])).rowCount).toBe(1);
  const r = await as(db.pool, user(CASEY), (c) => rpc(c, "create_order_secure", { p_user_id: CASEY, p_items: [{ id: 1, title: "x", price: 999.99, qty: 1 }], p_billing: { email: "casey@rovado.test", stripe_status: "succeeded" }, p_payment_method: "stripe", p_notes: "", p_transaction: { status: "succeeded" } }));
  expect(r).toMatchObject({ success: true, order: { payment_status: "simulated", status: "processing" } });
  expect((await q(user(CASEY), "select * from public.orders where id=$1", [r.order_id])).rows).toHaveLength(1);
  expect((await q(user(CASEY), "select * from public.order_items where order_id=$1", [r.order_id])).rows).toHaveLength(1);
});
it("lets shoppers write and delete their own review, and forgets the kept address with it", async () => {
  expect((await q(user(ROBIN), "insert into public.reviews (product_id,user_id,user_name,user_email,rating,comment) values (4,$1,'Robin','robin@rovado.test',5,'Works well') returning user_email", [ROBIN])).rows[0].user_email).toBe(null);
  const one = await freshDb("tpl_lockdown", { max: 2 });
  expect((await as(one.pool, user(CASEY), (c) => c.query("delete from public.reviews where user_id=$1", [CASEY]))).rowCount).toBe(1);
  expect(await one.q("select 1 from private.review_emails")).toHaveLength(0);
  await one.close();
});
it("keeps the old admin area working, except deleting a profile", async () => {
  expect((await q(user(ADMIN), "select * from public.orders")).rows.length).toBeGreaterThan(1);
  expect((await q(user(ADMIN), "select * from public.profiles")).rows.length).toBeGreaterThan(1);
  expect((await as(db.pool, user(ADMIN), (c) => rpc(c, "update_order_status_admin", { p_order_id: 1, p_status: "shipped" }))).success).toBe(true);
  expect((await q(user(ADMIN), "update public.products set price=price where id=1")).rowCount).toBe(1);
  expect((await q(user(ADMIN), "update public.profiles set role='admin' where id=$1", [ROBIN])).rowCount).toBe(1);
  expect(await code(q(user(ADMIN), "delete from public.profiles where id=$1", [ROBIN]))).toBe("42501");
  expect((await as(db.pool, service(), (c) => rpc(c, "update_order_status_admin", { p_order_id: 1, p_status: "delivered" }))).success).toBe(true);
});
it("can be rolled back without reopening the holes", async () => {
  await db.q(fs.readFileSync(new URL("../../supabase/rollback/20261228000100_security_lockdown.down.sql", import.meta.url), "utf8"));
  expect((await q(user(ADMIN), "update public.orders set status='delivered' where id=1")).rowCount).toBe(1);
  expect(await code(q(user(CASEY), "update public.profiles set role='admin' where id=$1", [CASEY]))).toBe("42501");
  expect(await code(as(db.pool, anon(), (c) => rpc(c, "get_order_details", { p_order_id: 1 })))).toBe("42501");
});
