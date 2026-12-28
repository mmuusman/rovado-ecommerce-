import fs from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { anon, as, rpc, user } from "../harness/db.mjs";
import { CASEY, freshDb } from "../harness/fixture.mjs";
import { code, order } from "../harness/shop.mjs";

let db;
beforeAll(async () => { db = await freshDb(); });
afterAll(() => db.close());
it("removes the old checkout without affecting the new shop", async () => {
  await db.q(fs.readFileSync(new URL("../../supabase/post-release/20261228_remove_legacy_checkout.sql", import.meta.url), "utf8"));
  await expect(as(db.pool, user(CASEY), (c) => rpc(c, "create_order_secure", { p_user_id: CASEY, p_items: [], p_billing: {} }))).rejects.toMatchObject({ code: "42883" }); // no such function
  expect(await code(as(db.pool, anon(), (c) => c.query("insert into public.contacts (first_name, last_name, email, message) values ('a','b','a@b.co','direct insert')")))).toBe("42501");
  const sent = await as(db.pool, anon(), (c) => rpc(c, "submit_support_request", { p_name: "Grace Guest", p_email: "g@example.com", p_topic: "Product question", p_message: "Is this in stock?" }));
  expect(sent.reference).toMatch(/^HELP-/);
  expect((await order(db, user(CASEY), [{ product_id: 1, qty: 1 }])).order.ref).toMatch(/^RV-/);
});
