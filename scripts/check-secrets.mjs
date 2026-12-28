// Fails when a tracked file holds something shaped like a real secret, or when an env file is tracked.
// Run: node scripts/check-secrets.mjs            (files as they are now)
//      node scripts/check-secrets.mjs --history  (every line ever added, on every branch)
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const RULES = [
  ["Stripe live key", /\b[sr]k_live_[A-Za-z0-9]{16,}/g],
  ["Stripe test key", /\b[sr]k_test_[A-Za-z0-9]{24,}/g],
  ["Stripe webhook secret", /\bwhsec_[A-Za-z0-9]{24,}/g],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}/g],
  ["Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{16,}/g],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}/g],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["Private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g],
  ["Database address with a password", /postgres(?:ql)?:\/\/[^\s:@/"'`$]+:(?!postgres@)[^\s@"'`$]+@(?!127\.0\.0\.1|localhost)/g],
];
const jwt = /\beyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;

/** Names of the kinds of secret found in a text. Never returns the secret itself. */
export function findSecrets(text) {
  const found = RULES.filter(([, re]) => text.match(re)).map(([name]) => name);
  for (const [, payload] of text.matchAll(jwt)) {
    let role;
    try { role = JSON.parse(Buffer.from(payload, "base64url").toString()).role; } catch { continue; }
    if (role !== "anon") found.push(`Signed token (role: ${role ?? "unknown"})`); // the anon key is public by design
  }
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 30 });
  const problems = [];
  for (const f of git("ls-files").split("\n").filter(Boolean)) if (/(^|\/)\.env($|\.)/.test(f) && !f.endsWith(".env.example")) problems.push(`${f}: environment file is tracked`);
  if (process.argv.includes("--history")) {
    let commit = "", file = "";
    for (const line of git("log", "--all", "-p", "--no-color", "--text", "--format=commit %h").split("\n")) {
      if (line.startsWith("commit ")) commit = line.slice(7);
      else if (line.startsWith("+++ ")) file = line.slice(6);
      else if (line.startsWith("+")) for (const s of findSecrets(line)) problems.push(`${commit} ${file}: ${s}`);
    }
  } else {
    let out = "";
    try { out = git("grep", "-nI", "-E", "eyJ|_live_|_test_|whsec_|AIza|sb_secret|gh[pousr]_|AKIA|PRIVATE KEY|postgres"); } catch { /* no matches */ }
    for (const line of out.split("\n")) for (const s of findSecrets(line)) problems.push(`${line.split(":").slice(0, 2).join(":")}: ${s}`);
  }
  if (problems.length) { console.error([...new Set(problems)].join("\n")); process.exit(1); }
  console.log("No secrets found.");
}
