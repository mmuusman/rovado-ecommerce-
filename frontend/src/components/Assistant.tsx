import { MessageCircleQuestion, SendHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Dialog } from "@/components/ui/Dialog";
import { asApiError, serverApi } from "@/lib/api";
import { formatMoney, t } from "@/lib/i18n";
import type { ProductCard } from "@/lib/types";

interface Message {
  from: "you" | "assistant";
  text: string;
  products?: ProductCard[];
}
/** Optional help with choosing. It appears only when the server says it is available; nothing depends on it. */
export default function Assistant() {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = setTimeout(
      () =>
        serverApi<{ available: boolean }>("/api/assistant").then(
          (r) => setAvailable(r.available),
          () => {},
        ),
      3000,
    );
    return () => clearTimeout(h);
  }, []);
  useEffect(() => end.current?.scrollIntoView({ block: "nearest" }), [messages]);
  if (!available) return null;
  const ask = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const message = String(new FormData(form).get("message")).trim();
    if (!message || busy) return;
    setMessages((m) => [...m, { from: "you", text: message }]);
    form.reset();
    setBusy(true);
    try {
      const r = await serverApi<{ reply: string; products: ProductCard[] }>("/api/assistant", { message });
      setMessages((m) => [...m, { from: "assistant", text: r.reply, products: r.products }]);
    } catch (x) {
      setMessages((m) => [...m, { from: "assistant", text: asApiError(x).message }]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="on-dark no-print fixed bottom-6 right-5 z-20 hidden min-h-12 items-center gap-2 rounded-full bg-navy px-5 text-sm font-semibold text-white shadow-overlay ring-1 ring-white/20 md:inline-flex"
      >
        <MessageCircleQuestion aria-hidden className="size-5" />
        {t("Help me choose")}
      </button>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="no-print mx-3 mb-4 flex min-h-12 items-center justify-center gap-2 rounded-control border border-control bg-surface text-sm font-semibold md:hidden"
      >
        <MessageCircleQuestion aria-hidden className="size-5" />
        {t("Help me choose")}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("Help me choose")}>
        <p className="text-sm text-muted">
          {t(
            "Automated answers from our catalogue. They can be wrong, so check the product page. Do not share personal details; questions are processed by Google.",
          )}
        </p>
        <div role="log" aria-live="polite" className="my-4 space-y-3">
          {messages.map((m, i) => (
            <div
              key={i}
              className={`max-w-[85%] whitespace-pre-line rounded-panel p-3 text-sm ${m.from === "you" ? "ml-auto bg-navy text-white" : "bg-sunken"}`}
            >
              <span className="sr-only">{m.from === "you" ? t("You") : t("Assistant")}: </span>
              {m.text}
              {Boolean(m.products?.length) && (
                <ul className="mt-2 space-y-1">
                  {m.products!.map((p) => (
                    <li key={p.id}>
                      <Link className="link" to={`/product/${p.slug}`} onClick={() => setOpen(false)}>
                        {p.title}
                      </Link>
                      , {formatMoney(p.price)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {busy && <p className="text-sm text-muted">{t("Looking through the catalogue")}</p>}
          <div ref={end} />
        </div>
        <form onSubmit={ask} className="flex gap-2">
          <label className="flex-1">
            <span className="sr-only">{t("Your question")}</span>
            <input
              name="message"
              maxLength={500}
              required
              autoComplete="off"
              placeholder={t("A laptop for video editing")}
              className="min-h-11 w-full rounded-control border border-control bg-surface px-3 text-base"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            aria-label={t("Send question")}
            className="grid size-11 place-items-center rounded-control bg-brand text-brand-on disabled:opacity-60"
          >
            <SendHorizontal aria-hidden className="size-5" />
          </button>
        </form>
      </Dialog>
    </>
  );
}
