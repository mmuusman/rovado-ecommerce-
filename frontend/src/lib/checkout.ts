import { t } from "./i18n";
import type { Address, Country } from "./types";

export interface CheckoutDraft {
  email: string;
  phone: string;
  full_name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postal_code: string;
  country: string;
  method: number | null;
  payment: string;
  notes: string;
}
export type CheckoutErrors = Partial<Record<keyof CheckoutDraft, string>>;

/** Mirrors the database's rules to give quick feedback. The database checks everything again. */
export function validateCheckout(d: CheckoutDraft, countries: Country[]): CheckoutErrors {
  const e: CheckoutErrors = {};
  const rule = countries.find((c) => c.code === d.country);
  const digits = d.phone.replace(/\D/g, "").length;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) e.email = t("Enter a valid email address.");
  if (digits < 7 || digits > 15) e.phone = t("Enter a phone number with 7 to 15 digits.");
  if (d.full_name.trim().length < 2) e.full_name = t("Enter the recipient's full name.");
  if (d.line1.trim().length < 3) e.line1 = t("Enter a street address.");
  if (d.city.trim().length < 2) e.city = t("Enter a town or city.");
  if (!rule) e.country = t("Choose a country we deliver to.");
  const postal = d.postal_code.trim();
  if (rule?.postal_required && !postal) e.postal_code = t("Enter a postal code.");
  else if (postal && rule?.postal_pattern && !new RegExp(rule.postal_pattern).test(postal))
    e.postal_code = rule.postal_example
      ? t("Enter a valid postal code, for example {x}.", { x: rule.postal_example })
      : t("Enter a valid postal code.");
  if (rule?.region_required && !d.region.trim())
    e.region = t("Enter a {name}.", { name: rule.region_label.toLowerCase() });
  if (!d.payment) e.payment = t("Choose how you want to pay.");
  return e;
}
export const toAddress = (d: CheckoutDraft): Omit<Address, "phone"> => ({
  full_name: d.full_name.trim(),
  line1: d.line1.trim(),
  line2: d.line2.trim(),
  city: d.city.trim(),
  region: d.region.trim(),
  postal_code: d.postal_code.trim(),
  country: d.country,
});
