/**
 * English is the only language offered today. Interface text goes through `t`, so a complete translation can be
 * added by registering a message table here. Languages must not be listed for shoppers until every message exists.
 */
const messages: Record<string, Record<string, string>> = {};
export const locale = "en";

export function t(text: string, vars?: Record<string, string | number>): string {
  const message = messages[locale]?.[text] ?? text;
  return vars ? message.replace(/\{(\w+)\}/g, (m, k: string) => String(vars[k] ?? m)) : message;
}
const plurals = new Intl.PluralRules(locale);
export const tn = (n: number, one: string, other: string) =>
  t(plurals.select(n) === "one" ? one : other, { n: formatNumber(n) });

// Fixed to US number formatting so pages built ahead of time match what the browser renders.
const FORMAT = "en-US";
export const formatNumber = (n: number) => new Intl.NumberFormat(FORMAT).format(n);
export function formatMoney(amount: number, currency = "USD") {
  const { maximumFractionDigits = 2 } = new Intl.NumberFormat(FORMAT, {
    style: "currency",
    currency,
  }).resolvedOptions();
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(FORMAT, {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : maximumFractionDigits,
    maximumFractionDigits,
  }).format(amount);
}
/** Dates use the visitor's own locale and time zone, so call these only for data loaded in the browser. */
export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(iso));
export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
const regions = new Intl.DisplayNames([locale], { type: "region" });
export const countryName = (code: string) => {
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
};
