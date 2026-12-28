import { ChevronDown, ChevronLeft, ChevronRight, Minus, Plus, Star } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { t, tn } from "@/lib/i18n";
import { buttonClass } from "./Button";

export function Quantity({
  value,
  max,
  onChange,
  label,
  disabled,
}: {
  value: number;
  max: number;
  onChange: (n: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const btn = "grid size-[44px] place-items-center hover:bg-ink/10 disabled:opacity-35 disabled:hover:bg-transparent";
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex items-center overflow-hidden rounded-control border border-control bg-surface"
    >
      <button
        type="button"
        className={btn}
        aria-label={t("Decrease quantity")}
        disabled={disabled || value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <output aria-live="polite" className="min-w-9 text-center font-semibold tabular-nums">
        {value}
      </output>
      <button
        type="button"
        className={btn}
        aria-label={t("Increase quantity")}
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
}
export function Stars({ value, count }: { value: number; count?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span className="sr-only">
        {t("Rated {value} out of 5", { value })}
        {count !== undefined && `, ${tn(count, "{n} review", "{n} reviews")}`}
      </span>
      <span aria-hidden className="flex">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} className={`size-4 ${n <= Math.round(value) ? "fill-current text-warn" : "text-control"}`} />
        ))}
      </span>
      {count !== undefined && (
        <span aria-hidden className="text-muted">
          {value} ({count})
        </span>
      )}
    </span>
  );
}
export function Pagination({ page, pages, hrefFor }: { page: number; pages: number; hrefFor: (p: number) => string }) {
  if (pages <= 1) return null;
  const shown = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages);
  const arrow = (to: number, label: string, icon: ReactNode) =>
    to < 1 || to > pages ? null : (
      <Link to={hrefFor(to)} aria-label={label} className={buttonClass("secondary", "md", "!px-3")}>
        {icon}
      </Link>
    );
  return (
    <nav aria-label={t("Pages of results")} className="flex flex-wrap items-center justify-center gap-2">
      {arrow(page - 1, t("Previous page"), <ChevronLeft aria-hidden className="size-5" />)}
      {shown.map((p, i) => (
        <span key={p} className="flex items-center gap-2">
          {i > 0 && p - shown[i - 1]! > 1 && <span aria-hidden>…</span>}
          <Link
            to={hrefFor(p)}
            aria-label={t("Page {n}", { n: p })}
            aria-current={p === page ? "page" : undefined}
            className={buttonClass(p === page ? "primary" : "secondary", "md", "!px-4")}
          >
            {p}
          </Link>
        </span>
      ))}
      {arrow(page + 1, t("Next page"), <ChevronRight aria-hidden className="size-5" />)}
    </nav>
  );
}
export function Accordion({ title, children, open }: { title: ReactNode; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group border-b border-line last:border-0">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold">
        {title}
        <ChevronDown aria-hidden className="size-5 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-5 text-muted">{children}</div>
    </details>
  );
}
/** Tables scroll sideways inside their own box on small screens, reachable by keyboard. */
export function Table({ caption, head, children }: { caption: string; head: ReactNode[]; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={t("{name}, scrolls sideways", { name: caption })}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- lets keyboard users scroll the table
      tabIndex={0}
      className="panel relative overflow-x-auto"
    >
      <table className={`w-full text-left text-sm ${head.length > 3 ? "min-w-[40rem]" : ""}`}>
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-line bg-sunken text-muted">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className="px-4 py-3 font-semibold">
                {h || <span className="sr-only">{t("Actions")}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line [&_td]:px-4 [&_td]:py-3 [&_td]:align-middle [&_th]:px-4 [&_th]:py-3">
          {children}
        </tbody>
      </table>
    </div>
  );
}
