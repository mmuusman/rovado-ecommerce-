import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, as, rpc, user } from "../harness/db.mjs";
import { ADMIN, CASEY, ROBIN, freshDb } from "../harness/fixture.mjs";
import { code, order, staleAuth } from "../harness/shop.mjs";

let db;
beforeAll(async () => { db = await freshDb(); });
afterAll(() => db.close());
const sql = (who, q, v) => as(db.pool, who, (c) => c.query(q, v));
const call = (who, fn, args) => as(db.pool, who, (c) => rpc(c, fn, args));
const setRole = (id, role) => db.q("update public.profiles set role=$2 where id=$1", [id, role]);

describe("customers", () => {
  it("see only their own orders, items, history and profile", async () => {
    await order(db, user(ROBIN), [{ product_id: 1, qty: 1 }]);
    for (const [t, col] of [["orders", "user_id"], ["profiles", "id"]]) {
      const { rows } = await sql(user(CASEY), `select ${col} o from public.${t}`);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.o === CASEY)).toBe(true);
    }
    const { rows } = await sql(user(CASEY), "select distinct o.user_id from public.order_items i join public.orders o on o.id=i.order_id");
    expect(rows).toEqual([{ user_id: CASEY }]);
  });
  it.each(["payments", "payment_events", "admin_audit_logs", "inventory_movements", "order_notes", "store_settings", "coupon_redemptions", "role_permissions", "storefront_events", "contacts", "promotions"])("cannot read %s", async (t) => {
    expect((await sql(user(CASEY), `select * from public.${t}`)).rows).toHaveLength(0);
  });
  it("cannot write prices, stock, orders, settings or roles", async () => {
    const tries = ["update public.products set price=1 where id=1", "update public.products set stock_quantity=999 where id=1", "update public.promotions set value=99", "update public.shipping_methods set price=0"];
    for (const q of tries) expect((await sql(user(CASEY), q).catch(() => ({ rowCount: 0 }))).rowCount).toBe(0);
    for (const q of ["update public.orders set total=0", "delete from public.orders", "delete from public.products", "insert into public.payments (order_id,provider,provider_ref,amount,currency,status) values (1,'x','y',1,'USD','succeeded')", "update public.store_settings set payment_mode='live'", "insert into public.role_permissions values ('customer','staff.manage')", "select * from private.secrets", "select private.guest_token('RV-X')", "truncate public.orders"])
      expect(await code(sql(user(CASEY), q))).toBe("42501");
  });
  it("cannot promote themselves by any route", async () => {
    expect(await code(sql(user(CASEY), "update public.profiles set role='admin' where id=$1", [CASEY]))).toBe("42501");
    expect(await code(sql(user(CASEY), "insert into public.profiles (id,role) values ($1,'admin') on conflict (id) do update set role='admin'", [CASEY]))).toBe("42501");
    expect(await code(call(user(CASEY), "admin_set_role", { p_user_id: CASEY, p_role: "admin" }))).toBe("FORBIDDEN");
  });
  it("can still edit their own name and phone", async () => {
    expect((await sql(user(CASEY), "update public.profiles set full_name='Casey C', phone='123' where id=$1", [CASEY])).rowCount).toBe(1);
  });
  it("every staff function refuses customers and visitors", async () => {
    const fns = await db.q("select p.oid::regprocedure::text sig, proname, pronargs - pronargdefaults n, array(select format_type(t,null) from unnest(proargtypes) t) types from pg_proc p where pronamespace='public'::regnamespace and proname like 'admin\\_%'");
    expect(fns.length).toBeGreaterThan(12);
    for (const f of fns) {
      const args = f.types.slice(0, f.n).map((t) => ({ uuid: `'${ROBIN}'::uuid`, jsonb: "'{}'::jsonb", text: "'processing'" })[t] ?? `1::${t}`).join(",");
      expect([f.sig, await code(sql(user(CASEY), `select public.${f.proname}(${args})`))]).toEqual([f.sig, "FORBIDDEN"]);
      expect([f.sig, await code(sql(anon(), `select public.${f.proname}(${args})`))]).toEqual([f.sig, "42501"]);
    }
  });
});

