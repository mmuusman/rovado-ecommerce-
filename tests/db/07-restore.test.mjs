import fs from "node:fs";
import pg from "pg";
import { expect, it } from "vitest";
import { anon, as, buildDatabase, rpc, startCluster, user } from "../harness/db.mjs";
import { CASEY } from "../harness/fixture.mjs";
import { code, goLive, order, webhook } from "../harness/shop.mjs";

const connect = (cluster) => { const pool = new pg.Pool({ connectionString: cluster.url("shop"), max: 5 }); pool.on("error", () => {}); return { pool, q: async (s, v) => (await pool.query(s, v)).rows }; };
/** Row count and content checksum of every table in the shop. */
async function fingerprint(db) {
  const tables = await db.q("select schemaname||'.'||tablename t from pg_tables where schemaname in ('public','private','auth') order by 1");
  const out = {};
  for (const { t } of tables) out[t] = (await db.q(`select count(*)::int n, md5(coalesce(string_agg(md5(x::text), '' order by md5(x::text)), '')) h from ${t} x`))[0];
  return out;
}
it("restores a backup into a new server with every row intact and the shop working", async () => {
  const original = await startCluster(); let restored;
  const backup = `${original.dir}-backup`;
  try {
    await buildDatabase(original, "shop");
    let db = connect(original);
    await goLive(db);
    const { order: paid } = await order(db, user(CASEY), [{ product_id: 1, qty: 1 }], { method: "card" });
    await webhook(db, "payment_succeeded", paid.ref, paid.total);
    const before = await fingerprint(db);
    await db.pool.end();
    await original.stop({ keepFiles: true });
    fs.cpSync(original.dir, backup, { recursive: true }); // a cold copy of the data files

    const started = Date.now();
    restored = await startCluster({ restoreFrom: backup });
    db = connect(restored);
    expect(await fingerprint(db)).toEqual(before);
    expect(Object.keys(before).length).toBeGreaterThan(25);
    console.log(`Restored ${Object.keys(before).length} tables in ${Date.now() - started} ms`);
    expect((await as(db.pool, user(CASEY), (c) => rpc(c, "get_order", { p_ref: paid.ref, p_token: null }))).payment_status).toBe("paid");
    expect(await code(webhook(db, "payment_succeeded", paid.ref, paid.total, { id: "evt_after_restore" }))).toBe("OK");
    expect((await order(db, anon(), [{ product_id: 1, qty: 1 }], { method: "cod" })).order.ref).toMatch(/^RV-/);
    expect(await code(as(db.pool, user(CASEY), (c) => c.query("update public.profiles set role='admin' where id=$1", [CASEY])))).toBe("42501");
    await db.pool.end();
  } finally {
    await restored?.stop();
    for (const d of [original.dir, backup]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}, 60_000);
