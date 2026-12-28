// The live database has no backup, by the owner's decision. So no migration may lose a stored value: what it
// changes in an existing row must be kept, unchanged, where only the database owner can read it.
import fs from "node:fs";
import { expect, it } from "vitest";
import { anon, as, service, user } from "../harness/db.mjs";
import { ADMIN, freshDb } from "../harness/fixture.mjs";
import { code } from "../harness/shop.mjs";
const dir = new URL("../../supabase/", import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir), "utf8");
const later = fs.readdirSync(new URL("migrations/", dir)).filter((f) => f > "20261228000100_z").sort();
const TABLES = ["profiles", "categories", "products", "orders", "order_items", "reviews", "contacts", "wishlist", "addresses"];
const rows = async (db, t) => (await db.q(`select to_jsonb(x) j from ${t} x`)).map((r) => r.j);
const key = (r) => JSON.stringify(r.id ?? [r.user_id, r.product_id]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

it("later migrations keep every original value, and the rollback puts back what the old site shows", async () => {
  const db = await freshDb("tpl_lockdown", { max: 2 });
  await db.q("update public.products set title='  Padded title ', slug=null where id=2");
  const before = Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await rows(db, `public.${t}`)])));
  for (const f of later) await db.q(read(`migrations/${f}`));
  const lost = [];
  for (const t of TABLES) {
    const now = new Map((await rows(db, `public.${t}`)).map((r) => [key(r), r]));
    const [{ kept }] = await db.q("select to_regclass($1) is not null kept", [`private.backup_20261228_${t}`]);
    const copy = new Map(kept ? (await rows(db, `private.backup_20261228_${t}`)).map((r) => [key(r), r]) : []);
    for (const old of before[t]) for (const [col, value] of Object.entries(old)) {
      if (!same(now.get(key(old))?.[col], value) && !same(copy.get(key(old))?.[col], value)) lost.push(`${t}.${col}`);
    }
  }
  expect([...new Set(lost)]).toEqual([]);
  for (const f of fs.readdirSync(new URL("rollback/", dir)).filter((x) => x.endsWith(".sql") && x > "20261228000100_z").sort().reverse()) await db.q(read(`rollback/${f}`));
  for (const [t, cols] of [["categories", ["name"]], ["products", ["title", "slug", "category", "stock", "is_active"]], ["orders", ["payment_status"]]]) {
    const now = new Map((await rows(db, `public.${t}`)).map((r) => [key(r), r]));
    for (const old of before[t]) for (const c of cols) expect(now.get(key(old))[c], `${t}.${c}`).toEqual(old[c]);
  }
  await db.close();
});
it("nobody using the site can read the kept values", async () => {
  const db = await freshDb("tpl_after", { max: 4 });
  const kept = (await db.q("select format('%I.%I', schemaname, tablename) t from pg_tables where schemaname='private' and (tablename like 'backup_%' or tablename = 'review_emails')")).map((r) => r.t);
  expect(kept).toContain("private.review_emails");
  for (const who of [anon(), user(ADMIN), service()]) for (const t of kept) expect(await code(as(db.pool, who, (c) => c.query(`select 1 from ${t}`))), t).toBe("42501");
  await db.close();
});
