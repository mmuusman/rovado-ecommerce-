import { WifiOff } from "lucide-react";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Outlet, useLocation, useNavigationType } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Loading } from "@/components/ui/Feedback";
import { consent, setConsent } from "@/lib/analytics";
import { part } from "@/lib/part";
import { API_URL } from "@/lib/api";
import { t } from "@/lib/i18n";
import { read, write } from "@/lib/storage";
import { useAuth } from "@/state/auth";
import { mergeWishlist } from "@/state/lists";
import { Toaster } from "@/state/toast";
import { BottomNav } from "./BottomNav";
import { Footer } from "./Footer";
import { DemoBanner, Header } from "./Header";

// Shopping never depends on the assistant: if it cannot be downloaded, the page simply does without it.
const Assistant = part(() => import("@/components/Assistant").catch(() => ({ default: () => null })));

/** New pages start at the top with focus on the content; Back and Forward return to where the shopper was. */
export function RouteEffects() {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const first = useRef(true);
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    window.history.scrollRestoration = "manual";
  }, []);
  useEffect(() => {
    const slot = `rovado.scroll.${key}`;
    if (type === "POP") {
      const y = read<number>(slot, 0, "session");
      let tries = 0;
      const restore = () => {
        window.scrollTo(0, y);
        if (Math.abs(window.scrollY - y) > 2 && ++tries < 40) timer = window.setTimeout(restore, 50);
      };
      let timer = window.setTimeout(restore, 0);
      const stop = () => window.clearTimeout(timer); // never fight a shopper who has started scrolling
      window.addEventListener("wheel", stop, { passive: true, once: true });
      window.addEventListener("touchstart", stop, { passive: true, once: true });
      return () => {
        stop();
        write(slot, window.scrollY, "session");
      };
    }
    return () => write(slot, window.scrollY, "session");
  }, [key, type]);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (type !== "POP") window.scrollTo(0, 0);
    document.getElementById("main")?.focus({ preventScroll: true });
    const h = setTimeout(() => setAnnounced(document.title), 400);
    return () => clearTimeout(h);
  }, [pathname, type]);
  return (
    <p role="status" className="sr-only">
      {announced}
    </p>
  );
}
const onlineEvents = (l: () => void) => {
  window.addEventListener("online", l);
  window.addEventListener("offline", l);
  return () => {
    window.removeEventListener("online", l);
    window.removeEventListener("offline", l);
  };
};
export const useOnline = () =>
  useSyncExternalStore(
    onlineEvents,
    () => navigator.onLine,
    () => true,
  );

function ConsentBar() {
  const choice = consent.use();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const h = setTimeout(() => setReady(true), 1500);
    return () => clearTimeout(h);
  }, []);
  if (!ready || choice !== null) return null;
  return (
    <section aria-label={t("Privacy choice")} className="no-print border-t border-line bg-surface">
      <div className="page flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
        <p className="max-w-prose">
          {t(
            "May we count anonymous shopping steps, such as product views, to improve the store? No names, emails or payment details are included.",
          )}
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setConsent("denied")}>
            {t("No thanks")}
          </Button>
          <Button variant="secondary" onClick={() => setConsent("granted")}>
            {t("Allow")}
          </Button>
        </div>
      </div>
    </section>
  );
}
export function Layout() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const online = useOnline();
  const userId = user?.id;
  useEffect(() => {
    if (userId) mergeWishlist(userId).catch(() => {});
  }, [userId]); // the guest list stays if this fails
  const focused = pathname === "/checkout";
  return (
    <div className="flex min-h-dvh flex-col pb-[var(--bottom-nav)] md:pb-0">
      <a
        href="#main"
        className="absolute left-2 top-2 z-50 -translate-y-20 rounded-control bg-navy px-4 py-3 font-semibold text-white focus:translate-y-0"
      >
        {t("Skip to content")}
      </a>
      <DemoBanner />
      <Header />
      {!online && (
        <p role="alert" className="flex items-center justify-center gap-2 bg-danger-soft px-3 py-2 text-sm font-medium">
          <WifiOff aria-hidden className="size-4" />
          {t("You are offline. Prices and stock may be out of date, and orders cannot be placed.")}
        </p>
      )}
      <main id="main" tabIndex={-1} className="page min-h-[70vh] flex-1 py-4 outline-none sm:py-6">
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
      <ConsentBar />
      <Footer />
      <BottomNav />
      <Toaster />
      <RouteEffects />
      {API_URL && !focused && (
        <Suspense fallback={null}>
          <Assistant />
        </Suspense>
      )}
    </div>
  );
}
