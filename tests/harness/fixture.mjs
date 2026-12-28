import pg from "pg";
import { inject } from "vitest";
import { withClient } from "./db.mjs";
export const ADMIN = "00000000-0000-4000-8000-0000000000a1";
export const CASEY = "00000000-0000-4000-8000-0000000000c1";
export const ROBIN = "00000000-0000-4000-8000-0000000000c2";
let n = 0;
/** A private database cloned from a template, plus a pool of real connections. */
export async function freshDb(template = "tpl_after", { max = 20 } = {}) {
  const base = `postgres://postgres:postgres@127.0.0.1:${inject("pgPort")}`;
  const name = `t_${process.pid}_${Date.now().toString(36)}_${n++}`;
  for (let attempt = 0; ; attempt++) {
    try { await withClient(`${base}/postgres`, (c) => c.query(`create database "${name}" template "${template}"`)); break; }
    catch (e) { if (attempt > 40) throw e; await new Promise((r) => setTimeout(r, 100)); } // template briefly in use by another clone
  }
  const pool = new pg.Pool({ connectionString: `${base}/${name}`, max });
  pool.on("error", () => {});
  return { pool, url: `${base}/${name}`, q: async (s, v) => (await pool.query(s, v)).rows, close: () => pool.end() };
}
