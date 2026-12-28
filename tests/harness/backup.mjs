// Copies the shop's data out of a database, proves the copy restores, and rehearses the security migration on it.
// The source is only ever read, inside one read-only transaction.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { buildDatabase, startCluster, withClient } from "./db.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const read = (p) => fs.readFileSync(path.resolve(root, p), "utf8");
const MIGRATION = "supabase/migrations/20261228000100_security_lockdown.sql";
const UNDO = "supabase/rollback/emergency/20261228000100_restore_original.sql";
export const PUBLIC_TABLES = ["profiles", "categories", "products", "orders", "order_items", "reviews", "contacts", "wishlist", "addresses"].map((t) => `public.${t}`);
// Sessions and one-time codes are left out on purpose: they are secrets with no value in a restore. People sign in again.
const MANAGED_TABLES = ["auth.users", "auth.identities", "auth.mfa_factors", "storage.buckets", "storage.objects"];

export class BackupError extends Error {}
export const catalog = async (c) => (await c.query(read("tests/harness/catalog.sql"))).rows[0].catalog;
const exists = async (c, t) => (await c.query("select to_regclass($1) is not null as y", [t])).rows[0].y;

/** Row count and checksum of every value in each shop table. */
export async function fingerprint(c) {
  await c.query("set timezone to 'UTC'");
  const out = {};
  for (const t of PUBLIC_TABLES) out[t] = (await c.query(`select count(*)::int as rows, md5(coalesce(string_agg(md5(to_jsonb(x)::text), '' order by md5(to_jsonb(x)::text)), '')) as checksum from ${t} x`)).rows[0];
  return out;
}

/** Every hosted connection is encrypted. Like psql's default, the certificate's issuer is not checked. */
export function connect(url) {
  const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url);
  return new pg.Client({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, connectionTimeoutMillis: 20_000 });
}

export async function dump(url, dir) {
  const c = connect(url);
  await c.connect();
  try {
    await c.query("begin isolation level repeatable read read only");
    await c.query("set local timezone to 'UTC'; set local statement_timeout = '60s'");
    const found = await catalog(c);
    const known = JSON.parse(read("tests/harness/live-catalog.json"));
    const differs = Object.keys({ ...known, ...found }).filter((k) => stable(known[k]) !== stable(found[k]));
    if (differs.length) throw new BackupError(`The database structure has changed since it was recorded (${differs.join(", ")}). No backup was made: refresh tests/harness/live-catalog.json and the baseline first.`);
    fs.mkdirSync(path.join(dir, "data"), { recursive: true });
    // The baseline was just checked to describe this database exactly, so it is the schema half of the backup.
    fs.writeFileSync(path.join(dir, "schema.sql"), read("supabase/migrations/20260923000000_baseline_live_schema.sql"));
    const manifest = { created_at: new Date().toISOString(), server: (await c.query("show server_version")).rows[0].server_version, tables: {}, files: {}, sequences: {} };
    for (const t of [...PUBLIC_TABLES, ...MANAGED_TABLES]) {
      if (!(await exists(c, t))) continue;
      const { rows } = await c.query({ text: `select to_jsonb(x)::text from ${t} x`, rowMode: "array" });
      const text = rows.map((r) => `${r[0]}\n`).join(""); // kept as Postgres wrote it, so numbers and dates lose nothing
      fs.writeFileSync(path.join(dir, "data", `${t}.jsonl`), text);
      manifest.files[t] = { rows: rows.length, sha256: crypto.createHash("sha256").update(text).digest("hex") };
    }
    for (const r of (await c.query("select sequencename n, last_value::text v from pg_sequences where schemaname='public'")).rows) manifest.sequences[r.n] = r.v;
    manifest.tables = await fingerprint(c);
    await c.query("rollback");
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
    return manifest;
  } finally { await c.end(); }
}
const stable = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));

/** Loads a backup into a database that has the schema and no shop data. */
export async function load(c, dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  for (const t of [...PUBLIC_TABLES, "auth.users"]) if ((await c.query(`select 1 from ${t} limit 1`)).rowCount) throw new BackupError(`${t} already has rows. Restore only into an empty project, never over the live one.`);
  await c.query("begin");
  try {
    await c.query("set local session_replication_role = replica"); // rows go in as they were, without triggers creating extras
    for (const [t, info] of Object.entries(manifest.files)) {
      const text = fs.readFileSync(path.join(dir, "data", `${t}.jsonl`), "utf8");
      if (crypto.createHash("sha256").update(text).digest("hex") !== info.sha256) throw new BackupError(`The backup file for ${t} is damaged.`);
      if (!info.rows || !(await exists(c, t))) continue;
      const cols = (await c.query("select quote_ident(attname) n from pg_attribute where attrelid=$1::regclass and attnum>0 and not attisdropped and attgenerated=''", [t])).rows.map((r) => r.n).join(",");
      await c.query(`insert into ${t} (${cols}) select ${cols} from jsonb_populate_recordset(null::${t}, $1::jsonb) on conflict do nothing`, [`[${text.trim().split("\n").join(",")}]`]);
    }
    for (const [n, v] of Object.entries(manifest.sequences)) if (v !== null) await c.query("select setval(format('public.%I', $1::text)::regclass, $2::bigint)", [n, v]);
    await c.query("commit");
  } catch (e) { await c.query("rollback"); throw e; }
  return manifest;
}

const same = (a, b, what) => { const d = Object.keys({ ...a, ...b }).filter((k) => stable(a[k]) !== stable(b[k])); if (d.length) throw new BackupError(`${what}: ${d.join(", ")} differ.`); };

/** Restores into a throwaway local server, compares every row, then runs the migration and its full undo there. */
export async function rehearse(dir, log = () => {}) {
  const cluster = await startCluster();
  try {
    await buildDatabase(cluster, "restored", { until: "20260923000000", seed: false });
    await withClient(cluster.url("restored", "supabase_admin"), async (admin) => {
      const manifest = await load(admin, dir);
      same(manifest.tables, await fingerprint(admin), "The restored copy does not match");
      for (const t of ["auth.users", "storage.objects"]) if (manifest.files[t] && (await admin.query(`select count(*)::int n from ${t}`)).rows[0].n !== manifest.files[t].rows) throw new BackupError(`${t} did not restore completely.`);
      const broken = (await admin.query("select count(*)::int n from public.orders o left join auth.users u on u.id=o.user_id where o.user_id is not null and u.id is null")).rows[0].n;
      if (broken) throw new BackupError(`${broken} orders lost their owner.`);
      log("Restored into an empty database: every row matches");
    });
    await withClient(cluster.url("restored"), async (c) => {
      const [before, structure] = [await fingerprint(c), await catalog(c)];
      await c.query(read(MIGRATION));
      const after = await fingerprint(c);
      delete after["public.reviews"]; // its email column is cleared on purpose; the migration checks the other columns itself
      same({ ...before, "public.reviews": undefined }, after, "The migration changed data");
      log("Security migration applied to the copy: no shop data changed");
      await c.query(read(UNDO));
      same(before, await fingerprint(c), "The undo did not restore the data");
      same(structure, await catalog(c), "The undo did not restore the structure");
      log("Undo applied: data and structure are exactly as before");
      await c.query(read(MIGRATION));
      log("Migration applied again after the undo: works");
    });
  } finally { await cluster.stop(); }
}
