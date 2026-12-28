// Fails the build when a shopper would have to download more than agreed.
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const KB = 1024;
const BUDGETS = {
  "First-visit JavaScript": 110 * KB,
  "First-visit CSS": 12 * KB,
  "Largest later chunk": 65 * KB,
  Fonts: 32 * KB,
};
const manifest = JSON.parse(fs.readFileSync("dist/.vite/manifest.json", "utf8"));
const size = (f) => gzipSync(fs.readFileSync(path.join("dist", f))).length;
const entry = Object.values(manifest).find((c) => c.isEntry);
const first = new Set();
const walk = (c) => {
  if (first.has(c.file)) return;
  first.add(c.file);
  c.imports?.forEach((i) => walk(manifest[i]));
};
walk(entry);
const later = Object.values(manifest)
  .filter((c) => c.file.endsWith(".js") && !first.has(c.file))
  .map((c) => [c.file, size(c.file)])
  .sort((a, b) => b[1] - a[1]);
const actual = {
  "First-visit JavaScript": [...first].reduce((n, f) => n + size(f), 0),
  "First-visit CSS": (entry.css ?? []).reduce((n, f) => n + size(f), 0),
  "Largest later chunk": later[0]?.[1] ?? 0,
  Fonts: fs.statSync("dist/fonts/red-hat-display.woff2").size,
};
let failed = false;
for (const [name, limit] of Object.entries(BUDGETS)) {
  const over = actual[name] > limit;
  failed ||= over;
  console.log(`${over ? "OVER" : "ok  "}  ${name}: ${(actual[name] / KB).toFixed(1)} KB of ${limit / KB} KB`);
}
console.log(`      Largest later chunk is ${later[0]?.[0]}`);
const leaks = fs
  .readdirSync("dist/assets")
  .filter((f) => f.endsWith(".js"))
  .filter((f) =>
    /service_role|sk_(live|test)_|whsec_|STRIPE_SECRET|localhost:4000/.test(
      fs.readFileSync(path.join("dist/assets", f), "utf8"),
    ),
  );
if (leaks.length) {
  failed = true;
  console.log(`OVER  Server-only values found in: ${leaks.join(", ")}`);
}
process.exit(failed ? 1 : 0);
