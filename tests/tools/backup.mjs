// npm --prefix tests run backup            copy the hosted database to this computer and prove the copy restores
// npm --prefix tests run backup:check -- <folder>    repeat the proof on an existing backup
// npm --prefix tests run backup:restore -- <folder>  load a backup into a NEW, empty Supabase project
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { BackupError, connect, dump, load, rehearse } from "../harness/backup.mjs";

const [mode = "backup", folder] = process.argv.slice(2);
const log = (s) => console.log(`  ${s}`);
/** Asks for the address and password without showing them, so they stay off the screen and out of the command history. */
async function askUrl(which) {
  if (process.env.ROVADO_DB_URL) return process.env.ROVADO_DB_URL;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const write = rl._writeToOutput.bind(rl);
  const ask = (text) => new Promise((resolve) => { console.log(text); rl._writeToOutput = () => {}; rl.question("", (v) => { rl._writeToOutput = write; resolve(v.trim()); }); });
  try {
    let url = await ask(`\n1. In the Supabase dashboard open Connect, choose Session pooler and copy the connection string of the ${which}.\n   Leave [YOUR-PASSWORD] in it. Paste it here and press Enter (nothing will appear).`);
    if (!/^postgres(ql)?:\/\/[^:]+:.+@.+/.test(url)) throw new BackupError("That is not a connection string. It should start with postgresql://");
    if (url.includes("[YOUR-PASSWORD]")) {
      const password = await ask("2. Type the database password and press Enter (nothing will appear).");
      if (!password) throw new BackupError("No password was entered.");
      url = url.replace("[YOUR-PASSWORD]", () => encodeURIComponent(password));
    }
    return url;
  } finally { rl.close(); }
}
/** Database backups never include stored files, so the public profile pictures are fetched as well. */
async function savePictures(url, dir) {
  const ref = /postgres\.([a-z]{20})[:@]/.exec(url)?.[1] ?? /@db\.([a-z]{20})\./.exec(url)?.[1];
  const names = fs.readFileSync(path.join(dir, "data", "storage.objects.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((o) => o.bucket_id === "avatars").map((o) => o.name);
  let saved = 0;
  for (const name of ref ? names : []) {
    const target = path.resolve(dir, "files", name);
    if (!target.startsWith(path.resolve(dir, "files") + path.sep)) continue;
    const res = await fetch(`https://${ref}.supabase.co/storage/v1/object/public/avatars/${name.split("/").map(encodeURIComponent).join("/")}`).catch(() => null);
    if (res?.ok) { fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, Buffer.from(await res.arrayBuffer())); saved++; }
  }
  log(`Profile pictures saved: ${saved} of ${names.length}`);
}
try {
  if (mode === "backup") {
    const url = await askUrl("database to back up");
    const dir = path.resolve(folder ?? path.join(os.homedir(), "rovado-backups", new Date().toISOString().replace(/[:.]/g, "-")));
    fs.mkdirSync(dir, { recursive: true });
    console.log("Reading (nothing is written to that database)...");
    const m = await dump(url, dir);
    log(Object.entries(m.files).map(([t, f]) => `${t.replace("public.", "")} ${f.rows}`).join(", "));
    await savePictures(url, dir);
    await rehearse(dir, log);
    fs.writeFileSync(path.join(dir, "VERIFIED.txt"), `Restored and compared on ${new Date().toISOString()}\n`);
    console.log(`\nBACKUP VERIFIED\n${dir}\nIt holds customer details and password hashes. Keep it private and never commit it.`);
  } else if (mode === "check") { await rehearse(path.resolve(folder), log); console.log("\nBACKUP VERIFIED"); }
  else if (mode === "restore") {
    const c = connect(await askUrl("NEW, EMPTY project"));
    await c.connect();
    try { const m = await load(c, path.resolve(folder)); log(`Loaded ${Object.values(m.files).reduce((n, f) => n + f.rows, 0)} rows`); } finally { await c.end(); }
  } else throw new BackupError(`Unknown command ${mode}`);
} catch (e) {
  console.error(`\nSTOPPED: ${e.message}`);
  process.exitCode = 1;
}
