import {
  Boxes,
  ClipboardList,
  Gauge,
  Inbox,
  Menu,
  MessageSquareText,
  Percent,
  RotateCcw,
  ScrollText,
  Settings as Cog,
  ShieldCheck,
  Store,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Suspense, useState, type ComponentType } from "react";
import { Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { ReauthProvider } from "@/components/Reauth";
import { DemoBanner, Logo } from "@/components/layout/Header";
import { RouteEffects } from "@/components/layout/Layout";
import { ButtonLink, IconButton } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, Loading } from "@/components/ui/Feedback";
import { t } from "@/lib/i18n";
import { part } from "@/lib/part";
import type { Permission } from "@/lib/types";
import { Forbidden } from "@/pages/NotFound";
import { useAuth } from "@/state/auth";
import { Toaster } from "@/state/toast";

const from = (load: () => Promise<Record<string, ComponentType>>, name: string) =>
  part(async () => ({ default: (await load())[name]! }));
const orders = () => import("./Orders") as Promise<Record<string, ComponentType>>;
const products = () => import("./Products") as Promise<Record<string, ComponentType>>;
const queues = () => import("./Queues") as Promise<Record<string, ComponentType>>;
const settings = () => import("./Settings") as Promise<Record<string, ComponentType>>;
const PAGES: [
  path: string,
  label: string,
  icon: LucideIcon,
  need: Permission,
  page: ComponentType,
  detail?: ComponentType,
][] = [
  ["", "Overview", Gauge, "metrics.read", part(() => import("./Dashboard"))],
  ["orders", "Orders", ClipboardList, "orders.read", from(orders, "AdminOrders"), from(orders, "AdminOrderDetail")],
  ["products", "Products", Boxes, "catalog.write", from(products, "AdminProducts"), from(products, "ProductEditor")],
  ["returns", "Returns", RotateCcw, "orders.read", from(queues, "Returns")],
  ["support", "Support", Inbox, "support.manage", from(queues, "Support")],
  ["reviews", "Reviews", MessageSquareText, "reviews.moderate", from(queues, "ReviewQueue")],
  ["customers", "Customers and staff", Users, "customers.read", from(queues, "Customers")],
  ["promotions", "Offers", Percent, "promotions.manage", from(settings, "Promotions")],
  ["delivery", "Delivery and tax", Truck, "settings.manage", from(settings, "Delivery")],
  ["settings", "Store settings", Cog, "settings.manage", from(settings, "StoreSettings")],
  ["audit", "Activity log", ScrollText, "audit.read", from(queues, "Audit")],
];
/** The menu shows what this person may use. The database makes the real decision on every request. */
export default function Admin() {
  const { status, access, isStaff, can } = useAuth();
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  if (status === "loading") return <Loading className="page py-10" />;
  if (status === "guest") return <Navigate to={`/login?next=${encodeURIComponent(pathname)}`} replace />;
  if (!isStaff)
    return (
      <main className="page py-10">
        <Forbidden />
      </main>
    );
  if (access?.code_required) return <Navigate to={`/login?mfa=1&next=${encodeURIComponent(pathname)}`} replace />;
  if (access?.mfa_required)
    return (
      <main className="page py-10">
        <EmptyState
          level="h1"
          icon={ShieldCheck}
          title={t("Turn on two-step verification first")}
          action={<ButtonLink to="/account/security">{t("Set it up")}</ButtonLink>}
        >
          {t("This store asks all staff for a code from an authenticator app before they can open the staff area.")}
        </EmptyState>
      </main>
    );
  const allowed = PAGES.filter(([, , , need]) => can(need));
  const links = (
    <ul className="space-y-0.5">
      {allowed.map(([path, label, Icon]) => (
        <li key={path}>
          <NavLink
            end={path === ""}
            to={`/admin${path && `/${path}`}`}
            onClick={() => setMenu(false)}
            className={({ isActive }) =>
              `flex min-h-11 items-center gap-3 rounded-control px-3 text-sm font-semibold ${isActive ? "bg-[#15803d] text-white" : "hover:bg-white/10"}`
            }
          >
            <Icon aria-hidden className="size-5" />
            {t(label)}
          </NavLink>
        </li>
      ))}
      <li className="border-t border-white/20 pt-2">
        <NavLink
          to="/"
          className="flex min-h-11 items-center gap-3 rounded-control px-3 text-sm font-semibold hover:bg-white/10"
        >
          <Store aria-hidden className="size-5" />
          {t("View store")}
        </NavLink>
      </li>
    </ul>
  );
  const frame = "on-dark bg-navy text-white";
  return (
    <ReauthProvider>
      <a
        href="#main"
        className="absolute left-2 top-2 z-50 -translate-y-20 rounded-control bg-navy px-4 py-3 font-semibold text-white focus:translate-y-0"
      >
        {t("Skip to content")}
      </a>
      <DemoBanner />
      <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className={`${frame} no-print hidden p-3 lg:block`}>
          <div className="sticky top-3">
            <div className="mb-4 px-3 py-2">
              <Logo onDark />
            </div>
            <nav aria-label={t("Admin")}>{links}</nav>
          </div>
        </aside>
        <header className={`${frame} no-print flex items-center gap-2 px-2 py-1.5 lg:hidden`}>
          <IconButton label={t("Open menu")} onClick={() => setMenu(true)}>
            <Menu aria-hidden className="size-6" />
          </IconButton>
          <Logo onDark />
        </header>
        <main id="main" tabIndex={-1} className="min-w-0 p-3 outline-none sm:p-6">
          <div className="mx-auto max-w-6xl space-y-5">
            <Suspense fallback={<Loading />}>
              <Routes>
                {PAGES.map(([path, , , need, Page, Detail]) => [
                  <Route
                    key={path}
                    index={path === ""}
                    path={path || undefined}
                    element={
                      can(need) ? (
                        <Page />
                      ) : path === "" && allowed[0] ? (
                        <Navigate to={`/admin/${allowed[0][0]}`} replace />
                      ) : (
                        <Forbidden />
                      )
                    }
                  />,
                  Detail && (
                    <Route key={`${path}/:id`} path={`${path}/:id`} element={can(need) ? <Detail /> : <Forbidden />} />
                  ),
                ])}
                <Route path="users" element={<Navigate to="/admin/customers" replace />} />
                <Route path="*" element={<Navigate to="/admin" replace />} />
              </Routes>
            </Suspense>
          </div>
        </main>
      </div>
      <Dialog open={menu} onClose={() => setMenu(false)} title={t("Admin")} size="sm">
        <nav aria-label={t("Admin")} className={`${frame} -m-5 p-4`}>
          {links}
        </nav>
      </Dialog>
      <Toaster />
      <RouteEffects />
    </ReauthProvider>
  );
}
