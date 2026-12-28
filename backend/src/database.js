import { HttpError } from "./http.js";

/** Calls a database function through the Supabase REST API as the holder of `token` (or of `key`). */
export function createDatabase({ supabaseUrl, key }) {
  const request = async (path, { method = "POST", body, token } = {}) => {
    const res = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10_000),
      headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, "Content-Type": "application/json" },
    });
    const data = await res.json().catch(() => null);
    if (res.ok) return data;
    // HINT carries our own error codes, whose messages are written for customers. Anything else stays internal.
    if (data?.hint && /^[A-Z_]+$/.test(data.hint)) throw new HttpError(data.code === "42501" ? 403 : 400, data.hint, data.message);
    throw Object.assign(new Error(`Database request failed: ${data?.message ?? res.status}`), { code: data?.code });
  };
  return { rpc: (name, args = {}, token) => request(`rpc/${name}`, { body: args, token }), select: (query) => request(query, { method: "GET" }) };
}
