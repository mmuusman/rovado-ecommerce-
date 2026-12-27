import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorState, Loading } from "@/components/ui/Feedback";
import { asApiError, ApiError } from "@/lib/api";
import { formatNumber, t } from "@/lib/i18n";
import { useQuery, type QueryResult } from "@/lib/query";
import { getSupabase, toRange } from "@/lib/supabase";
import { toast } from "@/state/toast";

export const PAGE = 25;
export interface Page<T> {
  items: T[];
  total: number;
}
type Client = Awaited<ReturnType<typeof getSupabase>>;
type Query = PromiseLike<{ data: unknown; error: unknown; count: number | null }>;
/** One page of a table, with the total. The database decides which rows this member of staff may see. */
export const useList = <T,>(key: string, build: (s: Client) => unknown) =>
  useQuery<Page<T>>(`admin:${key}`, async () => toRange<T>(await (build(await getSupabase()) as Query)), {
    keepPrevious: true,
    staleMs: 15_000,
  });

/** Runs a change, reports the outcome, and returns whether it worked. */
export async function act(fn: () => Promise<unknown>, done: string): Promise<boolean> {
  try {
    await fn();
    toast(done);
    return true;
  } catch (e) {
    const x = asApiError(e);
    if (x.code !== "CANCELLED") toast(x.message, { tone: "error" });
    return false;
  }
}
export function useAct() {
  const [busy, setBusy] = useState(false);
  return {
    busy,
    run: async (fn: () => Promise<unknown>, done: string) => {
      setBusy(true);
      try {
        return await act(fn, done);
      } finally {
        setBusy(false);
      }
    },
  };
}
export function Result<T>({ q, children }: { q: QueryResult<T>; children: (data: T) => ReactNode }) {
  if (q.error && q.data === undefined) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  return q.data === undefined ? <Loading /> : <>{children(q.data)}</>;
}
export function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p role="status">{t("{n} in total", { n: formatNumber(total) })}</p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            {t("Previous")}
          </Button>
          <span>{t("Page {a} of {b}", { a: page, b: pages })}</span>
          <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
            {t("Next")}
          </Button>
        </div>
      )}
    </div>
  );
}
/** `%`, `,` and brackets have meaning in filter expressions, so they are removed from typed searches. */
export const likeTerm = (s: string) => s.replace(/[%,()"\\*]/g, " ").trim();
export const orNull = (v: string | undefined) => (v?.trim() ? v.trim() : null);
export const numberOr = (
  v: string | undefined,
  message: string,
  { min = 0, integer = false, optional = false } = {},
): number | null => {
  if (!v?.trim()) {
    if (optional) return null;
    throw new ApiError(message, "INVALID");
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || (integer && !Number.isInteger(n))) throw new ApiError(message, "INVALID");
  return n;
};
export const isImageUrl = (u: string) => /^https:\/\/[^\s"'<>]+$/.test(u) || /^\/[^/\s][^\s"'<>]*$/.test(u);
/** datetime-local fields work in the browser's own time zone; the database stores UTC. */
export const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
