/** Browser storage can be blocked or full; the shop keeps working from memory when it is. */
export function read<T>(key: string, fallback: T, store: "local" | "session" = "local"): T {
  try {
    const raw = window[`${store}Storage`].getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}
export function write(key: string, value: unknown, store: "local" | "session" = "local") {
  try {
    const s = window[`${store}Storage`];
    if (value === null) s.removeItem(key);
    else s.setItem(key, JSON.stringify(value));
  } catch {
    /* keep going in memory */
  }
}
/** randomUUID exists only on secure origins; this also works when testing on a phone over plain HTTP. */
export function uuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 15) | 64;
  b[8] = (b[8]! & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
/** Accepts only paths inside this site, so a crafted link cannot send someone elsewhere after signing in. */
export const safePath = (path: string | null | undefined, fallback = "/account") =>
  path && /^\/(?![/\\])[^\\\s]*$/.test(path) ? path : fallback;
