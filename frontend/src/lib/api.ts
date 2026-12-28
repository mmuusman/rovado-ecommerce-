/** Small client for the database API. The full Supabase SDK is loaded only for signed-in visitors. */
const isServer = typeof window === "undefined";
const absolute = (url: string | undefined) =>
  url?.startsWith("/") && !isServer ? window.location.origin + url : (url ?? "");

export const SUPABASE_URL = absolute(
  isServer
    ? (process.env.PRERENDER_SUPABASE_URL ?? import.meta.env.VITE_SUPABASE_URL)
    : import.meta.env.VITE_SUPABASE_URL,
);
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";
export const API_URL = absolute(import.meta.env.VITE_API_URL);

export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public details: unknown = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export const GENERIC_ERROR = "Something went wrong on our side. Please try again.";
export const OFFLINE_ERROR = "We could not reach ROVADO. Check your connection and try again.";

const STATUS_MESSAGES: Record<string, [string, string]> = {
  PGRST301: ["SESSION_EXPIRED", "Your session has expired. Please sign in again."],
  PGRST303: ["SESSION_EXPIRED", "Your session has expired. Please sign in again."],
  "42501": ["FORBIDDEN", "You do not have permission to do this."],
  "23505": ["DUPLICATE", "That already exists."],
  "23514": ["INVALID", "One of the values is not allowed. Please check the form."],
  "23503": ["IN_USE", "This is still linked to other records, so it cannot be changed this way."],
};

/** Turns a database error into something safe to show. Our own errors carry a code in `hint`; others are replaced. */
export function toApiError(
  e: { message?: string; hint?: string | null; code?: string; details?: unknown } | null,
): ApiError {
  if (e?.hint && /^[A-Z_]+$/.test(e.hint)) {
    let details = e.details;
    if (typeof details === "string")
      try {
        details = JSON.parse(details);
      } catch {
        /* plain text */
      }
    return new ApiError(e.message ?? GENERIC_ERROR, e.hint, details);
  }
  const known = e?.code ? STATUS_MESSAGES[e.code] : undefined;
  if (known) return new ApiError(known[1], known[0]);
  if (/fetch|network/i.test(e?.message ?? "") && !e?.code) return new ApiError(OFFLINE_ERROR, "OFFLINE");
  return new ApiError(GENERIC_ERROR, "SERVER_ERROR");
}
export const asApiError = (e: unknown) => (e instanceof ApiError ? e : toApiError(e as Error));

let tokenProvider: () => Promise<string | null> = async () => null;
export const setTokenProvider = (fn: typeof tokenProvider) => {
  tokenProvider = fn;
};

async function send(url: string, init: RequestInit): Promise<{ ok: boolean; body: unknown }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new ApiError(OFFLINE_ERROR, "OFFLINE");
  }
  return { ok: res.ok, body: await res.json().catch(() => null) };
}

export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const token = await tokenProvider();
  const { ok, body } = await send(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token ?? SUPABASE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!ok) throw toApiError(body as Parameters<typeof toApiError>[0]);
  return body as T;
}

/** Calls the payment and assistant server. */
export async function serverApi<T>(path: string, body?: unknown): Promise<T> {
  if (!API_URL) throw new ApiError("This service is not available right now.", "NOT_CONFIGURED");
  const token = await tokenProvider();
  const r = await send(
    `${API_URL}${path}`,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
          body: JSON.stringify(body),
        },
  );
  const data = r.body as { error?: { code: string; message: string } } | null;
  if (!r.ok) throw new ApiError(data?.error?.message ?? GENERIC_ERROR, data?.error?.code ?? "SERVER_ERROR");
  return data as T;
}
