import { useState, type FormEvent } from "react";
import { useReauth } from "@/components/Reauth";
import { Button } from "@/components/ui/Button";
import { Table } from "@/components/ui/Controls";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Alert, Badge, PageHeading } from "@/components/ui/Feedback";
import { Checkbox, Field, SelectField } from "@/components/ui/Field";
import { ApiError, asApiError, rpc } from "@/lib/api";
import { countryName, formatDateTime, formatMoney, t } from "@/lib/i18n";
import { invalidate, setQueryData, useQuery } from "@/lib/query";
import { useSeo } from "@/lib/seo";
import { getSupabase, unwrap } from "@/lib/supabase";
import { numberOr, orNull, Result, toLocalInput, useAct } from "./kit";

interface Promo {
  id: number;
  code: string;
  name: string;
  kind: "percent" | "fixed";
  value: number;
  min_subtotal: number;
  starts_at: string;
  ends_at: string | null;
  usage_limit: number | null;
  per_customer_limit: number | null;
  product_ids: number[] | null;
  is_public: boolean;
  is_active: boolean;
}
export function Promotions() {
  const [edit, setEdit] = useState<Partial<Promo> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAct();
  useSeo({ title: t("Offers"), noindex: true });
  const q = useQuery<Promo[]>("admin:promotions", async () =>
    unwrap((await getSupabase()).from("promotions").select("*").order("id", { ascending: false })),
  );
  const uses = useQuery<Record<number, number>>("admin:promotions:uses", async () => {
    const rows = await unwrap((await getSupabase()).from("coupon_redemptions").select("promotion_id"));
    return rows.reduce<Record<number, number>>(
      (m, r) => ({ ...m, [r.promotion_id as number]: (m[r.promotion_id as number] ?? 0) + 1 }),
      {},
    );
  });
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setError(null);
    try {
      const value = numberOr(v.value, t("Enter a value above 0."), { min: 0.01 })!;
      if (v.kind === "percent" && value > 100) throw new ApiError(t("A percentage cannot be above 100."), "INVALID");
      const starts = v.starts_at ? new Date(v.starts_at) : new Date(),
        ends = v.ends_at ? new Date(v.ends_at) : null;
      if (ends && ends <= starts) throw new ApiError(t("The end must be after the start."), "INVALID");
      const products = v
        .product_ids!.split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      if (products.some((n) => !Number.isInteger(n) || n < 1))
        throw new ApiError(t("Product numbers must be whole numbers separated by commas."), "INVALID");
      const row = {
        code: v.code!.trim().toUpperCase(),
        name: v.name!.trim(),
        kind: v.kind,
        value,
        min_subtotal: numberOr(v.min_subtotal, t("Enter a valid minimum spend."), { optional: true }) ?? 0,
        starts_at: starts.toISOString(),
        ends_at: ends?.toISOString() ?? null,
        usage_limit: numberOr(v.usage_limit, t("Enter a whole number of uses."), {
          optional: true,
          integer: true,
          min: 1,
        }),
        per_customer_limit: numberOr(v.per_customer_limit, t("Enter a whole number of uses."), {
          optional: true,
          integer: true,
          min: 1,
        }),
        product_ids: products.length ? products : null,
        is_public: Boolean(v.is_public),
        is_active: Boolean(v.is_active),
      };
      const ok = await run(async () => {
        const s = await getSupabase();
        await unwrap(edit?.id ? s.from("promotions").update(row).eq("id", edit.id) : s.from("promotions").insert(row));
        invalidate("admin:promotions");
        invalidate("offers");
        invalidate("collection:");
      }, t("Offer saved"));
      if (ok) setEdit(null);
    } catch (x) {
      setError(asApiError(x).message);
    }
  };
  const state = (p: Promo): [string, "ok" | "neutral" | "warn"] =>
    !p.is_active
      ? ["Off", "neutral"]
      : p.ends_at && new Date(p.ends_at) < new Date()
        ? ["Ended", "neutral"]
        : new Date(p.starts_at) > new Date()
          ? ["Scheduled", "warn"]
          : ["Running", "ok"];
  return (
    <>
      <PageHeading
        title={t("Offers")}
        actions={
          <Button
            onClick={() => {
              setError(null);
              setEdit({});
            }}
          >
            {t("Add offer")}
          </Button>
        }
      >
        {t("Every code is checked by the database when an order is placed.")}
      </PageHeading>
      <Result q={q}>
        {(items) => (
          <Table caption={t("Offers")} head={[t("Code"), t("Offer"), t("Runs"), t("Used"), t("State"), ""]}>
            {items.map((p) => {
              const [l, tone] = state(p);
              return (
                <tr key={p.id}>
                  <td className="font-semibold">{p.code}</td>
                  <td>
                    {p.name}
                    <br />
                    <span className="text-muted">
                      {p.kind === "percent" ? `${p.value}%` : formatMoney(p.value)}
                      {p.min_subtotal > 0 && `, ${t("from {n}", { n: formatMoney(p.min_subtotal) })}`}
                    </span>
                  </td>
                  <td>
                    {formatDateTime(p.starts_at)}
                    <br />
                    {p.ends_at ? formatDateTime(p.ends_at) : t("No end date")}
                  </td>
                  <td>
                    {uses.data?.[p.id] ?? 0}
                    {p.usage_limit && ` / ${p.usage_limit}`}
                  </td>
                  <td>
                    <Badge tone={tone}>{t(l)}</Badge>
                  </td>
                  <td>
                    <Button
                      variant="secondary"
                      aria-label={t("Edit {name}", { name: p.code })}
                      onClick={() => {
                        setError(null);
                        setEdit(p);
                      }}
                    >
                      {t("Edit")}
                    </Button>
                  </td>
                </tr>
              );
            })}
            {!items.length && (
              <tr>
                <td colSpan={6} className="text-center text-muted">
                  {t("No offers yet.")}
                </td>
              </tr>
            )}
          </Table>
        )}
      </Result>
      <Dialog open={edit !== null} onClose={() => setEdit(null)} title={edit?.id ? t("Edit offer") : t("Add offer")}>
        <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label={t("Code")}
            name="code"
            required
            pattern="[A-Za-z0-9_\-]{3,32}"
            hint={t("3 to 32 letters, numbers, - or _.")}
            defaultValue={edit?.code}
          />
          <Field label={t("Name shown to shoppers")} name="name" required minLength={3} defaultValue={edit?.name} />
          <SelectField label={t("Type")} name="kind" defaultValue={edit?.kind ?? "percent"}>
            <option value="percent">{t("Percentage off")}</option>
            <option value="fixed">{t("Amount off")}</option>
          </SelectField>
          <Field
            label={t("Value")}
            name="value"
            type="number"
            step="0.01"
            min="0.01"
            required
            defaultValue={edit?.value}
          />
          <Field
            label={t("Minimum spend")}
            name="min_subtotal"
            type="number"
            step="0.01"
            min="0"
            optional
            defaultValue={edit?.min_subtotal || ""}
          />
          <Field
            label={t("Product numbers")}
            name="product_ids"
            optional
            hint={t("Leave empty for all products.")}
            defaultValue={edit?.product_ids?.join(", ")}
          />
          <Field
            label={t("Starts")}
            name="starts_at"
            type="datetime-local"
            optional
            defaultValue={toLocalInput(edit?.starts_at)}
          />
          <Field
            label={t("Ends")}
            name="ends_at"
            type="datetime-local"
            optional
            defaultValue={toLocalInput(edit?.ends_at)}
          />
          <Field
            label={t("Total uses")}
            name="usage_limit"
            type="number"
            min="1"
            optional
            defaultValue={edit?.usage_limit ?? ""}
          />
          <Field
            label={t("Uses per customer")}
            name="per_customer_limit"
            type="number"
            min="1"
            optional
            defaultValue={edit?.id ? (edit.per_customer_limit ?? "") : 1}
          />
          <Checkbox label={t("On")} name="is_active" defaultChecked={edit?.is_active ?? true} />
          <Checkbox label={t("List on the offers page")} name="is_public" defaultChecked={edit?.is_public} />
          {error && (
            <Alert tone="danger" className="sm:col-span-2">
              {error}
            </Alert>
          )}
          <Button type="submit" busy={busy} className="sm:col-span-2">
            {t("Save offer")}
          </Button>
        </form>
      </Dialog>
    </>
  );
}

