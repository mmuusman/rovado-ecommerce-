// A small local stand-in for Supabase's HTTP API, backed by real Postgres.
// Permissions are enforced by the database itself (role switch + JWT claims),
// exactly as in production; only the HTTP layer is simplified. Test use only.
import crypto from "node:crypto";
import http from "node:http";
import pg from "pg";

const SECRET = "local-test-secret";
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
export const sign = (claims) => { const h = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}`; return `${h}.${crypto.createHmac("sha256", SECRET).update(h).digest("base64url")}`; };
/** The code an authenticator app shows for this key (RFC 6238). */
export const totp = (secret, at = Date.now()) => {
  const bits = [...secret].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const time = Buffer.alloc(8); time.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = crypto.createHmac("sha1", Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(time).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, "0");
};
const verify = (t) => {
  const [h, p, s] = (t ?? "").split(".");
  if (!s || crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url") !== s) return null;
  const c = JSON.parse(Buffer.from(p, "base64url"));
  return c.exp && c.exp < Date.now() / 1000 ? null : c;
};
export const ANON_KEY = sign({ role: "anon", iss: "local" });
export const SERVICE_KEY = sign({ role: "service_role", iss: "local" });
const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw Object.assign(new Error(`Bad identifier ${s}`), { status: 400 }); return `"${s}"`; };
const reserved = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

function where(params, vals) {
  const one = (col, expr) => {
    const m = /^(not\.)?(eq|neq|gt|gte|lt|lte|is|in|ilike)\.(.*)$/s.exec(expr); if (!m) throw Object.assign(new Error(`Unsupported filter ${expr}`), { status: 400 });
    const [, not, op, raw] = m; let sql;
    if (op === "is") sql = `${ident(col)} is ${raw === "null" ? "null" : raw === "true"}`;
    else if (op === "in") { vals.push(raw.slice(1, -1).split(",").map((v) => v.replace(/^"|"$/g, ""))); sql = `${ident(col)}::text = any ($${vals.length}::text[])`; }
    else if (op === "ilike") { vals.push(raw.replaceAll("*", "%")); sql = `${ident(col)}::text ilike $${vals.length}`; }
    else { vals.push(raw); sql = `${ident(col)} ${{ eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" }[op]} $${vals.length}`; }
    return not ? `not (${sql})` : sql;
  };
  const parts = [];
  for (const [k, v] of params) {
    if (reserved.has(k)) continue;
    if (k === "or") parts.push(`(${v.slice(1, -1).split(",").map((c) => { const i = c.indexOf("."); return one(c.slice(0, i), c.slice(i + 1)); }).join(" or ")})`);
    else parts.push(one(k, v));
  }
  return parts.length ? ` where ${parts.join(" and ")}` : "";
}

/** The file inside a browser's upload, which arrives as a form with several parts. */
function uploaded(raw, header) {
  const edge = /multipart\/form-data;.*boundary=(.+)$/i.exec(header ?? "")?.[1]; if (!edge) return { type: header, file: raw };
  for (let at = raw.indexOf(`--${edge}`); at >= 0; ) {
    const start = raw.indexOf("\r\n\r\n", at) + 4; const next = raw.indexOf(`\r\n--${edge}`, start); if (start < 4 || next < 0) break;
    const type = /Content-Type: (\S+)/i.exec(raw.subarray(at, start).toString("latin1"))?.[1]; if (type) return { type, file: raw.subarray(start, next) };
    at = next + 2;
  }
  return { type: header, file: raw };
}

