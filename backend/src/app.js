import cors from "cors";
import express from "express";
import { assistantRoutes } from "./assistant.js";
import { createDatabase } from "./database.js";
import { HttpError, logError, route } from "./http.js";
import { paymentRoutes } from "./payments.js";

/** Builds the app without listening, so tests and serverless hosts can use it directly. */
export function createApp(config, { stripeOptions, generate } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);
  const serviceDb = config.supabaseServiceKey ? createDatabase({ supabaseUrl: config.supabaseUrl, key: config.supabaseServiceKey }) : null;
  const publicDb = config.supabaseAnonKey ? createDatabase({ supabaseUrl: config.supabaseUrl, key: config.supabaseAnonKey }) : null;

  app.use((_req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", "Cache-Control": "no-store" });
    if (config.appEnv !== "development") res.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
    next();
  });
  app.use(cors({ origin: config.allowedOrigins, methods: ["GET", "POST"], allowedHeaders: ["Content-Type", "Authorization"], maxAge: 600 }));

  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/ready", route(async (_req, res) => {
    const db = publicDb ?? serviceDb;
    const database = db ? await db.rpc("get_storefront").then(() => true, () => false) : false;
    res.status(database ? 200 : 503).json({ database, payments: config.paymentsReady, emails: config.emailsReady, assistant: config.assistantReady });
  }));
  app.use("/api/payments", paymentRoutes({ config, db: serviceDb, stripeOptions }));
  app.use("/api/assistant", assistantRoutes({ config, db: publicDb, generate }));

  app.use((_req, _res, next) => next(new HttpError(404, "NOT_FOUND", "Not found.")));
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    if (err.type === "entity.parse.failed" || err.type === "entity.too.large") return res.status(err.status).json({ error: { code: "INVALID_REQUEST", message: "The request could not be read." } });
    logError("request", err);
    res.status(500).json({ error: { code: "SERVER_ERROR", message: "Something went wrong on our side. Please try again." } });
  });
  return { app, serviceDb };
}
