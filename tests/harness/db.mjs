// Runs a real, disposable Postgres 17 on this machine and applies the project's
// migrations to it. Nothing here can reach the hosted Supabase project.
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, "../../supabase/migrations");
const read = (p) => fs.readFileSync(p, "utf8");
export const migrationFiles = () => fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer().once("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });

/** A stack that was killed leaves its temporary database behind. Only folders whose server is gone are removed. */
function removeStale() {
  for (const d of fs.readdirSync(os.tmpdir()).filter((n) => /^rovado-pg-\w{6}$/.test(n))) {
    const full = path.join(os.tmpdir(), d); const pidFile = path.join(full, "postmaster.pid");
    try {
      if (Date.now() - fs.statSync(full).mtimeMs < 60_000) continue; // may be starting right now
      if (fs.existsSync(pidFile)) { try { process.kill(Number(read(pidFile).split("\n")[0]), 0); continue; } catch (e) { if (e.code === "EPERM") continue; } }
      fs.rmSync(full, { recursive: true, force: true });
    } catch { /* in use: leave it */ }
  }
}

/** `restoreFrom` starts from a copy of another cluster's files, the way a physical backup is restored. */
export async function startCluster({ port, dir, restoreFrom } = {}) {
  removeStale();
  port ??= await freePort();
  dir ??= fs.mkdtempSync(path.join(os.tmpdir(), "rovado-pg-"));
  const server = new EmbeddedPostgres({
    databaseDir: dir, user: "supabase_admin", password: "postgres", port, persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C", "--no-sync"],
    postgresFlags: ["-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off", "-c", "max_connections=120"],
    onLog: () => {}, onError: () => {},
  });
  if (restoreFrom) fs.cpSync(restoreFrom, dir, { recursive: true });
  else await server.initialise();
  await server.start();
  const url = (db, role = "postgres") => `postgres://${role}:postgres@127.0.0.1:${port}/${db}`;
  // As on the hosted project, `postgres` runs the migrations and is not a superuser.
  if (!restoreFrom) await withClient(url("postgres", "supabase_admin"), (c) => c.query(`
    create role anon nologin noinherit; create role authenticated nologin noinherit;
    create role service_role nologin noinherit bypassrls; create role supabase_auth_admin nologin noinherit; create role supabase_storage_admin nologin noinherit;
    create role postgres login password 'postgres' createdb createrole bypassrls;
    grant anon, authenticated, service_role, supabase_auth_admin, supabase_storage_admin to postgres;`));
  const stop = async ({ keepFiles = false } = {}) => {
    await server.stop();
    if (keepFiles) return;
    // Windows releases file handles slightly after the process exits.
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  };
  return { port, dir, url, stop };
}

export async function withClient(url, fn) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

/** Builds a database from the shim plus migrations up to and including `until`. */
export async function buildDatabase(cluster, name, { until, seed = true } = {}) {
  await withClient(cluster.url("postgres"), (c) => c.query(`create database "${name}"`));
  await withClient(cluster.url(name, "supabase_admin"), (c) => c.query(read(path.join(here, "supabase-shim.sql"))));
  await withClient(cluster.url(name), async (c) => {
    for (const [i, file] of migrationFiles().entries()) {
      try { await c.query(read(path.join(migrationsDir, file))); } catch (e) {
        throw new Error(`${file}: ${e.message} (position ${e.position ?? "?"}) ${e.where ?? ""}`);
      }
      if (i === 0) await withClient(cluster.url(name, "supabase_admin"), (a) => a.query("create event trigger ensure_rls on ddl_command_end execute function public.rls_auto_enable()"));
      if (i === 0 && seed) await c.query(read(path.join(here, "legacy-seed.sql")));
      if (until && file.startsWith(until)) break;
    }
  });
}

/** Runs `fn` as an API caller: same role switch and JWT claims PostgREST applies. */
export async function as(pool, claims, fn) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('request.jwt.claims', $1, true), set_config('request.headers', $2, true)", [
      JSON.stringify(claims), JSON.stringify({ "x-forwarded-for": claims.ip ?? "203.0.113.10" }),
    ]);
    await c.query(`set local role ${claims.role}`);
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}

export const nowSec = () => Math.floor(Date.now() / 1000);
export const anon = (ip) => ({ role: "anon", ip });
export const user = (id, extra = {}) => ({ role: "authenticated", sub: id, aal: "aal1", amr: [{ method: "password", timestamp: nowSec() }], ...extra });
export const service = () => ({ role: "service_role" });

/** Calls a function the way PostgREST does, with named arguments. */
export async function rpc(c, fn, args = {}) {
  const keys = Object.keys(args);
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
  const vals = keys.map((k) => (args[k] !== null && typeof args[k] === "object" && !Array.isArray(args[k]) ? JSON.stringify(args[k]) : k === "p_items" ? JSON.stringify(args[k]) : args[k]));
  return (await c.query(sql, vals)).rows[0].r;
}
