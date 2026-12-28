import { Link } from "react-router-dom";
import { t } from "@/lib/i18n";
import { useStorefront } from "@/state/storefront";
import { Logo } from "./Header";

const GROUPS: [string, [string, string][]][] = [
  [
    "Help",
    [
      ["Help centre", "/help"],
      ["Track an order", "/track"],
      ["Contact us", "/contact"],
      ["Delivery", "/shipping"],
      ["Returns and refunds", "/returns"],
      ["Payment", "/payments"],
      ["Warranty", "/warranty"],
    ],
  ],
  [
    "ROVADO",
    [
      ["About", "/about"],
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Cookies", "/cookies"],
      ["Accessibility", "/accessibility"],
    ],
  ],
];
export function Footer() {
  const { data: store } = useStorefront();
  const link = "inline-flex min-h-11 items-center text-white/85 hover:text-white hover:underline md:min-h-8";
  return (
    <footer className="on-dark no-print mt-12 bg-navy text-sm text-white">
      <div className="page grid grid-cols-1 gap-8 py-10 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-3">
          <Logo onDark />
          <p className="max-w-xs text-white/85">{t("Phones and laptops with clear specifications and prices.")}</p>
        </div>
        <nav aria-label={t("Shop")}>
          <h2 className="mb-1 text-base">{t("Shop")}</h2>
          <ul>
            {store?.categories.map((c) => (
              <li key={c.slug}>
                <Link className={link} to={`/category/${c.slug}`}>
                  {c.name}
                </Link>
              </li>
            ))}
            <li>
              <Link className={link} to="/deals">
                {t("Offers")}
              </Link>
            </li>
          </ul>
        </nav>
        {GROUPS.map(([title, links]) => (
          <nav key={title} aria-label={t(title)}>
            <h2 className="mb-1 text-base">{t(title)}</h2>
            <ul>
              {links.map(([label, to]) => (
                <li key={to}>
                  <Link className={link} to={to}>
                    {t(label)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/15">
        <p className="page py-5 text-white/85">
          {store?.legal_entity_name ? `© ${store.legal_entity_name}` : "© ROVADO"}
          {store?.postal_address && `, ${store.postal_address}`}
        </p>
      </div>
    </footer>
  );
}