interface Zone {
  id: number;
  name: string;
  countries: string[];
  is_active: boolean;
}
interface Method {
  id: number;
  zone_id: number;
  name: string;
  price: number;
  free_over: number | null;
  min_days: number | null;
  max_days: number | null;
  is_active: boolean;
  is_verified: boolean;
}
interface Tax {
  id: number;
  country: string;
  region: string | null;
  name: string;
  rate_bps: number;
  applies_to_shipping: boolean;
  is_active: boolean;
  is_verified: boolean;
}
type Editing =
  { kind: "zone"; row: Partial<Zone> } | { kind: "method"; row: Partial<Method> } | { kind: "tax"; row: Partial<Tax> };
export function Delivery() {
  const [edit, setEdit] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAct();
  useSeo({ title: t("Delivery and tax"), noindex: true });
  const q = useQuery<{ zones: Zone[]; methods: Method[]; taxes: Tax[]; rules: string[] }>(
    "admin:delivery",
    async () => {
      const s = await getSupabase();
      const [zones, methods, taxes, rules] = await Promise.all([
        unwrap(s.from("shipping_zones").select("*").order("id")),
        unwrap(s.from("shipping_methods").select("*").order("id")),
        unwrap(s.from("tax_rules").select("*").order("id")),
        unwrap(s.from("country_rules").select("code").order("code")),
      ]);
      return { zones, methods, taxes, rules: rules.map((r) => r.code as string) };
    },
  );
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setError(null);
    try {
      const flags = { is_active: Boolean(v.is_active) };
      let table = "",
        row: object = {};
      if (edit!.kind === "zone") {
        const countries = [
          ...new Set(
            v
              .countries!.toUpperCase()
              .split(/[\s,]+/)
              .filter(Boolean),
          ),
        ];
        const bad = countries.find((c) => !/^[A-Z]{2}$/.test(c) || countryName(c) === c);
        if (!countries.length || bad)
          throw new ApiError(
            t("Use two-letter country codes such as US, PK. Check: {c}", { c: bad ?? "–" }),
            "INVALID",
          );
        table = "shipping_zones";
        row = { name: v.name!.trim(), countries, ...flags };
      }
      if (edit!.kind === "method") {
        const min = numberOr(v.min_days, t("Enter whole days."), { optional: true, integer: true }),
          max = numberOr(v.max_days, t("Enter whole days."), { optional: true, integer: true });
        if (min !== null && max !== null && max < min)
          throw new ApiError(t("The longest time must not be below the shortest."), "INVALID");
        table = "shipping_methods";
        row = {
          zone_id: Number(v.zone_id),
          name: v.name!.trim(),
          price: numberOr(v.price, t("Enter a price of 0 or more.")),
          free_over: numberOr(v.free_over, t("Enter a valid amount."), { optional: true }),
          min_days: min,
          max_days: max,
          is_verified: Boolean(v.is_verified),
          ...flags,
        };
      }
      if (edit!.kind === "tax") {
        const rate = numberOr(v.rate, t("Enter a rate between 0 and 50."))!;
        if (rate > 50) throw new ApiError(t("Enter a rate between 0 and 50."), "INVALID");
        table = "tax_rules";
        row = {
          country: v.country,
          region: orNull(v.region),
          name: v.name!.trim(),
          rate_bps: Math.round(rate * 100),
          applies_to_shipping: Boolean(v.applies_to_shipping),
          is_verified: Boolean(v.is_verified),
          ...flags,
        };
      }
      const id = edit!.row.id;
      const ok = await run(async () => {
        const s = await getSupabase();
        await unwrap(id ? s.from(table).update(row).eq("id", id) : s.from(table).insert(row));
        invalidate("admin:delivery");
        invalidate("storefront");
        invalidate("quote:");
      }, t("Saved"));
      if (ok) setEdit(null);
    } catch (x) {
      setError(asApiError(x).message);
    }
  };
  const open = (e: Editing) => {
    setError(null);
    setEdit(e);
  };
  const verified = (v: boolean) => <Badge tone={v ? "ok" : "warn"}>{v ? t("Verified") : t("Demo only")}</Badge>;
  return (
    <>
      <PageHeading title={t("Delivery and tax")}>
        {t("Only rules marked as verified are used when the store takes real orders.")}
      </PageHeading>
      <Result q={q}>
        {(d) => (
          <>
            <section aria-labelledby="zones" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 id="zones" className="text-lg">
                  {t("Delivery areas")}
                </h2>
                <Button variant="secondary" onClick={() => open({ kind: "zone", row: {} })}>
                  {t("Add area")}
                </Button>
              </div>
              <Table caption={t("Delivery areas")} head={[t("Name"), t("Countries"), t("State"), ""]}>
                {d.zones.map((z) => (
                  <tr key={z.id}>
                    <td>{z.name}</td>
                    <td>{z.countries.map(countryName).join(", ")}</td>
                    <td>
                      <Badge tone={z.is_active ? "ok" : "neutral"}>{z.is_active ? t("On") : t("Off")}</Badge>
                    </td>
                    <td>
                      <Button
                        variant="secondary"
                        aria-label={t("Edit {name}", { name: z.name })}
                        onClick={() => open({ kind: "zone", row: z })}
                      >
                        {t("Edit")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            </section>
            <section aria-labelledby="methods" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 id="methods" className="text-lg">
                  {t("Delivery options")}
                </h2>
                <Button
                  variant="secondary"
                  disabled={!d.zones.length}
                  onClick={() => open({ kind: "method", row: {} })}
                >
                  {t("Add option")}
                </Button>
              </div>
              <Table caption={t("Delivery options")} head={[t("Name"), t("Area"), t("Price"), t("State"), ""]}>
                {d.methods.map((m) => (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td>{d.zones.find((z) => z.id === m.zone_id)?.name}</td>
                    <td>
                      {formatMoney(m.price)}
                      {m.free_over !== null && `, ${t("free from {n}", { n: formatMoney(m.free_over) })}`}
                    </td>
                    <td className="space-x-1">
                      {!m.is_active && <Badge>{t("Off")}</Badge>}
                      {verified(m.is_verified)}
                    </td>
                    <td>
                      <Button
                        variant="secondary"
                        aria-label={t("Edit {name}", { name: m.name })}
                        onClick={() => open({ kind: "method", row: m })}
                      >
                        {t("Edit")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            </section>
            <section aria-labelledby="taxes" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 id="taxes" className="text-lg">
                  {t("Tax rules")}
                </h2>
                <Button variant="secondary" onClick={() => open({ kind: "tax", row: {} })}>
                  {t("Add tax rule")}
                </Button>
              </div>
              <p className="text-sm text-muted">
                {t("Add a rule only when a tax adviser has confirmed you must collect it.")}
              </p>
              {d.taxes.length ? (
                <Table caption={t("Tax rules")} head={[t("Name"), t("Where"), t("Rate"), t("State"), ""]}>
                  {d.taxes.map((x) => (
                    <tr key={x.id}>
                      <td>{x.name}</td>
                      <td>{[x.region, countryName(x.country)].filter(Boolean).join(", ")}</td>
                      <td>{x.rate_bps / 100}%</td>
                      <td className="space-x-1">
                        {!x.is_active && <Badge>{t("Off")}</Badge>}
                        {verified(x.is_verified)}
                      </td>
                      <td>
                        <Button
                          variant="secondary"
                          aria-label={t("Edit {name}", { name: x.name })}
                          onClick={() => open({ kind: "tax", row: x })}
                        >
                          {t("Edit")}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <p className="panel p-4 text-sm">{t("No tax is added to orders.")}</p>
              )}
            </section>
            <Dialog
              open={edit !== null}
              onClose={() => setEdit(null)}
              title={
                { zone: t("Delivery area"), method: t("Delivery option"), tax: t("Tax rule") }[edit?.kind ?? "zone"]
              }
            >
              {edit && (
                <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field
                    className="sm:col-span-2"
                    label={t("Name")}
                    name="name"
                    required
                    defaultValue={edit.row.name}
                  />
                  {edit.kind === "zone" && (
                    <Field
                      className="sm:col-span-2"
                      label={t("Country codes")}
                      name="countries"
                      required
                      hint={t("Two letters each, separated by commas. Postal rules exist for: {l}.", {
                        l: d.rules.join(", "),
                      })}
                      defaultValue={edit.row.countries?.join(", ")}
                    />
                  )}
                  {edit.kind === "method" && (
                    <>
                      <SelectField label={t("Area")} name="zone_id" defaultValue={edit.row.zone_id}>
                        {d.zones.map((z) => (
                          <option key={z.id} value={z.id}>
                            {z.name}
                          </option>
                        ))}
                      </SelectField>
                      <Field
                        label={t("Price")}
                        name="price"
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        defaultValue={edit.row.price}
                      />
                      <Field
                        label={t("Free from")}
                        name="free_over"
                        type="number"
                        min="0"
                        step="0.01"
                        optional
                        defaultValue={edit.row.free_over ?? ""}
                      />
                      <span className="hidden sm:block" />
                      <Field
                        label={t("Shortest time in business days")}
                        name="min_days"
                        type="number"
                        min="0"
                        optional
                        defaultValue={edit.row.min_days ?? ""}
                      />
                      <Field
                        label={t("Longest time in business days")}
                        name="max_days"
                        type="number"
                        min="0"
                        optional
                        defaultValue={edit.row.max_days ?? ""}
                      />
                      <Checkbox
                        label={t("Verified with the courier")}
                        name="is_verified"
                        defaultChecked={edit.row.is_verified}
                      />
                    </>
                  )}
                  {edit.kind === "tax" && (
                    <>
                      <SelectField label={t("Country")} name="country" defaultValue={edit.row.country}>
                        {d.rules.map((c) => (
                          <option key={c} value={c}>
                            {countryName(c)}
                          </option>
                        ))}
                      </SelectField>
                      <Field label={t("State or region")} name="region" optional defaultValue={edit.row.region ?? ""} />
                      <Field
                        label={t("Rate in percent")}
                        name="rate"
                        type="number"
                        min="0"
                        max="50"
                        step="0.01"
                        required
                        defaultValue={edit.row.rate_bps === undefined ? "" : edit.row.rate_bps / 100}
                      />
                      <Checkbox
                        label={t("Also applies to delivery")}
                        name="applies_to_shipping"
                        defaultChecked={edit.row.applies_to_shipping}
                      />
                      <Checkbox
                        label={t("Confirmed by a tax adviser")}
                        name="is_verified"
                        defaultChecked={edit.row.is_verified}
                      />
                    </>
                  )}
                  <Checkbox label={t("On")} name="is_active" defaultChecked={edit.row.is_active ?? true} />
                  {error && (
                    <Alert tone="danger" className="sm:col-span-2">
                      {error}
                    </Alert>
                  )}
                  <Button type="submit" busy={busy} className="sm:col-span-2">
                    {t("Save")}
                  </Button>
                </form>
              )}
            </Dialog>
          </>
        )}
      </Result>
    </>
  );
}

type S = Record<string, unknown> & { payment_mode: "demo" | "live"; go_live_blockers: string[] };
const TEXT: [string, string, string?][] = [
  ["legal_entity_name", "Legal business name"],
  ["postal_address", "Postal address"],
  ["support_email", "Support email", "email"],
  ["support_phone", "Support phone", "tel"],
  ["support_hours", "Support hours"],
];
const CONFIRM: [string, string][] = [
  ["policies_confirmed", "The policy pages match how the business operates"],
  ["catalog_confirmed", "Products, prices, stock and photos are real and licensed"],
  ["tax_configuration_confirmed", "The tax rules are correct"],
  ["payment_webhook_confirmed", "The payment provider's webhook has been tested"],
  [
    "order_emails_confirmed",
    "Order emails have been tested and arrive (optional; customers are then told to expect them)",
  ],
];
export function StoreSettings() {
  const guard = useReauth();
  const { busy, run } = useAct();
  const [ask, setAsk] = useState(false);
  useSeo({ title: t("Store settings"), noindex: true });
  const q = useQuery<S>("admin:settings", () => rpc("admin_settings"));
  const save = (changes: object, done: string) =>
    run(async () => {
      setQueryData("admin:settings", await guard(() => rpc("admin_update_settings", { p_changes: changes })));
      invalidate("storefront");
    }, done);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const num = (k: string) => (v[k]?.trim() ? Number(v[k]) : null);
    void save(
      {
        ...Object.fromEntries(TEXT.map(([k]) => [k, orNull(v[k])])),
        ...Object.fromEntries(
          [
            ...CONFIRM.map(([k]) => k),
            "cod_enabled",
            "card_enabled",
            "guest_checkout_enabled",
            "require_staff_mfa",
          ].map((k) => [k, Boolean(v[k])]),
        ),
        return_window_days: num("return_window_days"),
        max_qty_per_line: num("max_qty_per_line"),
        reservation_minutes: num("reservation_minutes"),
      },
      t("Settings saved"),
    );
  };
  return (
    <>
      <PageHeading title={t("Store settings")} />
      <Result q={q}>
        {(s) => {
          const str = (k: string) => (s[k] ?? "") as string;
          const on = (k: string) => Boolean(s[k]);
          const live = s.payment_mode === "live";
          return (
            <form key={String(s.updated_at)} onSubmit={submit} className="space-y-5">
              <section aria-labelledby="mode" className="panel space-y-3 p-5">
                <h2 id="mode" className="flex items-center gap-2 text-lg">
                  {t("Mode")}
                  <Badge tone={live ? "ok" : "warn"}>{live ? t("Taking real orders") : t("Demonstration")}</Badge>
                </h2>
                {s.go_live_blockers.length > 0 ? (
                  <>
                    <p>{t("Before the store can take real orders:")}</p>
                    <ul className="list-disc space-y-1 pl-5 text-sm">
                      {s.go_live_blockers.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  !live && <p>{t("Everything needed is in place.")}</p>
                )}
                <Button
                  variant={live ? "danger" : "secondary"}
                  disabled={!live && s.go_live_blockers.length > 0}
                  onClick={() => setAsk(true)}
                >
                  {live ? t("Return to demonstration mode") : t("Start taking real orders")}
                </Button>
              </section>
              <section aria-labelledby="biz" className="panel grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                <h2 id="biz" className="text-lg sm:col-span-2">
                  {t("Business details")}
                </h2>
                {TEXT.map(([k, l, type]) => (
                  <Field key={k} label={t(l)} name={k} type={type ?? "text"} optional defaultValue={str(k)} />
                ))}
              </section>
              <section aria-labelledby="rules" className="panel grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
                <h2 id="rules" className="text-lg sm:col-span-3">
                  {t("Order rules")}
                </h2>
                <Field
                  label={t("Return window in days")}
                  name="return_window_days"
                  type="number"
                  min="0"
                  max="365"
                  optional
                  defaultValue={str("return_window_days")}
                />
                <Field
                  label={t("Most of one item per order")}
                  name="max_qty_per_line"
                  type="number"
                  min="1"
                  max="100"
                  required
                  defaultValue={str("max_qty_per_line")}
                />
                <Field
                  label={t("Minutes to hold unpaid items")}
                  name="reservation_minutes"
                  type="number"
                  min="5"
                  max="1440"
                  required
                  defaultValue={str("reservation_minutes")}
                  hint={t("At least 35 is needed for card payments.")}
                />
                <Checkbox
                  label={t("Allow checkout without an account")}
                  name="guest_checkout_enabled"
                  defaultChecked={on("guest_checkout_enabled")}
                />
                <Checkbox label={t("Cash on delivery")} name="cod_enabled" defaultChecked={on("cod_enabled")} />
                <Checkbox label={t("Card payment")} name="card_enabled" defaultChecked={on("card_enabled")} />
              </section>
              <section aria-labelledby="ok" className="panel p-5">
                <h2 id="ok" className="text-lg">
                  {t("Confirmations")}
                </h2>
                <p className="mb-2 text-sm text-muted">
                  {t("Tick these only after checking. They unlock real orders.")}
                </p>
                {CONFIRM.map(([k, l]) => (
                  <Checkbox key={k} label={t(l)} name={k} defaultChecked={on(k)} />
                ))}
                <Checkbox
                  label={t("Require two-step verification for staff")}
                  name="require_staff_mfa"
                  defaultChecked={on("require_staff_mfa")}
                />
              </section>
              <Button type="submit" size="lg" busy={busy}>
                {t("Save settings")}
              </Button>
            </form>
          );
        }}
      </Result>
      <ConfirmDialog
        open={ask}
        onClose={() => setAsk(false)}
        title={q.data?.payment_mode === "live" ? t("Return to demonstration mode?") : t("Start taking real orders?")}
        body={
          q.data?.payment_mode === "live"
            ? t("New orders will be demonstrations. Existing orders are not affected.")
            : t("Customers will be charged and will expect delivery.")
        }
        confirm={t("Continue")}
        onConfirm={async () => {
          const to = q.data?.payment_mode === "live" ? "demo" : "live";
          setAsk(false);
          await save({ payment_mode: to }, t("Mode changed"));
        }}
      />
    </>
  );
}
