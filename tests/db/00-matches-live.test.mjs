// The tests are only worth something if the local database is the one the shop really runs on.
import fs from "node:fs";
import { expect, it } from "vitest";
import { freshDb } from "../harness/fixture.mjs";
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");

it("starts from the same tables, functions, policies and permissions as the hosted database", async () => {
  const db = await freshDb("tpl_before", { max: 1 });
  const [{ catalog }] = await db.q(read("../harness/catalog.sql"));
  await db.close();
  expect(catalog).toEqual(JSON.parse(read("../harness/live-catalog.json")));
});
it("has no function the hosted API would refuse to run", async () => {
  // The hosted API loads the safeupdate extension, which rejects UPDATE and DELETE without WHERE.
  const db = await freshDb("tpl_after", { max: 1 });
  const fns = await db.q("select p.oid::regprocedure::text f, p.prosrc s from pg_proc p where pronamespace in (select oid from pg_namespace where nspname in ('public','private'))");
  await db.close();
  expect(fns.length).toBeGreaterThan(40);
  const bad = fns.flatMap(({ f, s }) => [...s.replace(/--.*$/gm, "").matchAll(/\b(update\s+[\w.]+(?:\s+(?:as\s+)?(?!set\b)\w+)?\s+set\b[^;]*|delete\s+from\b[^;]*)/gi)].filter((m) => !/\bwhere\b/i.test(m[1])).map((m) => `${f}: ${m[1].slice(0, 80)}`));
  expect(bad).toEqual([]);
});
