// What the owner needs to know before the security migration touches real customers: nothing is lost, a problem
// cancels all of it, it can be undone completely, and a backup really restores.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { catalog, dump, fingerprint, load, rehearse } from "../harness/backup.mjs";
import { withClient } from "../harness/db.mjs";
import { CASEY, freshDb } from "../harness/fixture.mjs";
const read = (f) => fs.readFileSync(new URL(`../../supabase/${f}`, import.meta.url), "utf8");
const migration = read("migrations/20261228000100_security_lockdown.sql");
const undo = read("rollback/emergency/20261228000100_restore_original.sql");
const live = JSON.parse(fs.readFileSync(new URL("../harness/live-catalog.json", import.meta.url), "utf8"));
const state = (db) => withClient(db.url, async (c) => ({ data: await fingerprint(c), structure: await catalog(c) }));

describe("the security migration", () => {
  it("changes no shop data, and moves reviewers' emails out of public view without losing them", async () => {
    const db = await freshDb("tpl_before", { max: 2 });
    const before = await state(db); await db.q(migration); const after = await state(db);
    for (const t of Object.keys(before.data).filter((x) => x !== "public.reviews")) expect(after.data[t], t).toEqual(before.data[t]);
    const [r] = await db.q("select r.user_email, k.user_email kept from public.reviews r join private.review_emails k on k.review_id=r.id");
    expect(r).toEqual({ user_email: null, kept: "casey@rovado.test" });
    await db.close();
  });
  it("cancels itself completely if any data would be lost", async () => {
    const db = await freshDb("tpl_before", { max: 2 });
    const before = await state(db);
    for (const damage of ["delete from public.order_items where id=1;", "update public.products set price=1 where id=1;", "delete from public.wishlist; insert into public.contacts (first_name,last_name,email,message) values ('a','b','c','d');", "delete from private.review_emails;", "update private.review_emails set user_email='wrong';"]) {
      await expect(db.q(migration.replace("-- Proof that nothing was lost.", `${damage}\n--`)), damage).rejects.toThrow(/data changed|not kept/);
      expect(await state(db)).toEqual(before);
    }
    await db.close();
  });
  it("keeps an address that differs from the account's, letter for letter, and gives it back", async () => {
    const db = await freshDb("tpl_before", { max: 2 });
    await db.q("update public.reviews set user_email=' Someone-Else@rovado.test'");
    await db.q("insert into public.reviews (product_id,user_id,user_name,rating,comment) values (3,$1,'Casey',4,'No address on this one')", [CASEY]);
    const before = await state(db);
    await db.q(migration);
    expect(await db.q("select user_email from public.reviews where user_email is not null")).toEqual([]);
    await db.q(undo);
    expect(await state(db)).toEqual(before);
    await db.close();
  });
  it("gives up quickly instead of holding up a busy shop", async () => {
    const db = await freshDb("tpl_before", { max: 3 });
    const busy = await db.pool.connect();
    await busy.query("begin"); await busy.query("update public.orders set notes='being saved' where id=1");
    const started = Date.now();
    await expect(db.q(migration)).rejects.toMatchObject({ code: "55P03" });
    expect(Date.now() - started).toBeLessThan(8000);
    await busy.query("commit"); busy.release();
    await db.q(migration);
    await db.close();
  });
  it("can be undone to exactly what is live today, keeping new orders, and applied again", async () => {
    const db = await freshDb("tpl_before", { max: 2 });
    const before = await state(db);
    await db.q(migration); const applied = await state(db);
    await db.q(undo);
    expect(await state(db)).toEqual(before);
    expect(before.structure).toEqual(live);
    await db.q(migration);
    expect(await state(db)).toEqual(applied);
    await db.q("insert into public.orders (user_id,total) values ($1,5)", [CASEY]);
    await db.q(undo);
    expect((await db.q("select 1 from public.orders where total=5")).length).toBe(1);
    await db.close();
  });
  it("will not run the full undo once later migrations are installed", async () => {
    const db = await freshDb("tpl_after", { max: 1 });
    await expect(db.q(undo)).rejects.toThrow(/Later migrations/);
    await db.close();
  });
});

describe("the backup", () => {
  it("restores every row, survives the rehearsal, and never writes to the source", async () => {
    const db = await freshDb("tpl_before", { max: 2 });
    await db.q("update public.products set price=1234.50, description=E'Line one\\nLine \"two\" \\\\ é 你好' where id=1");
    await db.q("update public.orders set created_at='2026-01-02 03:04:05.678901+05', billing='{\"big\": 12345678901234567890.10}' where id=1");
    const before = await state(db);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rovado-backup-test-"));
    try {
      const m = await dump(db.url, dir);
      expect(m.files["auth.users"].rows).toBe(3);
      const steps = []; await rehearse(dir, (s) => steps.push(s));
      expect(steps).toHaveLength(4);
      expect(await state(db)).toEqual(before);
      await withClient(db.url, (c) => expect(load(c, dir)).rejects.toThrow(/already has rows/));
      fs.appendFileSync(path.join(dir, "data", "public.orders.jsonl"), "{}\n");
      await expect(rehearse(dir)).rejects.toThrow(/damaged/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); await db.close(); }
  }, 60_000);
  it("refuses a database whose structure is not the one on record", async () => {
    const db = await freshDb("tpl_before", { max: 2 });
    await db.q("create policy extra on public.contacts for select using (true)");
    await expect(dump(db.url, path.join(os.tmpdir(), "rovado-never-written"))).rejects.toThrow(/structure has changed.*policies/);
    await db.close();
  });
});
