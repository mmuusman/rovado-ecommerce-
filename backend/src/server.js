import { createApp } from "./app.js";
import { geminiGenerator } from "./assistant.js";
import { loadConfig } from "./config.js";
import { createMailer } from "./emails.js";
import { logError } from "./http.js";

const config = loadConfig();
for (const p of config.problems) console.warn(`[config] ${p}`);
const { app, serviceDb } = createApp(config, { generate: config.assistantReady ? await geminiGenerator(config) : undefined });

const server = app.listen(config.port, () => console.log(`ROVADO API on port ${config.port} (payments ${config.paymentsReady ? "on" : "off"}, emails ${config.emailsReady ? "on" : "off"}, assistant ${config.assistantReady ? "on" : "off"})`));

// Returns stock held by abandoned payments. Safe to run on several instances at once.
const sweep = config.paymentsReady ? setInterval(() => serviceDb.rpc("release_expired_reservations").catch((e) => logError("reservations", e)), 60_000) : null;

// Sends order emails. Several instances can do this at once: the database hands each message to only one.
const deliver = config.emailsReady ? createMailer({ config, db: serviceDb }) : null;
const mail = deliver ? setInterval(() => deliver().catch((e) => logError("emails", e)), 15_000) : null;

for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { clearInterval(sweep); clearInterval(mail); server.close(() => process.exit(0)); });
