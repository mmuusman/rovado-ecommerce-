import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, as, rpc, user } from "../harness/db.mjs";
import { ADMIN, CASEY, ROBIN, freshDb } from "../harness/fixture.mjs";

let db;
beforeAll(async () => { db = await freshDb(); });
afterAll(() => db.close());
const call = (fn, args = {}, who = anon()) => as(db.pool, who, (c) => rpc(c, fn, args));
const titles = async (args) => (await call("search_catalog", args)).items.map((i) => i.title);

describe("search", () => {
  it.each([["laptop", 2], ["LAPTOPS", 2], ["smartphone", 3], ["samsung", 1], ["samsng", 1], ["  phone   pro ", 1], ["T-LT-1", 1], ["rtx 4070", 1], ["washing machine", 0], ["%", 5], ["'; drop table products;--", 0]])("%j finds %i", async (q, n) => {
    expect(await titles({ p_query: q })).toHaveLength(n);
  });
  it("puts available items first, then sorts", async () => {
    expect((await titles({ p_sort: "price_asc" })).slice(0, 2)).toEqual(["Test Laptop Air", "Test Phone Mini 128GB"]);
    expect((await titles({ p_sort: "price_asc" })).at(-1)).toBe("Test Phone Sold Out");
  });
  it("combines filters and keeps the other brands visible", async () => {
    const r = await call("search_catalog", { p_category: "cellphones", p_brands: ["apple"], p_in_stock: true });
    expect(r.total).toBe(1);
    expect(r.facets.brands.map((b) => b.name)).toEqual(["Apple", "Google", "Samsung"]);
  });
  it("pages without overlap", async () => {
    const [a, b] = await Promise.all([titles({ p_limit: 3 }), titles({ p_limit: 3, p_offset: 3 })]);
    expect(new Set([...a, ...b]).size).toBe(5);
  });
});

describe("honest product data", () => {
  it("shows only ratings backed by approved reviews, never the seeded counts", async () => {
    const r = await call("get_product", { p_key: "test-phone-pro-256gb" });
    expect(r.rating).toEqual({ average: 4, count: 1 });
    expect((await call("get_product", { p_key: "test-laptop-16" })).rating).toBeNull();
  });
  it("hides a previous price until staff confirm it", async () => {
    expect((await call("get_product", { p_key: "3" })).compare_at).toBeNull();
    await db.q("update public.products set compare_at_verified=true where id=3");
    expect((await call("get_product", { p_key: "3" })).compare_at).toBe(2499);
  });
  it("finds a product by its old numeric address and hides drafts", async () => {
    expect((await call("get_product", { p_key: "1" })).slug).toBe("test-phone-pro-256gb");
    await db.q("update public.products set status='draft' where id=2");
    expect(await call("get_product", { p_key: "2" })).toBeNull();
    expect((await as(db.pool, anon(), (c) => c.query("select 1 from public.products where id=2"))).rows).toHaveLength(0);
    await db.q("update public.products set status='published' where id=2");
  });
  it("lists only categories that contain products", async () => {
    await db.q("insert into public.categories (name, slug) values ('Cameras','cameras')");
    expect((await call("get_storefront")).categories.map((c) => [c.slug, c.count])).toEqual([["cellphones", 3], ["laptops", 2]]);
  });
});

describe("reviews", () => {
  it("wait for approval, are attributed to the signed-in customer, and stay one per product", async () => {
    const add = (status) => as(db.pool, user(ROBIN), (c) => c.query("insert into public.reviews (product_id,user_id,user_name,rating,comment,status,verified_purchase) values (1,$1,'The CEO',5,'An entirely honest opinion.',$2,true)", [ROBIN, status]));
    await add("approved");
    const [r] = await db.q("select id, status, user_name, verified_purchase from public.reviews where user_id=$1", [ROBIN]);
    expect(r).toMatchObject({ status: "pending", user_name: "Robin", verified_purchase: false });
    expect((await call("get_product", { p_key: "1" })).reviews).toHaveLength(1);
    await expect(add("approved")).rejects.toThrow(/duplicate/);
    await call("admin_moderate_review", { p_id: Number(r.id), p_status: "approved" }, user(ADMIN));
    expect((await call("get_product", { p_key: "1" })).rating).toEqual({ average: 4.5, count: 2 });
    await as(db.pool, user(ROBIN), (c) => c.query("update public.reviews set comment='Edited after approval, now with spam.', status='approved' where user_id=$1", [ROBIN]));
    expect((await db.q("select status from public.reviews where user_id=$1", [ROBIN]))[0].status).toBe("pending");
  });
});

it("counts an analytics event once however often it is sent", async () => {
  const e = { p_name: "product_view", p_dedupe_key: randomUUID(), p_visitor: randomUUID(), p_product_id: 1 };
  await Promise.all([call("track_event", e), call("track_event", e), call("track_event", e)]);
  expect(await db.q("select 1 from public.storefront_events")).toHaveLength(1);
});

// The site deployed today must keep working between applying the migrations and releasing the new frontend.
describe("currently deployed frontend", () => {
  const items = [{ id: 1, title: "Test Phone Pro 256GB", price: 999.99, qty: 1 }];
  it("can still check out, and the order is recorded truthfully", async () => {
    const r = await call("create_order_secure", { p_user_id: CASEY, p_items: items, p_billing: { first_name: "Casey", email: "casey@rovado.test" }, p_payment_method: "stripe", p_notes: "", p_transaction: { status: "succeeded" } }, user(CASEY));
    expect(r.success).toBe(true);
    expect(r.order).toMatchObject({ payment_status: "simulated", is_demo: true, total: 1029.99 });
  });
  it("still serves its product, order, review, contact and admin queries", async () => {
    const q = (who, s, v) => as(db.pool, who, (c) => c.query(s, v));
    expect((await q(anon(), "select * from public.products where is_active = true")).rows).toHaveLength(5);
    expect((await q(anon(), "select * from public.reviews where product_id=1")).rows.length).toBeGreaterThan(0);
    expect((await q(user(CASEY), "select * from public.orders where user_id=$1", [CASEY])).rows.length).toBeGreaterThan(0);
    expect((await q(anon(), "insert into public.contacts (first_name,last_name,email,message) values ('A','B','a@b.test','Hello there')")).rowCount).toBe(1);
    expect((await q(user(CASEY), "insert into storage.objects (bucket_id,name) values ('avatars',$1)", [`${CASEY}/new.jpg`])).rowCount).toBe(1);
    expect((await q(user(ADMIN), "update public.profiles set role='support_agent' where id=$1", [ROBIN])).rowCount).toBe(1);
    expect((await call("update_order_status_admin", { p_order_id: 1, p_status: "shipped" }, user(ADMIN))).success).toBe(true);
  });
  it("legacy card orders are relabelled and the originals are kept", async () => {
    expect((await db.q("select is_demo, payment_status from public.orders where id=1"))[0]).toEqual({ is_demo: true, payment_status: "simulated" });
    expect((await db.q("select payment_status from private.backup_20261228_orders where id=1"))[0].payment_status).toBe("paid");
    expect((await db.q("select is_demo, payment_status from public.orders where id=2"))[0]).toEqual({ is_demo: false, payment_status: "pending" });
  });
});
