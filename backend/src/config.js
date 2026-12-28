import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const PLACEHOLDER = /mock|0{8}|your[-_]|xxx|change[-_]?me/i;

export function loadConfig(env) {
  if (!env) {
    dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env") });
    env = process.env;
  }
  const secret = (name) => (env[name] && !PLACEHOLDER.test(env[name]) ? env[name].trim() : null);
  const serviceKey = secret("SUPABASE_SERVICE_ROLE_KEY");
  const config = {
    port: Number(env.PORT) || 4000,
    appEnv: env.APP_ENV || "development", // development | staging | production
    siteUrl: (env.SITE_URL || "http://localhost:5173").replace(/\/$/, ""),
    allowedOrigins: (env.ALLOWED_ORIGINS || env.SITE_URL || "http://localhost:5173").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean),
    trustProxy: Number(env.TRUST_PROXY_HOPS) || 0,
    supabaseUrl: env.SUPABASE_URL || null,
    supabaseAnonKey: secret("SUPABASE_ANON_KEY"),
    supabaseServiceKey: keyRole(serviceKey) === "anon" ? null : serviceKey,
    stripeSecretKey: secret("STRIPE_SECRET_KEY"),
    stripeWebhookSecret: secret("STRIPE_WEBHOOK_SECRET"),
    emailApiKey: secret("EMAIL_API_KEY"),
    emailApiUrl: (env.EMAIL_API_URL || "https://api.resend.com").replace(/\/$/, ""),
    emailFrom: env.EMAIL_FROM || null,
    emailReplyTo: env.EMAIL_REPLY_TO || null,
    emailTestRecipient: env.EMAIL_TEST_RECIPIENT || null,
    geminiApiKey: secret("GEMINI_API_KEY"),
    geminiModel: env.GEMINI_MODEL || "gemini-3.8-flash",
  };
  config.problems = [];
  if (serviceKey && !config.supabaseServiceKey) config.problems.push("SUPABASE_SERVICE_ROLE_KEY holds the public anon key. Payments stay disabled until the real service key is set.");
  const live = /^(sk|rk)_live_/.test(config.stripeSecretKey || "");
  if (live && config.appEnv !== "production") {
    config.problems.push("A live Stripe key was supplied outside production and has been ignored.");
    config.stripeSecretKey = null;
  }
  if (config.stripeSecretKey && !live && config.appEnv === "production") {
    config.problems.push("A Stripe test key was supplied in production and has been ignored.");
    config.stripeSecretKey = null;
  }
  config.paymentsReady = Boolean(config.stripeSecretKey && config.stripeWebhookSecret && config.supabaseUrl && config.supabaseServiceKey);
  config.emailsReady = Boolean(config.emailApiKey && config.emailFrom && config.supabaseUrl && config.supabaseServiceKey);
  if (config.emailsReady && config.appEnv !== "production" && !config.emailTestRecipient) {
    config.problems.push("Order emails are off: outside production they need EMAIL_TEST_RECIPIENT, so a test can never write to a customer.");
    config.emailsReady = false;
  }
  config.assistantReady = Boolean(config.geminiApiKey && config.supabaseUrl && config.supabaseAnonKey);
  return config;
}

/** Reads the role out of a legacy JWT-style key; new-style keys are not JWTs. */
function keyRole(key) {
  if (key?.startsWith("sb_publishable_")) return "anon";
  try { return JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role; } catch { return null; }
}
