import { ShoppingCart } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useOnline } from "@/components/layout/Layout";
import { rememberOrder } from "@/components/order/access";
import { Totals } from "@/components/order/Totals";
import { ProductImage } from "@/components/product/ProductImage";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Alert, EmptyState, ErrorState, Loading, PageHeading, Skeleton } from "@/components/ui/Feedback";
import { Field, focusFirstError, SelectField, TextareaField } from "@/components/ui/Field";
import { track } from "@/lib/analytics";
import { asApiError, rpc, serverApi, type ApiError } from "@/lib/api";
import { toAddress, validateCheckout, type CheckoutDraft, type CheckoutErrors } from "@/lib/checkout";
import { countryName, formatMoney, t } from "@/lib/i18n";
import { invalidate, setQueryData, useQuery } from "@/lib/query";
import { fetchQuote, quoteKey } from "@/lib/quote";
import { useSeo } from "@/lib/seo";
import { read, uuid, write } from "@/lib/storage";
import { getSupabase, unwrap } from "@/lib/supabase";
import type { Order, PaymentMethod, Quote } from "@/lib/types";
import { useAuth } from "@/state/auth";
import { cart, clearCart, syncWithQuote, toOrderItems } from "@/state/cart";
import { useStorefront } from "@/state/storefront";
import { CouponForm, lineProblem } from "./Cart";
import type { SavedAddress } from "./account/Addresses";

