export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

/** Fixed-window limiter held in memory: per process, so put a shared limit at the edge when running several instances. */
export function rateLimit({ max, windowMs }) {
  const hits = new Map();
  return (req, _res, next) => {
    const now = Date.now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    const entry = hits.get(req.ip);
    if (!entry || entry.reset < now) hits.set(req.ip, { count: 1, reset: now + windowMs });
    else if (++entry.count > max) return next(new HttpError(429, "RATE_LIMITED", "Too many requests. Please wait a moment and try again."));
    next();
  };
}

export const bearer = (req) => /^Bearer (\S+)$/i.exec(req.get("authorization") || "")?.[1] ?? null;
export const isText = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;

/** Logs an error without request bodies, tokens or customer details. */
export function logError(scope, err) {
  console.error(JSON.stringify({ level: "error", scope, code: err.code ?? err.type ?? null, status: err.status ?? err.statusCode ?? null, message: String(err.message).slice(0, 300), at: new Date().toISOString() }));
}
