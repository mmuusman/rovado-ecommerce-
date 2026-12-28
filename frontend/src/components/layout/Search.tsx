import { Clock, Search as SearchIcon, X } from "lucide-react";
import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { rpc } from "@/lib/api";
import { formatMoney, t, tn } from "@/lib/i18n";
import { useQuery } from "@/lib/query";
import type { Suggestion } from "@/lib/types";
import { ProductImage } from "@/components/product/ProductImage";
import { noteSearch, recentSearches } from "@/state/lists";

const searchPath = (q: string) => `/search?q=${encodeURIComponent(q)}`;

/** Search box with suggestions, following the ARIA combobox pattern: arrows move, Enter opens, Escape closes. */
export function Search({ onDone, autoFocus }: { onDone?: () => void; autoFocus?: boolean }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const current = params.get("q") ?? "";
  const [value, setValue] = useState(current);
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const recent = recentSearches.use();
  useEffect(() => setValue(current), [current]);
  useEffect(() => {
    const h = setTimeout(() => setTerm(value.trim().length >= 2 ? value.trim() : ""), 180);
    return () => clearTimeout(h);
  }, [value]);
  const { data: found } = useQuery<Suggestion[]>(open && term ? `suggest:${term.toLowerCase()}` : null, () =>
    rpc("suggest_products", { p_query: term }),
  );

  const typing = value.trim().length >= 2;
  const options = typing
    ? term
      ? (found ?? []).map((s) => ({ key: s.slug, to: `/product/${s.slug}`, s, q: null as string | null }))
      : []
    : recent.map((q) => ({ key: q, to: searchPath(q), s: null, q }));
  const shown = open && options.length > 0;
  const go = (to: string, q?: string) => {
    if (q) noteSearch(q);
    setOpen(false);
    setActive(-1);
    navigate(to);
    onDone?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      setActive(-1);
    }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && options.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : a < 0 ? 0 : -1) + options.length) % options.length);
    }
  };
  return (
    <form
      role="search"
      className="relative w-full"
      onSubmit={(e) => {
        e.preventDefault();
        const o = options[active];
        if (shown && o) go(o.to, o.q ?? undefined);
        else if (value.trim()) go(searchPath(value.trim()), value);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <label htmlFor={id} className="sr-only">
        {t("Search products")}
      </label>
      <div className="flex h-12 items-center rounded-full bg-surface pl-4 pr-1 text-ink ring-1 ring-control focus-within:ring-2 focus-within:ring-ink">
        <SearchIcon aria-hidden className="size-5 shrink-0 text-muted" />
        <input
          id={id}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder={t("Search by name, brand or spec")}
          value={value}
          role="combobox"
          aria-expanded={shown}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={shown && active >= 0 ? `${id}-${active}` : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          className="h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {value && (
          <button
            type="button"
            aria-label={t("Clear search")}
            className="grid size-10 place-items-center rounded-full hover:bg-ink/10"
            onClick={() => {
              setValue("");
              document.getElementById(id)?.focus();
            }}
          >
            <X aria-hidden className="size-4" />
          </button>
        )}
        <button
          type="submit"
          className="h-10 rounded-full bg-navy px-5 text-sm font-semibold text-white hover:bg-navy/85"
        >
          {t("Search")}
        </button>
      </div>
      <div
        className={`absolute inset-x-0 top-14 z-40 overflow-hidden rounded-panel border border-line bg-surface text-ink shadow-overlay ${shown ? "" : "hidden"}`}
      >
        {!typing && (
          <div className="flex items-center justify-between border-b border-line pl-4 pr-1 text-sm text-muted">
            <span>{t("Recent searches")}</span>
            <button
              type="button"
              className="min-h-11 px-3 font-semibold text-ink underline underline-offset-4"
              onClick={() => recentSearches.set([])}
            >
              {t("Clear")}
            </button>
          </div>
        )}
        <ul id={`${id}-list`} role="listbox" aria-label={typing ? t("Matching products") : t("Recent searches")}>
          {options.map((o, i) => (
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- keyboard selection is handled by the input, as the combobox pattern requires
            <li
              key={o.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(o.to, o.q ?? undefined)}
              className={`flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 ${i === active ? "bg-ink/10" : "hover:bg-sunken"}`}
            >
              {o.s ? (
                <>
                  <ProductImage src={o.s.image} alt="" size={44} className="size-11 rounded" />
                  <span className="min-w-0 flex-1 truncate">{o.s.title}</span>
                  <span className="font-semibold tabular-nums">{formatMoney(o.s.price)}</span>
                </>
              ) : (
                <>
                  <Clock aria-hidden className="size-4 text-muted" />
                  <span className="truncate">{o.q}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
      <p role="status" className="sr-only">
        {shown && typing ? tn(options.length, "{n} suggestion", "{n} suggestions") : ""}
      </p>
    </form>
  );
}