const DRAFT = "rovado.checkout";
const EMPTY: CheckoutDraft = {
  email: "",
  phone: "",
  full_name: "",
  line1: "",
  line2: "",
  city: "",
  region: "",
  postal_code: "",
  country: "",
  method: null,
  payment: "",
  notes: "",
};
const METHODS: Record<PaymentMethod, [string, string]> = {
  demo: ["Demonstration order", "Try the checkout. Nothing is charged and nothing is sent."],
  card: ["Card", "You will enter your card on Stripe's secure page. We never see the number."],
  cod: ["Cash on delivery", "Pay the courier when your order arrives."],
};
export default function Checkout() {
  const navigate = useNavigate();
  const online = useOnline();
  const { user, status } = useAuth();
  const c = cart.use();
  const { data: store, error: storeError, refetch: reloadStore } = useStorefront();
  const [d, setDraft] = useState<CheckoutDraft>(() => ({
    ...EMPTY,
    ...(typeof window === "undefined" ? {} : read<Partial<CheckoutDraft>>(DRAFT, {}, "session")),
  }));
  const [errors, setErrors] = useState<CheckoutErrors>({});
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  /** One key per set of details: retrying after a lost connection returns the same order instead of a second one. */
  const attempt = useRef<{ print: string; key: string } | null>(null);
  const placed = useRef(false);
  useSeo({ title: t("Checkout"), noindex: true });

  const update = useCallback((patch: Partial<CheckoutDraft>) => setDraft((v) => ({ ...v, ...patch })), []);
  useEffect(() => {
    if (!placed.current) write(DRAFT, d, "session");
  }, [d]); // typed details survive a reload; the browser forgets them when the tab closes
  useEffect(() => {
    if (cart.get().items.length) track("checkout_start", { once: "checkout" });
  }, []);
  const countries = useMemo(() => store?.countries ?? [], [store]);
  useEffect(() => {
    if (!store) return;
    setDraft((v) => ({
      ...v,
      country: countries.some((x) => x.code === v.country)
        ? v.country
        : countries.length === 1
          ? countries[0]!.code
          : "",
      payment: store.payment_methods.includes(v.payment as PaymentMethod)
        ? v.payment
        : (store.payment_methods[0] ?? ""),
    }));
  }, [store, countries]);

  const userId = user?.id;
  const { data: addresses } = useQuery<SavedAddress[]>(userId ? `addresses:${userId}` : null, async () =>
    unwrap((await getSupabase()).from("addresses").select("*").order("is_default", { ascending: false })),
  );
  const fillFrom = useCallback(
    (a: SavedAddress) => {
      const code = countries.find((x) => x.code === a.country || countryName(x.code) === a.country)?.code;
      update({
        full_name: a.full_name,
        phone: a.phone ?? "",
        line1: a.address_line,
        line2: "",
        city: a.city,
        region: a.state ?? "",
        postal_code: a.postal_code,
        ...(code && { country: code }),
      });
      setErrors({});
    },
    [countries, update],
  );
  useEffect(() => {
    if (user?.email) setDraft((v) => (v.email ? v : { ...v, email: user.email! }));
  }, [user]);
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current || !addresses?.[0] || !countries.length) return;
    filled.current = true;
    if (!d.line1) fillFrom(addresses[0]);
  }, [addresses, countries, fillFrom, d.line1]);

  const rule = countries.find((x) => x.code === d.country);
  const args = {
    country: d.country || undefined,
    region: rule?.region_required ? d.region.trim() || undefined : undefined,
    method: d.method,
  };
  const {
    data: quote,
    error: quoteError,
    fetching,
    refetch,
  } = useQuery<Quote>(c.items.length ? quoteKey(c, args) : null, () => fetchQuote(c, args), {
    keepPrevious: true,
    staleMs: 15_000,
  });
  useEffect(() => {
    if (quote) syncWithQuote(quote);
  }, [quote]);

  if (storeError && !store) return <ErrorState error={storeError} retry={() => void reloadStore()} />;
  if (!store || status === "loading") return <Loading label={t("Loading checkout")} />;
  if (!c.items.length && !placed.current)
    return (
      <EmptyState
        level="h1"
        icon={ShoppingCart}
        title={t("Your cart is empty")}
        action={<ButtonLink to="/search">{t("Browse products")}</ButtonLink>}
      >
        {t("Add something before checking out.")}
      </EmptyState>
    );
  if (!store.guest_checkout && status === "guest")
    return (
      <EmptyState
        level="h1"
        icon={ShoppingCart}
        title={t("Sign in to check out")}
        action={
          <>
            <ButtonLink to="/login?next=/checkout">{t("Sign in")}</ButtonLink>
            <ButtonLink variant="secondary" to="/register?next=/checkout">
              {t("Create an account")}
            </ButtonLink>
          </>
        }
      >
        {t("Your cart will still be here.")}
      </EmptyState>
    );
  if (!store.payment_methods.length || !countries.length)
    return (
      <Alert tone="warn" title={t("Checkout is closed at the moment")}>
        {t("Your cart is saved on this device. Please come back later.")}
      </Alert>
    );

  const field = (name: keyof CheckoutDraft) => ({
    name,
    value: (d[name] ?? "") as string,
    error: errors[name],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      update({ [name]: e.target.value });
      if (errors[name]) setErrors((x) => ({ ...x, [name]: undefined }));
    },
  });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const problems = validateCheckout(d, countries);
    setErrors(problems);
    setFailure(null);
    if (Object.keys(problems).length) return focusFirstError(form.current);
    if (!quote || !quote.all_available || !quote.shipping_method) return focusFirstError(form.current);
    const body = {
      p_items: toOrderItems(c),
      p_contact: { email: d.email.trim(), phone: d.phone.trim() },
      p_address: toAddress(d),
      p_payment_method: d.payment,
      p_expected_total: quote.total,
      p_shipping_method: quote.shipping_method.id,
      p_coupon: c.coupon,
      p_notes: d.notes.trim() || null,
    };
    const print = JSON.stringify([
      body.p_items,
      body.p_contact,
      body.p_address,
      body.p_payment_method,
      body.p_shipping_method,
      body.p_coupon,
    ]);
    if (attempt.current?.print !== print) attempt.current = { print, key: uuid() };
    setBusy(true);
    try {
      const r = await rpc<{ order: Order; access_token: string }>("place_order", {
        ...body,
        p_idempotency_key: attempt.current.key,
      });
      track("purchase", { key: attempt.current.key });
      rememberOrder(r.order.ref, r.access_token);
      setQueryData(`order:${r.order.ref}`, r.order);
      placed.current = true;
      write(DRAFT, null, "session");
      invalidate("orders");
      invalidate("product:");
      invalidate("catalog:");
      invalidate("collection:");
      const next = `/order/${r.order.ref}#t=${r.access_token}`;
      if (d.payment === "card") {
        try {
          const { url } = await serverApi<{ url: string }>("/api/payments/session", {
            order_ref: r.order.ref,
            access_token: r.access_token,
          });
          clearCart();
          window.location.assign(url);
          return;
        } catch {
          /* the order exists and its page offers to pay again */
        }
      }
      navigate(next, { replace: true });
      clearCart();
    } catch (err) {
      const x = asApiError(err);
      track("checkout_failure");
      if (x.code === "CHECKOUT_INVALID" && x.details && typeof x.details === "object")
        setErrors(x.details as CheckoutErrors);
      if (["STOCK_CHANGED", "PRICE_CHANGED", "SHIPPING_CHANGED", "COUPON_INVALID"].includes(x.code)) {
        invalidate("quote:");
        void refetch();
      }
      if (x.code === "SHIPPING_CHANGED") update({ method: null });
      if (x.code === "PAYMENT_METHOD_UNAVAILABLE") {
        invalidate("storefront");
        void reloadStore();
      }
      if (x.code === "IDEMPOTENCY_CONFLICT") attempt.current = null;
      setFailure(x);
      setBusy(false);
      focusFirstError(form.current);
    }
  };
  const problems = quote?.lines.filter((l) => l.state !== "ok") ?? [];
  const options = quote?.shipping_options ?? [];
  const choice =
    "flex min-h-12 cursor-pointer items-start gap-3 rounded-control border border-control p-3.5 has-[:checked]:border-brand has-[:checked]:bg-brand-soft";
  return (
    <div className="space-y-5">
      <PageHeading title={t("Checkout")}>
        {status === "guest" && (
          <>
            {t("No account needed.")}{" "}
            <Link to="/login?next=/checkout" className="link">
              {t("Sign in")}
            </Link>{" "}
            {t("if you want this order in your account.")}
          </>
        )}
      </PageHeading>
      <form
        ref={form}
        noValidate
        onSubmit={submit}
        className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_23rem]"
      >
        <div className="space-y-5">
          {failure && (
            <Alert tone="danger" title={failure.message}>
              {failure.code === "OFFLINE" && (
                <p>
                  {t(
                    "Press the order button again when you are back online. You will not be charged or ordered twice.",
                  )}
                </p>
              )}
            </Alert>
          )}
          <section aria-labelledby="co-contact" className="panel space-y-4 p-5">
            <h2 id="co-contact" className="text-lg">
              {t("Contact")}
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                label={t("Email")}
                type="email"
                autoComplete="email"
                inputMode="email"
                required
                {...field("email")}
              />
              <Field
                label={t("Phone")}
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                required
                hint={t("Only used if there is a problem with delivery.")}
                {...field("phone")}
              />
            </div>
          </section>
          <section aria-labelledby="co-address" className="panel space-y-4 p-5">
            <h2 id="co-address" className="text-lg">
              {t("Delivery address")}
            </h2>
            {Boolean(addresses?.length) && (
              <div className="flex flex-wrap gap-2">
                {addresses!.map((a) => (
                  <Button key={a.id} variant="secondary" onClick={() => fillFrom(a)}>
                    {t("Use {place}", { place: `${a.address_line}, ${a.city}` })}
                  </Button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SelectField
                className="sm:col-span-2"
                label={t("Country")}
                autoComplete="country"
                required
                {...field("country")}
              >
                <option value="">{t("Choose a country")}</option>
                {countries.map((x) => (
                  <option key={x.code} value={x.code}>
                    {countryName(x.code)}
                  </option>
                ))}
              </SelectField>
              <Field
                className="sm:col-span-2"
                label={t("Full name")}
                autoComplete="name"
                required
                {...field("full_name")}
              />
              <Field
                className="sm:col-span-2"
                label={t("Street address")}
                autoComplete="address-line1"
                required
                {...field("line1")}
              />
              <Field
                className="sm:col-span-2"
                label={t("Apartment, suite or floor")}
                optional
                autoComplete="address-line2"
                {...field("line2")}
              />
              <Field label={t("Town or city")} autoComplete="address-level2" required {...field("city")} />
              <Field
                label={rule?.region_label ?? t("State / province / region")}
                optional={!rule?.region_required}
                autoComplete="address-level1"
                {...field("region")}
              />
              <Field
                label={t("Postal code")}
                optional={rule ? !rule.postal_required : false}
                autoComplete="postal-code"
                {...field("postal_code")}
              />
            </div>
          </section>
          <section aria-labelledby="co-delivery" className="panel space-y-3 p-5">
            <h2 id="co-delivery" className="text-lg">
              {t("Delivery")}
            </h2>
            {!d.country ? (
              <p className="text-muted">{t("Choose a country to see delivery options.")}</p>
            ) : options.length ? (
              <fieldset className="space-y-2">
                <legend className="sr-only">{t("Delivery option")}</legend>
                {options.map((o) => (
                  <label key={o.id} className={choice}>
                    <input
                      type="radio"
                      name="method"
                      className="mt-0.5 size-5 accent-[rgb(var(--brand))]"
                      checked={(quote?.shipping_method?.id ?? null) === o.id}
                      onChange={() => update({ method: o.id })}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">{o.name}</span>
                      {o.min_days !== null && (
                        <span className="block text-sm text-muted">
                          {o.max_days && o.max_days !== o.min_days
                            ? t("{a} to {b} business days", { a: o.min_days, b: o.max_days })
                            : t("About {a} business days", { a: o.min_days })}
                        </span>
                      )}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {o.price === 0 ? t("Free") : formatMoney(o.price, quote!.currency)}
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : quote && !fetching ? (
              <Alert tone="warn">{t("We do not deliver to that country yet.")}</Alert>
            ) : (
              <Skeleton className="h-14" />
            )}
          </section>
          <section aria-labelledby="co-pay" className="panel space-y-3 p-5">
            <h2 id="co-pay" className="text-lg">
              {t("Payment")}
            </h2>
            <fieldset className="space-y-2" aria-invalid={errors.payment ? true : undefined}>
              <legend className="sr-only">{t("Payment method")}</legend>
              {store.payment_methods.map((m) => (
                <label key={m} className={choice}>
                  <input
                    type="radio"
                    name="payment"
                    value={m}
                    checked={d.payment === m}
                    onChange={() => update({ payment: m })}
                    className="mt-0.5 size-5 accent-[rgb(var(--brand))]"
                  />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="font-semibold">{t(METHODS[m][0])}</span>
                    <span className="block text-sm text-muted">
                      {store.payment_mode === "demo" && m === "cod"
                        ? t("Demonstration only. Nothing is collected or delivered.")
                        : t(METHODS[m][1])}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
            {errors.payment && <p className="text-sm text-danger">{errors.payment}</p>}
            <p className="text-sm text-muted">
              {t(
                "The billing address is the same as the delivery address. A different one can be entered on the card page.",
              )}
            </p>
          </section>
          <section aria-label={t("Notes")} className="panel p-5">
            <TextareaField
              label={t("Delivery notes")}
              optional
              rows={2}
              maxLength={500}
              {...field("notes")}
              error={undefined}
            />
          </section>
        </div>
        <section aria-label={t("Review your order")} className="panel space-y-5 p-5 lg:sticky lg:top-20">
          <div className="flex items-center justify-between">
            <h2 className="text-lg">{t("Review your order")}</h2>
            <Link to="/cart" className="link inline-flex min-h-11 items-center text-sm">
              {t("Edit cart")}
            </Link>
          </div>
          <ul className="space-y-3">
            {c.items.map((i) => {
              const l = quote?.lines.find((x) => x.product_id === i.id);
              return (
                <li key={i.id} className="flex gap-3 text-sm">
                  <ProductImage
                    src={i.image}
                    alt=""
                    size={52}
                    className="size-13 h-[3.25rem] w-[3.25rem] rounded border border-line p-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 font-medium">{i.title}</p>
                    <p className="text-muted">{t("Quantity {n}", { n: i.qty })}</p>
                    {lineProblem(l) && <p className="font-medium text-danger">{lineProblem(l)}</p>}
                  </div>
                  <p className="tabular-nums">{formatMoney((l?.unit_price ?? i.price) * i.qty, quote?.currency)}</p>
                </li>
              );
            })}
          </ul>
          <CouponForm quote={quote} />
          {quoteError ? (
            <Alert tone="danger" title={t("We could not work out your total")}>
              <p>{quoteError.message}</p>
              <button
                type="button"
                className="min-h-11 font-semibold underline underline-offset-4"
                onClick={() => void refetch()}
              >
                {t("Try again")}
              </button>
            </Alert>
          ) : quote ? (
            <div aria-live="polite" aria-busy={fetching} className={fetching ? "opacity-60" : ""}>
              <Totals
                a={quote}
                coupon={quote.coupon?.valid ? quote.coupon.code : null}
                method={quote.shipping_method?.name}
                pending={!d.country}
                taxes={quote.taxes}
              />
            </div>
          ) : (
            <Skeleton className="h-32" />
          )}
          {problems.length > 0 && (
            <Alert tone="danger">
              {t("Some items need your attention before you can order.")}{" "}
              <Link to="/cart" className="link">
                {t("Go to cart")}
              </Link>
            </Alert>
          )}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            busy={busy}
            disabled={!online || fetching || Boolean(quoteError) || problems.length > 0}
          >
            {busy
              ? t("Placing your order")
              : d.payment === "card"
                ? t("Continue to payment")
                : d.payment === "demo"
                  ? t("Place demonstration order")
                  : t("Place order")}
          </Button>
          {!online && <p className="text-sm text-muted">{t("Connect to the internet to place your order.")}</p>}
          <p className="text-sm text-muted">
            {t("By ordering you accept the")}{" "}
            <Link to="/terms" className="link">
              {t("terms")}
            </Link>
            . {t("See how we use your details in the")}{" "}
            <Link to="/privacy" className="link">
              {t("privacy notice")}
            </Link>
            .
          </p>
        </section>
      </form>
    </div>
  );
}
