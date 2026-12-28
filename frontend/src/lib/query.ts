import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { asApiError, type ApiError } from "./api";

/** A deliberately small request cache: shares identical requests, shows cached data at once and refreshes it. */
interface Entry {
  data?: unknown;
  error?: ApiError;
  at: number;
  promise?: Promise<void>;
}
const EMPTY: Entry = { at: 0 };
const cache = new Map<string, Entry>();
/** What a page built ahead of time was rendered with. React needs exactly this while it takes the page over. */
const built = new Map<string, Entry>();
const listeners = new Set<() => void>();
const set = (key: string, entry: Entry) => {
  cache.set(key, entry);
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function load(key: string, fetcher: () => Promise<unknown>): Promise<void> {
  const current = cache.get(key);
  if (current?.promise) return current.promise;
  const promise = fetcher().then(
    (data) => {
      if (cache.get(key)?.promise === promise) set(key, { data, at: Date.now() });
    },
    (e: unknown) => {
      if (cache.get(key)?.promise === promise) set(key, { data: current?.data, error: asApiError(e), at: Date.now() });
    },
  );
  set(key, { ...current, at: current?.at ?? 0, promise });
  return promise;
}
export const setQueryData = (key: string, data: unknown) => set(key, { data, at: Date.now() });
export const invalidate = (prefix: string) => {
  for (const [k, e] of cache) if (k.startsWith(prefix)) cache.set(k, { ...e, at: 0, promise: undefined });
  listeners.forEach((l) => l());
};
export const clearQueries = (keep: string[] = []) => {
  for (const k of [...cache.keys()]) if (!keep.includes(k)) cache.delete(k);
  listeners.forEach((l) => l());
};
/** Build-time pages carry their data; it is shown immediately and refreshed after load. */
export const hydrateQueries = (data: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(data)) {
    const entry = { data: v, at: 0 };
    cache.set(k, entry);
    built.set(k, entry);
  }
};
export const dehydrateQueries = () =>
  Object.fromEntries([...cache].filter(([, e]) => e.data !== undefined).map(([k, e]) => [k, e.data]));

export interface QueryResult<T> {
  data: T | undefined;
  error: ApiError | undefined;
  loading: boolean;
  fetching: boolean;
  refetch: () => Promise<void>;
}

export function useQuery<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  { staleMs = 60_000, keepPrevious = false } = {},
): QueryResult<T> {
  const snapshot = () => (key === null ? EMPTY : (cache.get(key) ?? EMPTY));
  const builtWith = () => (key === null ? EMPTY : (built.get(key) ?? EMPTY));
  const entry = useSyncExternalStore(subscribe, snapshot, typeof window === "undefined" ? snapshot : builtWith);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const previous = useRef<unknown>(undefined);
  if (entry.data !== undefined) previous.current = entry.data;

  // `entry.at` drops to 0 when a key is invalidated, which triggers a fresh request.
  const needs = key !== null && !entry.promise && (entry.at === 0 || (!entry.error && Date.now() - entry.at > staleMs));
  useEffect(() => {
    if (needs && key !== null) void load(key, () => fetcherRef.current());
  }, [needs, key]);
  useEffect(() => {
    const retry = () => {
      if (key !== null && cache.get(key)?.error) void load(key, () => fetcherRef.current());
    };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [key]);

  const refetch = useCallback(async () => {
    if (key !== null) {
      const e = cache.get(key);
      if (e?.promise) await e.promise;
      await load(key, () => fetcherRef.current());
    }
  }, [key]);
  // `null` is a real answer, for example a product that does not exist.
  const data = (entry.data === undefined && keepPrevious ? previous.current : entry.data) as T | undefined;
  return {
    data,
    error: entry.error,
    loading: data === undefined && !entry.error,
    fetching: Boolean(entry.promise) || needs,
    refetch,
  };
}
