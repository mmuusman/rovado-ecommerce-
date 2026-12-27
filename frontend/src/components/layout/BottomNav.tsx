import { Heart, House, LayoutGrid, Search, ShoppingCart, type LucideIcon } from "lucide-react";
import { NavLink } from "react-router-dom";
import { t } from "@/lib/i18n";
import { cart, cartCount } from "@/state/cart";
import { wishlist } from "@/state/lists";

export function BottomNav() {
  const count = cartCount(cart.use());
  const saved = wishlist.use().length;
  const items: [string, string, LucideIcon, number?][] = [
    ["/", t("Home"), House],
    ["/categories", t("Categories"), LayoutGrid],
    ["/search", t("Search"), Search],
    ["/wishlist", t("Wishlist"), Heart, saved],
    ["/cart", t("Cart"), ShoppingCart, count],
  ];
  return (
    <nav
      aria-label={t("Quick navigation")}
      data-bottom-nav
      className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-safe md:hidden"
    >
      <ul className="grid grid-cols-5">
        {items.map(([to, label, Icon, n]) => (
          <li key={to}>
            <NavLink
              to={to}
              end={to === "/"}
              aria-label={n ? `${label}, ${n}` : undefined}
              className={({ isActive }) =>
                `flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${isActive ? "text-brand-strong" : "text-muted"}`
              }
            >
              <span className="relative">
                <Icon aria-hidden className="size-6" />
                {Boolean(n) && (
                  <span className="absolute -right-2.5 -top-1 min-w-[1.1rem] rounded-full bg-navy px-1 text-center text-[0.6875rem] font-bold leading-[1.1rem] text-white dark:bg-brand dark:text-brand-on">
                    {n! > 99 ? "99+" : n}
                  </span>
                )}
              </span>
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
