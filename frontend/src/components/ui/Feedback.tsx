import { ChevronRight, CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { ApiError } from "@/lib/api";
import { t } from "@/lib/i18n";
import { Button } from "./Button";

const TONES = {
  info: ["bg-sunken text-ink border-line", Info],
  ok: ["bg-brand-soft text-ink border-brand/40", CircleCheck],
  warn: ["bg-warn-soft text-ink border-warn/40", TriangleAlert],
  danger: ["bg-danger-soft text-ink border-danger/40", CircleAlert],
} as const;
export function Alert({
  tone = "info",
  title,
  children,
  className = "",
}: {
  tone?: keyof typeof TONES;
  title?: string;
  children?: ReactNode;
  className?: string;
}) {
  const [cls, Icon] = TONES[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : undefined}
      tabIndex={tone === "danger" ? -1 : undefined}
      className={`flex gap-3 rounded-control border p-3.5 text-sm ${cls} ${className}`}
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
    </div>
  );
}
const BADGES = {
  neutral: "bg-ink/10 text-ink",
  ok: "bg-brand-soft text-brand-strong",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
};
export type BadgeTone = keyof typeof BADGES;
export const Badge = ({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) => (
  <span
    className={`inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold ${BADGES[tone]}`}
  >
    {children}
  </span>
);
export const Skeleton = ({ className = "" }: { className?: string }) => (
  <div aria-hidden className={`animate-pulse rounded-control bg-ink/10 ${className}`} />
);
export const Loading = ({ label = t("Loading"), className = "" }: { label?: string; className?: string }) => (
  <div role="status" className={`space-y-3 ${className}`}>
    <span className="sr-only">{label}</span>
    <Skeleton className="h-7 w-1/3" />
    <Skeleton className="h-24" />
    <Skeleton className="h-24" />
  </div>
);

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  level: H = "h2",
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  level?: "h1" | "h2";
}) {
  return (
    <div className="panel flex flex-col items-center gap-3 px-5 py-14 text-center">
      <Icon aria-hidden className="size-10 text-muted" strokeWidth={1.5} />
      <H className="text-xl">{title}</H>
      {children && <div className="max-w-md text-muted">{children}</div>}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}
export function ErrorState({
  error,
  retry,
  title = t("This did not load"),
}: {
  error: ApiError;
  retry?: () => void;
  title?: string;
}) {
  return (
    <div role="alert" className="panel flex flex-col items-center gap-3 px-5 py-12 text-center">
      <CircleAlert aria-hidden className="size-10 text-danger" strokeWidth={1.5} />
      <h2 className="text-xl">{title}</h2>
      <p className="max-w-md text-muted">{error.message}</p>
      {retry && <Button onClick={retry}>{t("Try again")}</Button>}
    </div>
  );
}
export interface Crumb {
  name: string;
  path: string;
}
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label={t("Breadcrumb")} className="no-print">
      <ol className="scroll-row flex items-center gap-1 overflow-x-auto whitespace-nowrap text-sm text-muted">
        {items.map((c, i) => (
          <li key={c.path} className="flex min-w-0 items-center gap-1">
            {i > 0 && <ChevronRight aria-hidden className="size-4 shrink-0" />}
            {i === items.length - 1 ? (
              <span aria-current="page" className="truncate py-2.5 text-ink">
                {c.name}
              </span>
            ) : (
              <Link to={c.path} className="py-2.5 hover:text-ink hover:underline">
                {c.name}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
export function PageHeading({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-2xl sm:text-3xl">{title}</h1>
        {children && <div className="mt-1.5 max-w-prose text-muted">{children}</div>}
      </div>
      {actions}
    </div>
  );
}
