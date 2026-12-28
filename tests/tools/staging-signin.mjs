// npm --prefix tests run staging:signin
// Signs in to the STAGING project as a test customer and tries what a real customer does: profile, order, pictures.
// It covers the two things a database-only test cannot: Supabase's own sign-in service and its file storage.
// Address and public key come from tests/.env.staging (not in git). It refuses to run against the live project.
import fs from "node:fs";
import readline from "node:readline";

const LIVE = "mubgaawxyyeeksznyztp", SOMEONE_ELSE = "00000000-0000-4000-8000-000000000002";
const file = new URL("../.env.staging", import.meta.url);
if (!process.env.STAGING_URL && fs.existsSync(file)) process.loadEnvFile(file);
const { STAGING_URL: base, STAGING_KEY: key } = process.env;
const stop = (m) => { console.error(`STOPPED: ${m}`); process.exit(1); };
if (!base || !key) stop("tests/.env.staging needs STAGING_URL and STAGING_KEY.");
if (base.includes(LIVE)) stop("That is the live shop. This check places an order, so it only runs on staging.");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const write = rl._writeToOutput.bind(rl);
const ask = (label, hidden) => new Promise((done) => { console.log(label); rl._writeToOutput = hidden ? () => {} : write; rl.question("", (v) => { rl._writeToOutput = write; done(v.trim()); }); });
const email = await ask("Email of the test customer you created on staging:");
const password = await ask("Its password (nothing will appear):", true);
rl.close();

let token = key;
async function call(method, path, body, headers = {}) {
  const raw = body instanceof Uint8Array;
  const r = await fetch(base + path, { method, signal: AbortSignal.timeout(20_000), body: raw ? body : body && JSON.stringify(body), headers: { apikey: key, ...(token !== key || !key.startsWith("sb_") ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json", ...headers } });
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { ok: r.ok, status: r.status, data };
}
let failed = 0;
const check = (name, pass, r) => { console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass ? "" : `  (${r?.status} ${JSON.stringify(r?.data)?.slice(0, 160)})`}`); if (!pass) failed++; };

let r = await call("POST", "/auth/v1/token?grant_type=password", { email, password });
if (!r.ok) stop(`sign-in failed: ${r.data?.msg ?? r.data?.error_description ?? r.status}`);
token = r.data.access_token; const me = r.data.user.id;
check("Signs in", Boolean(token), r);
r = await call("GET", `/rest/v1/profiles?select=id,role`); check("Profile was created at sign-up, as a customer, and no one else's is visible", r.data?.length === 1 && r.data[0].id === me && r.data[0].role === "customer", r);
r = await call("PATCH", `/rest/v1/profiles?id=eq.${me}`, { full_name: "Staging Check" }); check("Can change their own name", r.ok, r);
r = await call("PATCH", `/rest/v1/profiles?id=eq.${me}`, { role: "admin" }); check("Cannot make themselves administrator", r.status === 403, r);

r = await call("POST", "/rest/v1/rpc/create_order_secure", { p_user_id: null, p_items: [{ id: 2, qty: 1 }], p_billing: { email: "check@example.com" }, p_payment_method: "cod" });
const order = r.data?.order_id; check("Can place a cash order, recorded as not yet paid", r.ok && r.data.order?.payment_status === "pending", r);
r = await call("POST", "/rest/v1/rpc/get_order_details", { p_order_id: order }); check("Can open that order", r.data?.id === order, r);
r = await call("POST", "/rest/v1/rpc/get_order_details", { p_order_id: 1 }); check("Cannot open someone else's order", r.ok && !r.data, r);
r = await call("GET", "/rest/v1/orders?select=user_id"); check("Order list holds only their own orders", r.data?.length > 0 && r.data.every((o) => o.user_id === me), r);

const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
const pic = `${me}/check-${Date.now()}.png`, image = { "Content-Type": "image/png" };
r = await call("POST", `/storage/v1/object/avatars/${pic}`, png, image); check("Can upload their own picture", r.ok, r);
r = await call("GET", `/storage/v1/object/public/avatars/${pic}`); check("The picture is shown on the site", r.ok, r);
r = await call("POST", `/storage/v1/object/avatars/${SOMEONE_ELSE}/check.png`, png, image); check("Cannot upload into someone else's folder", !r.ok, r);
r = await call("POST", `/storage/v1/object/avatars/${me}/check.html`, new TextEncoder().encode("<p>x</p>"), { "Content-Type": "text/html" }); check("Cannot upload something that is not a picture", !r.ok, r);
r = await call("DELETE", "/storage/v1/object/avatars", { prefixes: [`${SOMEONE_ELSE}/avatar-1.jpg`] }); check("Cannot delete someone else's picture", !r.ok || r.data?.length === 0, r);
r = await call("DELETE", "/storage/v1/object/avatars", { prefixes: [pic] }); check("Can delete their own picture", r.ok && r.data?.length === 1, r);

console.log(failed ? `\n${failed} CHECK(S) FAILED` : `\nSIGN-IN AND STORAGE VERIFIED on ${new URL(base).hostname}`);
process.exitCode = failed ? 1 : 0;