describe("staff roles", () => {
  const allowed = { support_agent: [0, 1, 0, 0, 1], fulfillment_operator: [0, 1, 1, 0, 0], product_manager: [1, 0, 0, 0, 0], store_manager: [1, 1, 1, 1, 1], admin: [1, 1, 1, 1, 1] };
  it.each(Object.entries(allowed))("%s gets exactly its permissions", async (role, want) => {
    await setRole(ROBIN, role);
    const who = user(ROBIN);
    const price = (await sql(who, "update public.products set price=price where id=1").catch(() => ({ rowCount: 0 }))).rowCount;
    const read = (await sql(who, "select 1 from public.orders where user_id=$1", [CASEY])).rows.length > 0 ? 1 : 0;
    const { order: o } = await order(db, anon(`10.9.0.${Math.floor(Math.random() * 250)}`), [{ product_id: 1, qty: 1 }]);
    const ship = (await code(call(who, "admin_update_order", { p_id: o.id, p_status: "processing" }))) === "OK" ? 1 : 0;
    const metrics = (await code(call(who, "admin_metrics", {}))) === "OK" ? 1 : 0;
    const customers = (await code(call(who, "admin_customers", {}))) === "OK" ? 1 : 0;
    expect([price, read, ship, metrics, customers]).toEqual(want);
    await setRole(ROBIN, "customer");
  });
  it("role changes need an administrator, a recent password check, and are audited", async () => {
    expect(await code(call(staleAuth(ADMIN), "admin_set_role", { p_user_id: ROBIN, p_role: "support_agent" }))).toBe("REAUTH_REQUIRED");
    await call(user(ADMIN), "admin_set_role", { p_user_id: ROBIN, p_role: "support_agent" });
    const [a] = await db.q("select actor_id, details from public.admin_audit_logs where action='staff.role_changed' order by id desc limit 1");
    expect(a).toEqual({ actor_id: ADMIN, details: { from: "customer", to: "support_agent" } });
    expect(await code(call(user(ADMIN), "admin_set_role", { p_user_id: ADMIN, p_role: "customer" }))).toBe("OWN_ROLE");
    await setRole(ROBIN, "customer");
  });
  it("removing a role takes effect on the next request, without waiting for the token to expire", async () => {
    await setRole(ROBIN, "store_manager");
    expect(await code(call(user(ROBIN), "admin_metrics", {}))).toBe("OK");
    await setRole(ROBIN, "customer");
    expect(await code(call(user(ROBIN), "admin_metrics", {}))).toBe("FORBIDDEN");
  });
  it("the last administrator cannot be removed", async () => {
    await expect(setRole(ADMIN, "customer")).rejects.toMatchObject({ hint: "LAST_ADMIN" });
  });
  it("two-step verification can be enforced for all staff access", async () => {
    expect(await code(call(user(ADMIN), "admin_update_settings", { p_changes: { require_staff_mfa: true } }))).toBe("MFA_FIRST");
    await call(user(ADMIN, { aal: "aal2" }), "admin_update_settings", { p_changes: { require_staff_mfa: true } });
    expect(await code(call(user(ADMIN), "admin_metrics", {}))).toBe("FORBIDDEN");
    expect(await call(user(ADMIN), "my_access", {})).toMatchObject({ mfa_required: true, code_required: false }); // not set up yet: must still reach the set-up page
    expect(await code(call(user(ADMIN, { aal: "aal2" }), "admin_metrics", {}))).toBe("OK");
    await call(user(ADMIN, { aal: "aal2" }), "admin_update_settings", { p_changes: { require_staff_mfa: false } });
  });
  it("anyone who turned on two-step verification is held to it, so a stolen password alone opens nothing", async () => {
    const { order: { ref, id: orderId }, access_token: token } = await order(db, user(CASEY), [{ product_id: 2, qty: 1 }]);
    const factor = (id, status) => db.q("insert into auth.mfa_factors (user_id, factor_type, status) values ($1, 'totp', $2)", [id, status]);
    const reads = async (who) => (await Promise.all(["orders", "order_items", "profiles"].map((t) => sql(who, `select 1 from public.${t}`)))).map((r) => r.rows.length > 0);
    await factor(ADMIN, "unverified"); // setting it up without finishing must not lock anyone out
    expect(await code(call(user(ADMIN), "admin_metrics", {}))).toBe("OK");
    await factor(ADMIN, "verified"); await factor(CASEY, "verified");
    try {
      for (const id of [ADMIN, CASEY]) {
        expect(await reads(user(id))).toEqual([false, false, false]);
        expect(await call(user(id), "my_access", {})).toMatchObject({ permissions: [], mfa_required: true, code_required: true });
        expect(await reads(user(id, { aal: "aal2" }))).toEqual([true, true, true]);
        expect((await call(user(id, { aal: "aal2" }), "my_access", {})).mfa_required).toBe(false);
        // The functions kept for the old site must not be a way round it.
        expect(await call(user(id), "get_order_details", { p_order_id: orderId })).toBeNull();
        expect((await call(user(id, { aal: "aal2" }), "get_order_details", { p_order_id: orderId })).id).toBe(orderId);
      }
      expect(await code(call(user(ADMIN), "admin_metrics", {}))).toBe("FORBIDDEN");
      expect(await code(call(user(ADMIN), "update_order_status_admin", { p_order_id: orderId, p_status: "processing" }))).not.toBe("OK");
      expect(await code(call(user(ADMIN, { aal: "aal2" }), "admin_metrics", {}))).toBe("OK");
      expect(await code(call(user(CASEY, { aal: "aal2" }), "get_order", { p_ref: ref }))).toBe("OK");
      expect(await code(call(user(CASEY), "get_order", { p_ref: ref }))).toBe("ORDER_NOT_FOUND");
      expect(await code(call(user(CASEY), "get_order", { p_ref: ref, p_token: token }))).toBe("OK"); // the private link is its own proof
      for (const fn of ["export_my_data", "request_account_deletion"]) expect(await code(call(user(CASEY), fn, {}))).toBe("SECOND_STEP_REQUIRED");
      expect((await sql(user(CASEY), "update public.profiles set full_name='Thief' where id=$1", [CASEY])).rowCount).toBe(0);
    } finally { await db.q("delete from auth.mfa_factors"); }
  });
});

