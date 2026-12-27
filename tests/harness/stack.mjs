// The whole shop on this machine: Postgres with the real migrations, the database API stand-in, the real payment
// server and a stand-in for Stripe. Nothing here can reach the hosted project or a payment provider.
import fs from "node:fs";
import { createApp } from "../../backend/src/app.js";
import { loadConfig } from "../../backend/src/config.js";
import { ANON_KEY, SERVICE_KEY, startApi } from "./api.mjs";
import { buildDatabase, withClient } from "./db.mjs";
import { startFakeStripe } from "./fake-stripe.mjs";

export { ANON_KEY };
export async function startStack(cluster, { name, siteUrl, live = false, autoConfirm = true, ports = {} }) {
  await buildDatabase(cluster, name);
  await withClient(cluster.url(name), async (c) => {
    await c.query(fs.readFileSync(new URL("./demo-seed.sql", import.meta.url), "utf8"));
    if (live) await c.query("update public.store_settings set payment_mode='live', card_enabled=true, return_window_days=30; update public.shipping_methods set is_verified=true");
  });
  const api = await startApi({ dbUrl: cluster.url(name), autoConfirm, port: ports.api });
  const secret = "whsec_local_only"; const hook = { url: "" };
  const stripe = await startFakeStripe({ get webhookUrl() { return hook.url; }, secret, port: ports.stripe });
  const config = loadConfig({ SUPABASE_URL: api.url, SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, SITE_URL: siteUrl, ALLOWED_ORIGINS: siteUrl, ...(live && { STRIPE_SECRET_KEY: "sk_test_local", STRIPE_WEBHOOK_SECRET: secret }) });
  const { app } = createApp(config, { stripeOptions: stripe.options });
  const server = await new Promise((r) => { const s = app.listen(ports.server ?? 0, "127.0.0.1", () => r(s)); });
  const serverUrl = `http://127.0.0.1:${server.address().port}`;
  hook.url = `${serverUrl}/api/payments/webhook`;
  return { api, stripe, serverUrl, dbUrl: cluster.url(name), stop: async () => { server.closeAllConnections(); server.close(); await stripe.stop(); await api.stop(); } };
}