export async function startApi({ dbUrl, port = 0, autoConfirm = true }) {
  const pool = new pg.Pool({ connectionString: dbUrl, max: 20 });
  pool.on("error", () => {});
  const types = { getTypeParser: (oid, f) => ([20, 1700].includes(oid) ? (v) => Number(v) : oid === 1082 || oid === 1114 || oid === 1184 ? (v) => v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00") : pg.types.getTypeParser(oid, f)) };
  const refresh = new Map(); const mail = []; const uploads = new Map(); const faults = { failNext: null };

  const session = async (u, method = "password", kept = null) => {
    const now = Math.floor(Date.now() / 1000);
    const level = kept ?? { aal: method === "totp" ? "aal2" : "aal1", amr: [{ method, timestamp: now }] };
    const token = sign({ sub: u.id, role: "authenticated", aud: "authenticated", email: u.email, ...level, exp: now + 3600, session_id: crypto.randomUUID() });
    const rt = crypto.randomBytes(12).toString("hex"); refresh.set(rt, { id: u.id, level });
    return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: rt, user: { ...publicUser(u), factors: await factorsOf(u.id) } };
  };
  const factorsOf = async (id) => (await pool.query("select id, friendly_name, factor_type::text, status::text, created_at, updated_at from auth.mfa_factors where user_id=$1 order by created_at", [id])).rows;
  const publicUser = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: u.email_confirmed_at, user_metadata: u.raw_user_meta_data ?? {}, app_metadata: { provider: "email" }, identities: [], factors: [], created_at: u.created_at });
  const authError = (status, error_code, msg) => Object.assign(new Error(msg), { status, body: { code: status, error_code, msg } });

  async function auth(req, url, body, claims) {
    const path = url.pathname.replace("/auth/v1", ""); const q = async (s, v) => (await pool.query({ text: s, values: v, types })).rows;
    if (path === "/token" && url.searchParams.get("grant_type") === "password") {
      const [u] = await q("select * from auth.users where email=lower($1) and encrypted_password = extensions.crypt($2, encrypted_password)", [body.email, body.password]);
      if (!u) throw authError(400, "invalid_credentials", "Invalid login credentials");
      if (!u.email_confirmed_at) throw authError(400, "email_not_confirmed", "Email not confirmed");
      return session(u);
    }
    if (path === "/token") { const known = refresh.get(body.refresh_token); const [u] = known ? await q("select * from auth.users where id=$1", [known.id]) : []; if (!u) throw authError(400, "refresh_token_not_found", "Invalid Refresh Token"); return session(u, "token_refresh", known.level); }
    if (path === "/signup") {
      if ((body.password ?? "").length < 8) throw authError(422, "weak_password", "Password should be at least 8 characters.");
      if ((await q("select 1 from auth.users where email=lower($1)", [body.email])).length) return { user: publicUser({ id: crypto.randomUUID(), email: body.email }) }; // same shape as success: no account enumeration
      const [u] = await q("insert into auth.users (email, encrypted_password, raw_user_meta_data) values (lower($1), extensions.crypt($2, extensions.gen_salt('bf',4)), $3) returning *", [body.email, body.password, body.data ?? {}]);
      if (autoConfirm) return session(u);
      await q("update auth.users set email_confirmed_at=null where id=$1", [u.id]); return publicUser(u);
    }
    if (path === "/recover") { const [u] = await q("select * from auth.users where email=lower($1)", [body.email]); if (u) { const s = await session(u, "recovery"); mail.push({ to: u.email, link: `${url.searchParams.get("redirect_to")}#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&expires_at=${s.expires_at}&token_type=bearer&type=recovery` }); } return {}; }
    if (path === "/logout") return {};
    if (!claims?.sub) throw authError(401, "no_authorization", "This endpoint requires a valid Bearer token");
    const needsCode = claims.aal !== "aal2" && (await factorsOf(claims.sub)).some((f) => f.status === "verified");
    const tooLow = (what) => authError(403, "insufficient_aal", `AAL2 session is required to ${what}`);
    if (path === "/factors" && req.method === "POST") {
      if (needsCode) throw tooLow("enroll a new factor");
      const secret = [...crypto.randomBytes(32)].map((b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b % 32]).join("");
      const [f] = await q("insert into auth.mfa_factors (user_id, friendly_name, factor_type, secret) values ($1, $2, 'totp', $3) returning id", [claims.sub, body.friendly_name, secret]);
      return { id: f.id, type: "totp", friendly_name: body.friendly_name, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"/>', secret, uri: `otpauth://totp/local?secret=${secret}` } };
    }
    const [, factorId, action] = /^\/factors\/([\w-]+)(?:\/(challenge|verify))?$/.exec(path) ?? [];
    if (factorId) {
      const [f] = await q("select * from auth.mfa_factors where id=$1 and user_id=$2", [factorId, claims.sub]); if (!f) throw authError(404, "mfa_factor_not_found", "Factor not found");
      if (action === "challenge") return { id: crypto.randomUUID(), type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 };
      if (action === "verify") {
        if (![0, 1].some((back) => totp(f.secret, Date.now() - back * 30_000) === body.code)) throw authError(422, "mfa_verification_failed", "Invalid TOTP code entered");
        await q("update auth.mfa_factors set status='verified', updated_at=now() where id=$1", [f.id]);
        const [u] = await q("select * from auth.users where id=$1", [claims.sub]); return session(u, "totp");
      }
      if (req.method === "DELETE") { if (f.status === "verified" && claims.aal !== "aal2") throw tooLow("unenroll a verified factor"); await q("delete from auth.mfa_factors where id=$1", [f.id]); return { id: f.id }; }
    }
    if (path === "/user" && req.method === "PUT") { if (body.password) { if (needsCode) throw tooLow("update email or password when MFA is enabled."); if (body.password.length < 8) throw authError(422, "weak_password", "Password should be at least 8 characters."); await q("update auth.users set encrypted_password=extensions.crypt($2, extensions.gen_salt('bf',4)) where id=$1", [claims.sub, body.password]); } }
    if (path === "/user") { const [u] = await q("select * from auth.users where id=$1", [claims.sub]); return { ...publicUser(u), factors: await factorsOf(u.id) }; }
    throw authError(501, "not_implemented", `Not available in the local test stack: ${path}`);
  }

  async function rest(req, url, body, claims) {
    const c = await pool.connect();
    const q = (text, values = []) => c.query({ text, values, types });
    try {
      await q("begin");
      await q("select set_config('request.jwt.claims',$1,true), set_config('request.headers',$2,true)", [JSON.stringify(claims), JSON.stringify({ "x-forwarded-for": req.headers["x-test-ip"] ?? req.socket.remoteAddress })]);
      await q(`set local role ${ident(claims.role)}`);
      const [, , , a, b] = url.pathname.split("/"); const prefer = req.headers.prefer ?? ""; let out; const headers = {};
      if (a === "rpc") {
        const keys = Object.keys(body ?? {});
        const { rows: [fn] } = await q("select proargnames n, array(select format_type(t,null) from unnest(proargtypes) t) t from pg_proc where pronamespace='public'::regnamespace and proname=$1", [b]);
        if (!fn) throw Object.assign(new Error(`Could not find the function public.${b}`), { code: "PGRST202", status: 404 });
        const vals = keys.map((k) => { const t = fn.t[fn.n.indexOf(k)]; return t === "jsonb" && body[k] !== null ? JSON.stringify(body[k]) : body[k]; });
        out = (await q(`select public.${ident(b)}(${keys.map((k, i) => `${ident(k)} => $${i + 1}::${fn.t[fn.n.indexOf(k)] ?? "text"}`).join(",")}) r`, vals)).rows[0].r;
      } else {
        const t = `public.${ident(a)}`; const vals = []; const p = url.searchParams;
        // Plain columns, plus one level of related rows such as "*,order_items(*)" resolved through the foreign key.
        const cols = (await Promise.all((p.get("select") ?? "*").replace(/\s/g, "").split(/,(?![^(]*\))/).map(async (col) => {
          const m = /^(\w+)\((.+)\)$/.exec(col); if (!m) return col === "*" ? "base.*" : ident(col);
          const inner = m[2] === "*" ? "*" : m[2].split(",").map(ident).join(",");
          const [fk] = (await q("select conrelid = $1::regclass as own, (select attname from pg_attribute where attrelid=conrelid and attnum=conkey[1]) col from pg_constraint where contype='f' and ((conrelid=$1::regclass and confrelid=$2::regclass) or (conrelid=$2::regclass and confrelid=$1::regclass))", [`public.${a}`, `public.${m[1]}`])).rows;
          if (!fk) throw Object.assign(new Error(`No relationship between ${a} and ${m[1]}`), { code: "PGRST200", status: 400 });
          return fk.own ? `(select to_jsonb(e) from (select ${inner} from public.${ident(m[1])} r where r.id = base.${ident(fk.col)}) e) as ${ident(m[1])}`
            : `(select coalesce(jsonb_agg(to_jsonb(e)), '[]') from (select ${inner} from public.${ident(m[1])} r where r.${ident(fk.col)} = base.id) e) as ${ident(m[1])}`;
        }))).join(",");
        if (req.method === "GET" || req.method === "HEAD") {
          const w = where(p, vals);
          const order = p.get("order") ? ` order by ${p.get("order").split(",").map((o) => { const [col, d, n] = o.split("."); return `${ident(col)} ${d === "desc" ? "desc" : "asc"}${n === "nullslast" ? " nulls last" : ""}`; }).join(",")}` : "";
          const total = prefer.includes("count=exact") ? (await q(`select count(*) n from ${t} base${w}`, vals)).rows[0].n : "*";
          out = (await q(`select ${cols} from ${t} base${w}${order}${p.get("limit") ? ` limit ${Number(p.get("limit"))}` : ""}${p.get("offset") ? ` offset ${Number(p.get("offset"))}` : ""}`, vals)).rows;
          headers["Content-Range"] = `${out.length ? `${Number(p.get("offset") ?? 0)}-${Number(p.get("offset") ?? 0) + out.length - 1}` : "*"}/${total}`;
        } else {
          const ret = prefer.includes("return=representation") ? ` returning ${cols.replaceAll("base.", "")}` : "";
          const enc = (v) => { vals.push(v !== null && typeof v === "object" && !(Array.isArray(v) && typeof v[0] !== "object" && ["product_ids", "countries", "tags"].includes(enc.col)) ? JSON.stringify(v) : v); return `$${vals.length}`; };
          const set = (o) => Object.entries(o).map(([k, v]) => { enc.col = k; return [ident(k), enc(v)]; });
          if (req.method === "POST") {
            out = [];
            for (const r of Array.isArray(body) ? body : [body]) {
              vals.length = 0; const e = set(r); const conflict = prefer.includes("resolution=") ? ` on conflict (${(p.get("on_conflict") ?? "id").split(",").map(ident)}) do ${prefer.includes("ignore") ? "nothing" : `update set ${e.map(([k]) => `${k}=excluded.${k}`)}`}` : "";
              out.push(...(await q(`insert into ${t} (${e.map((x) => x[0])}) values (${e.map((x) => x[1])})${conflict}${ret}`, vals)).rows);
            }
          } else if (req.method === "PATCH") { const s = set(body).map(([k, v]) => `${k}=${v}`).join(","); out = (await q(`update ${t} set ${s}${where(p, vals)}${ret}`, vals)).rows; }
          else out = (await q(`delete from ${t}${where(p, vals)}${ret}`, vals)).rows;
          if (!ret) out = undefined;
        }
        if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) { if (out.length !== 1) throw Object.assign(new Error("JSON object requested, multiple (or no) rows returned"), { code: "PGRST116", status: 406 }); out = out[0]; }
      }
      await q("commit");
      return { out, headers };
    } catch (e) { await q("rollback").catch(() => {}); throw e; } finally { c.release(); }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*, authorization, apikey, content-type, prefer, x-client-info, x-supabase-api-version, accept-profile, content-profile, x-upsert, cache-control, x-test-ip, range", "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS", "Access-Control-Expose-Headers": "Content-Range" };
    const send = (status, body, headers = {}) => { res.writeHead(status, { ...cors, "Content-Type": "application/json", ...headers }); res.end(body === undefined || req.method === "HEAD" ? undefined : JSON.stringify(body)); };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks);
    try {
      if (url.pathname === "/__test/mail") return send(200, mail);
      if (faults.failNext && url.pathname.includes(faults.failNext)) { faults.failNext = null; return send(503, { message: "Injected failure" }); }
      if (url.pathname.startsWith("/storage/v1/object/public/")) { const f = uploads.get(url.pathname.split("/public/")[1]); if (!f) return send(404, {}); res.writeHead(200, { ...cors, "Content-Type": f.type }); return res.end(f.raw); }
      const claims = verify(/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? req.headers.apikey);
      if (!claims) return send(401, { message: "JWT invalid or expired", code: "PGRST301" });
      if (req.method === "DELETE" && url.pathname.startsWith("/storage/v1/object/")) { const bucket = url.pathname.split("/object/")[1]; const c = await pool.connect();
        try { await c.query("begin"); await c.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(claims)]); await c.query(`set local role ${ident(claims.role)}`); const { rows } = await c.query("delete from storage.objects where bucket_id=$1 and name = any($2) returning name", [bucket, JSON.parse(raw).prefixes]); await c.query("commit"); for (const o of rows) uploads.delete(`${bucket}/${o.name}`); return send(200, rows); }
        catch (e) { await c.query("rollback"); throw e; } finally { c.release(); } }
      if (url.pathname.startsWith("/storage/v1/object/")) { const key = decodeURIComponent(url.pathname.split("/object/")[1]); 
        // The database decides who may write where, exactly as Supabase Storage asks it to.
        const { type, file } = uploaded(raw, req.headers["content-type"]); const [bucket, ...rest] = key.split("/");
        const { rows: [b] } = await pool.query("select allowed_mime_types t, file_size_limit l from storage.buckets where id=$1", [bucket]);
        if (b?.t && !b.t.includes(type)) return send(415, { statusCode: "415", error: "invalid_mime_type", message: `mime type ${type} is not supported` });
        if (b?.l && file.length > Number(b.l)) return send(413, { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" });
        const c = await pool.connect();
        try { await c.query("begin"); await c.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(claims)]); await c.query(`set local role ${ident(claims.role)}`); await c.query("insert into storage.objects (bucket_id,name,owner) values ($1,$2,$3)", [bucket, rest.join("/"), claims.sub ?? null]); await c.query("commit"); }
        catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
        uploads.set(key, { raw: file, type }); return send(200, { Key: key }); }
      const body = raw.length ? JSON.parse(raw) : undefined;
      if (url.pathname.startsWith("/auth/v1/")) return send(200, await auth(req, url, body, claims));
      if (url.pathname.startsWith("/rest/v1/")) { const { out, headers } = await rest(req, url, body, claims); return send(out === undefined ? 204 : 200, out ?? (url.pathname.includes("/rpc/") ? null : undefined), headers); }
      send(404, { message: "Not found" });
    } catch (e) {
      if (e.body) return send(e.status, e.body);
      send(e.status ?? (e.code === "42501" ? (/^Bearer/.test(req.headers.authorization ?? "") ? 403 : 401) : e.code === "23505" ? 409 : 400), { message: e.message, code: e.code ?? "XX000", hint: e.hint ?? null, details: e.detail ?? null });
    }
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, pool, mail, faults, stop: async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await pool.end(); } };
}
