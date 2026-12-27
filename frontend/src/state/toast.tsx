import { CircleAlert, CircleCheck, X } from "lucide-react";
import { useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";

interface Toast {
  id: number;
  text: string;
  tone: "ok" | "error";
  action?: { label: string; run: () => void };
}
let toasts: Toast[] = [];
let next = 1;
const EMPTY: Toast[] = [];
const listeners = new Set<() => void>();
const set = (v: Toast[]) => {
  toasts = v;
  listeners.forEach((l) => l());
};
const dismiss = (id: number) => set(toasts.filter((x) => x.id !== id));
export function toast(text: string, o: { tone?: Toast["tone"]; action?: Toast["action"] } = {}) {
  const id = next++;
  set([...toasts.slice(-1), { id, text, tone: o.tone ?? "ok", action: o.action }]);
  setTimeout(() => dismiss(id), o.action ? 10_000 : 6_000);
}
export function Toaster() {
  const list = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => toasts,
    () => EMPTY,
  );
  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom)+var(--buy-bar))] z-50 flex flex-col items-center gap-2 px-3 md:bottom-6"
    >
      {list.map((x) => (
        <div
          key={x.id}
          className="on-dark pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-panel bg-navy py-2 pl-4 pr-2 text-sm text-white shadow-overlay ring-1 ring-white/15"
        >
          {x.tone === "ok" ? (
            <CircleCheck aria-hidden className="size-5 shrink-0 text-[#5fdc92]" />
          ) : (
            <CircleAlert aria-hidden className="size-5 shrink-0 text-[#ff9c8d]" />
          )}
          <span className="flex-1 py-1.5">{x.text}</span>
          {x.action && (
            <button
              type="button"
              className="min-h-11 rounded-control px-3 font-semibold underline underline-offset-4"
              onClick={() => {
                x.action?.run();
                dismiss(x.id);
              }}
            >
              {x.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label={t("Dismiss message")}
            className="grid size-11 place-items-center rounded-control hover:bg-white/10"
            onClick={() => dismiss(x.id)}
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