describe("operations", () => {
  it("real-money mode stays locked until every prerequisite is confirmed", async () => {
    const e = await call(user(ADMIN), "admin_update_settings", { p_changes: { payment_mode: "live" } }).catch((x) => x);
    expect(e.hint).toBe("NOT_READY");
    expect(JSON.parse(e.detail).length).toBeGreaterThan(5);
    expect((await db.q("select payment_mode from public.store_settings"))[0].payment_mode).toBe("demo");
  });
  it("allows only valid order steps", async () => {
    const { order: o } = await order(db, user(CASEY), [{ product_id: 2, qty: 1 }]);
    const to = (s, extra = {}) => call(user(ADMIN), "admin_update_order", { p_id: o.id, p_status: s, ...extra });
    expect(await code(to("delivered"))).toBe("INVALID_TRANSITION");
    expect(await code(to("refunded"))).toBe("INVALID_TRANSITION");
    await to("processing");
    const r = await to("shipped", { p_carrier: "Test Courier", p_tracking_number: "TC1" });
    expect(r).toMatchObject({ status: "shipped", carrier: "Test Courier", next_statuses: expect.arrayContaining(["delivered"]) });
    await to("delivered");
    expect(await code(to("processing"))).toBe("INVALID_TRANSITION");
    const ret = await call(user(CASEY), "request_return", { p_ref: o.ref, p_reason: "damaged" });
    expect(ret.returns).toHaveLength(1);
    expect(await code(call(user(CASEY), "request_return", { p_ref: o.ref, p_reason: "damaged" }))).toBe("RETURN_EXISTS");
  });
  it("stock corrections cannot go negative and keep their reason", async () => {
    expect(await code(call(user(ADMIN), "admin_adjust_stock", { p_product_id: 3, p_delta: -999, p_reason: "count" }))).toBe("STOCK_INVALID");
    await call(user(ADMIN), "admin_adjust_stock", { p_product_id: 3, p_delta: 5, p_reason: "Delivery received" });
    const [m] = await db.q("select delta, reason, note, actor_id from public.inventory_movements where product_id=3 order by id desc limit 1");
    expect(m).toEqual({ delta: 5, reason: "adjustment", note: "Delivery received", actor_id: ADMIN });
  });
  it("audits direct price edits", async () => {
    await sql(user(ADMIN), "update public.products set price=1000 where id=1");
    const [a] = await db.q("select details->'price' p from public.admin_audit_logs where action='products.update' order by id desc limit 1");
    expect(a.p).toEqual({ from: 999.99, to: 1000 });
  });
  it("revenue excludes demo and simulated orders", async () => {
    const m = await call(user(ADMIN), "admin_metrics", {});
    expect(m.revenue).toBe(0);
    expect(m.demo_orders).toBeGreaterThan(0);
  });
});

describe("personal data", () => {
  it("support requests get a reference and are rate limited", async () => {
    const send = () => code(call(anon("192.0.2.50"), "submit_support_request", { p_name: "Sam Shopper", p_email: "sam@x.test", p_topic: "Order", p_message: "Where is my order please?" }));
    const r = []; for (let i = 0; i < 6; i++) r.push(await send());
    expect(r).toEqual(["OK", "OK", "OK", "OK", "OK", "RATE_LIMITED"]);
  });
  it("customers can export their data and request deletion after confirming their password", async () => {
    const d = await call(user(CASEY), "export_my_data", {});
    expect(d.profile.email).toBe("casey@rovado.test");
    expect(JSON.stringify(d)).not.toContain("robin@");
    expect(await code(call(staleAuth(CASEY), "request_account_deletion", {}))).toBe("REAUTH_REQUIRED");
    expect(await code(call(user(CASEY), "request_account_deletion", {}))).toBe("OK");
  });
});
it("lets only catalogue staff manage product photos", async () => {
  const put = (who, name) => code(as(db.pool, who, (c) => c.query("insert into storage.objects (bucket_id,name) values ('product-photos',$1)", [name])));
  expect(await put(user(ADMIN), "a.webp")).toBe("OK");
  for (const who of [anon(), user(CASEY)]) {
    expect(await put(who, "b.webp")).toBe("42501");
    expect((await as(db.pool, who, (c) => c.query("select 1 from storage.objects where bucket_id='product-photos'"))).rows).toHaveLength(0);
  }
  expect((await as(db.pool, user(CASEY), (c) => c.query("delete from storage.objects where bucket_id='product-photos'"))).rowCount).toBe(0);
});
it("asks who someone is once per query, not once per row", async () => {
  const slow = await db.q(`select tablename || '.' || policyname as rule from pg_policies where schemaname='public'
    and regexp_replace(concat(qual, ' ', with_check), '\\( SELECT (auth\\.uid|is_admin|has_permission|second_step_done)\\(', '', 'g') ~ '(auth\\.uid|is_admin|has_permission|second_step_done)\\('`);
  expect(slow).toEqual([]);
});
