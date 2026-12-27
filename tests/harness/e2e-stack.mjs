// Started by Playwright: builds the shop once, then serves it twice, in demonstration mode (4173) and live mode (4174).
import { spawn } from "node:child_process";
import path from "node:path";
import { startCluster } from "./db.mjs";
import { ANON_KEY, startStack } from "./stack.mjs";
import { startStatic } from "./static-server.mjs";

const frontend = path.resolve(import.meta.dirname, "../../frontend");
const cluster = await startCluster();
const [demo, live] = await Promise.all([
  startStack(cluster, { name: "e2e_demo", siteUrl: "http://127.0.0.1:4173" }), startStack(cluster, { name: "e2e_live", siteUrl: "http://127.0.0.1:4174", live: true }),
]);
if (!process.env.SKIP_BUILD) {
  const env = { ...process.env, VITE_SUPABASE_URL: "/_db", VITE_API_URL: "/_api", VITE_SUPABASE_ANON_KEY: ANON_KEY, VITE_SITE_URL: "http://127.0.0.1:4173", PRERENDER_SUPABASE_URL: demo.api.url };
  // Asynchronous on purpose: the build reads the catalogue from the API running in this process.
  const code = await new Promise((r) => spawn("npm run build", { cwd: frontend, env, stdio: "inherit", shell: true }).on("exit", r));
  if (code !== 0) { await cluster.stop(); process.exit(1); }
}
const serve = (stack, port) => startStatic({ dist: path.join(frontend, "dist"), config: path.join(frontend, "vercel.json"), port, proxies: { "/_db": stack.api.url, "/_api": stack.serverUrl } });
await Promise.all([serve(demo, 4173), serve(live, 4174)]);
console.log("Ready: http://127.0.0.1:4173 (demonstration) and http://127.0.0.1:4174 (live mode, stand-in for Stripe)");
const stop = async () => { await cluster.stop(); process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);
