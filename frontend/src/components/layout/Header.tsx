import { GitCompareArrows, Heart, LayoutDashboard, LogOut, Moon, ShoppingCart, Sun, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { t } from "@/lib/i18n";
import { useAuth } from "@/state/auth";
import { cart, cartCount } from "@/state/cart";
import { compare, wishlist } from "@/state/lists";
import { useStorefront } from "@/state/storefront";
import { setTheme, useTheme } from "@/state/theme";
import { Search } from "./Search";

export function Logo({ onDark = false }: { onDark?: boolean }) {
  const img = (src: string, cls: string) => (
    <img src={src} alt="ROVADO" width={205} height={40} className={`h-[28px] w-auto sm:h-[32px] ${cls}`} />
  );
  return onDark ? (
    img("/logo-dark.webp", "")
  ) : (
    <>
      {img("/logo.webp", "dark:hidden")}
      {img("/logo-dark.webp", "hidden dark:block")}
    </>
  );
}
export function DemoBanner() {
  const { data } = useStorefront();
  if (data?.payment_mode !== "demo") return null;
  return (
    <section
      aria-label={t("Store notice")}
      className="bg-warn-soft px-3 py-2 text-center text-sm font-medium text-warn"
    >
      <p>{t("Demonstration store: orders are not real, nothing is charged and nothing is delivered.")}</p>
    </section>
  );
}
function Counted({ n, children }: { n: number; children: ReactNode }) {
  return (
    <span className="relative">
      {children}
      {n > 0 && (
        <span
          aria-hidden
          className="absolute -right-[10px] -top-2 min-w-[1.15rem] rounded-full bg-navy px-1 text-center text-[0.6875rem] font-bold leading-[1.15rem] text-white dark:bg-brand dark:text-brand-on"
        >
          {n > 99 ? "99+" : n}
        </span>
      )}
    </span>
  );
}
// Pixels, not text units: icons need not grow with enlarged text, and the bar must still fit a phone.
const icon = "size-[44px] shrink-0 place-items-center rounded-full hover:bg-ink/10";

export function Header() {
  const { data: store } = useStorefront();
  const auth = useAuth();
  const count = cartCount(cart.use());
  const saved = wishlist.use().length;
  const comparing = compare.use().ids.length;
  const theme = useTheme();
  const nav = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-11 items-center whitespace-nowrap border-b-2 px-1 text-sm font-semibold ${isActive ? "border-coral" : "border-transparent hover:border-control"}`;
  return (
    <>
      <header className="no-print border-b border-line bg-surface">
        <div className="page flex h-14 items-center gap-1 sm:h-16">
          <Link to="/" className="mr-auto flex min-h-11 items-center" aria-label={t("ROVADO home")}>
            <Logo />
          </Link>
          <nav aria-label={t("Main")} className="mr-4 hidden gap-6 md:flex">
            {store?.categories.map((c) => (
              <NavLink key={c.slug} to={`/category/${c.slug}`} className={nav}>
                {c.name}
              </NavLink>
            ))}
            <NavLink to="/deals" className={nav}>
              {t("Offers")}
            </NavLink>
            <NavLink to="/help" className={nav}>
              {t("Help")}
            </NavLink>
          </nav>
          <button
            type="button"
            className={`grid ${icon}`}
            aria-label={theme === "dark" ? t("Use light theme") : t("Use dark theme")}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <Sun aria-hidden className="size-5" /> : <Moon aria-hidden className="size-5" />}
          </button>
          {comparing > 0 && (
            <Link
              to="/compare"
              className={`hidden md:grid ${icon}`}
              aria-label={t("Compare, {n} products", { n: comparing })}
            >
              <Counted n={comparing}>
                <GitCompareArrows aria-hidden className="size-5" />
              </Counted>
            </Link>
          )}
          <Link to="/wishlist" className={`hidden md:grid ${icon}`} aria-label={t("Wishlist, {n} saved", { n: saved })}>
            <Counted n={saved}>
              <Heart aria-hidden className="size-5" />
            </Counted>
          </Link>
          {auth.isStaff && (
            <Link to="/admin" className={`grid ${icon}`} aria-label={t("Store admin")}>
              <LayoutDashboard aria-hidden className="size-5" />
            </Link>
          )}
          <Link
            to={auth.status === "user" ? "/account" : "/login"}
            className={`grid ${icon}`}
            aria-label={auth.status === "user" ? t("Your account") : t("Sign in")}
          >
            <UserRound aria-hidden className="size-5" />
          </Link>
          {auth.status === "user" && (
            <button
              type="button"
              className={`hidden md:grid ${icon}`}
              aria-label={t("Sign out")}
              onClick={() => void auth.signOut()}
            >
              <LogOut aria-hidden className="size-5" />
            </button>
          )}
          <Link to="/cart" className={`hidden md:grid ${icon}`} aria-label={t("Cart, {n} items", { n: count })}>
            <Counted n={count}>
              <ShoppingCart aria-hidden className="size-5" />
            </Counted>
          </Link>
        </div>
      </header>
      <div className="on-dark no-print sticky top-0 z-30 bg-brand-band">
        <div className="page py-2">
          <div className="mx-auto max-w-3xl">
            <Search />
          </div>
        </div>
      </div>
    </>
  );
}
