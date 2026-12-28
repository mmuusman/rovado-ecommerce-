import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL, toApiError } from "./api";

/** Shares one result, but forgets a failure, so a weak signal does not block signing in until the page is reloaded. */
export const onceUnlessFailed = <T>(make: () => Promise<T>) => {
  let made: Promise<T> | null = null;
  return () =>
    (made ??= make().catch((e: unknown) => {
      made = null;
      throw e;
    }));
};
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
export const getSupabase = onceUnlessFailed<SupabaseClient>(async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: SESSION_KEY, detectSessionInUrl: true } });
});

/** Checks a password without touching the current session, which may already have passed two-step verification. */
export async function checkPassword(email: string, password: string) {
  const { createClient } = await import("@supabase/supabase-js");
  const aside = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "password-check" },
  });
  return (await aside.auth.signInWithPassword({ email, password })).error;
}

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
