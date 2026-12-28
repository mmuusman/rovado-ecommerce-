// `npm run dev` from the repository root: starts everything locally and opens the shop with live reload.
import { spawn } from "node:child_process";
import path from "node:path";
import { startCluster } from "./db.mjs";
import { ANON_KEY, startStack } from "./stack.mjs";

const live = process.argv.includes("--live");
const siteUrl = "http://localhost:5173";
const cluster = await startCluster();
const stack = await startStack(cluster, { name: "dev", siteUrl, live });
const frontend = path.resolve(import.meta.dirname, "../../frontend");
const vite = spawn(process.execPath, [path.join(frontend, "node_modules/vite/bin/vite.js"), "--port", "5173", "--strictPort"], { cwd: frontend, stdio: "inherit", env: { ...process.env, VITE_SUPABASE_URL: stack.api.url, VITE_SUPABASE_ANON_KEY: ANON_KEY, VITE_API_URL: stack.serverUrl, VITE_SITE_URL: siteUrl } });
console.log(`\nLocal shop (${live ? "live mode with a stand-in for Stripe" : "demonstration mode"}): ${siteUrl}\nTest accounts are listed in tests/harness/legacy-seed.sql. Press Ctrl+C to stop.\n`);
let stopping = false;
const stop = async () => { if (stopping) return; stopping = true; vite.kill(); await stack.stop().catch(() => {}); await cluster.stop(); process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop); vite.on("exit", stop);
