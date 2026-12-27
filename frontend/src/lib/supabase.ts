import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL, toApiError } from "./api";

let client: Promise<SupabaseClient> | null = null;
/** Must match the SDK's own naming, so shoppers who are already signed in stay signed in after this release. */
export const SESSION_KEY = `sb-${(() => {
  try {
    return new URL(SUPABASE_URL).hostname.split(".")[0];
  } catch {
    return "local";
  }
})()}-auth-token`;
export const hasStoredSession = () => {
  try {
    return localStorage.getItem(SESSION_KEY) !== null;
  } catch {
    return false;
  }
};
export const getSupabase = () =>
  (client ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: SESSION_KEY, detectSessionInUrl: true } }),
  ));

/** Unwraps an SDK result, turning failures into errors that are safe to show. */
export async function unwrap<T>(result: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await result;
  if (error) throw toApiError(error as Parameters<typeof toApiError>[0]);
  return data as NonNullable<T>;
}
export function toRange<T>({ data, error, count }: { data: unknown; error: unknown; count: number | null }) {
  if (error) throw toApiError(error as Parameters<typeof toApiError>[0]);
  return { items: (data ?? []) as T[], total: count ?? 0 };
}
