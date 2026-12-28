import { type FormEvent, type ReactNode, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Accordion } from "@/components/ui/Controls";
import { Alert, Breadcrumbs, PageHeading } from "@/components/ui/Feedback";
import { Field, SelectField, TextareaField } from "@/components/ui/Field";
import { consent, setConsent } from "@/lib/analytics";
import { asApiError, rpc } from "@/lib/api";
import { countryName, formatMoney } from "@/lib/i18n";
import { breadcrumbLd, useSeo } from "@/lib/seo";
import type { Storefront } from "@/lib/types";
import { useAuth } from "@/state/auth";
import { useStorefront } from "@/state/storefront";

/** Legal and policy text stays marked as a draft, and out of search engines, until an administrator confirms it. */
function Page({
  title,
  path,
  description,
  intro,
  policy,
  children,
}: {
  title: string;
  path: string;
  description: string;
  intro?: ReactNode;
  policy?: boolean;
  children: ReactNode;
}) {
  const { data: store } = useStorefront();
  const draft = Boolean(policy && !store?.policies_confirmed);
  const crumbs = [
    { name: "Home", path: "/" },
    { name: title, path },
  ];
  useSeo({ title, description, path, noindex: draft, jsonLd: draft ? undefined : [breadcrumbLd(crumbs)] });
  return (
    <div className="space-y-4">
      <Breadcrumbs items={crumbs} />
      <PageHeading title={title}>{intro}</PageHeading>
      {draft && (
        <Alert tone="warn" title="Draft policy">
          The store operator has not confirmed this page yet. It describes how the site works today and is not a legal
          commitment.
        </Alert>
      )}
      <div className="panel prose-page !max-w-none p-5 sm:p-8 [&>*]:max-w-prose">{children}</div>
    </div>
  );
}
const Pending = ({ what }: { what: string }) => (
  <em>{what} will be published here before the store takes real orders.</em>
);
const supportLine = (s: Storefront | undefined) =>
  s?.support_email ? (
    <>
      Email{" "}
      <a className="link" href={`mailto:${s.support_email}`}>
        {s.support_email}
      </a>
      {s.support_phone && (
        <>
          {" "}
          or call{" "}
          <a className="link" href={`tel:${s.support_phone}`}>
            {s.support_phone}
          </a>
        </>
      )}
      .{s.support_hours && ` ${s.support_hours}.`}
    </>
  ) : (
    <>
      Use the{" "}
      <Link className="link" to="/contact">
        contact form
      </Link>
      .
    </>
  );

export function About() {
  const { data: s } = useStorefront();
  return (
    <Page
      title="About ROVADO"
      path="/about"
      description="What ROVADO sells and how the store works."
      intro="An online store for phones and laptops."
    >
      <p>
        Choosing a phone or laptop is easier when the facts are easy to find. We show the processor, memory, storage and
        screen before anything else, and let you compare products side by side.
      </p>
      <h2>What you can rely on</h2>
      <ul>
        <li>The price and stock you see come from our live records and are checked again when you order.</li>
        <li>A “was” price appears only if we really charged it.</li>
        <li>
          Reviews come from customer accounts and are checked before they appear. Reviews from people who bought the
          product here are marked.
        </li>
        <li>We never see or store your card number.</li>
      </ul>
      <h2>Who runs the store</h2>
      <p>
        {s?.legal_entity_name ? (
          <>
            {s.legal_entity_name}
            {s.postal_address && `, ${s.postal_address}`}.
          </>
        ) : (
          <Pending what="The business name and address" />
        )}
      </p>
    </Page>
  );
}
export function Shipping() {
  const { data: s } = useStorefront();
  return (
    <Page
      policy
      title="Delivery"
      path="/shipping"
      description="Where ROVADO delivers and what delivery costs."
      intro="Costs come from the same rules the checkout uses."
    >
      <h2>Where we deliver and what it costs</h2>
      {s?.shipping.length ? (
        <ul>
          {s.shipping.map((m) => (
            <li key={m.zone + m.name}>
              <strong>{m.name}</strong> to {m.countries.map(countryName).join(", ")}:{" "}
              {m.price === 0 ? "free" : formatMoney(m.price, s.currency)}
              {m.free_over !== null && `, free from ${formatMoney(m.free_over, s.currency)}`}.{" "}
              {m.min_days !== null
                ? `Usually ${m.min_days}${m.max_days && m.max_days !== m.min_days ? ` to ${m.max_days}` : ""} business days.`
                : "We do not give a delivery estimate for this option yet."}
            </li>
          ))}
        </ul>
      ) : (
        <p>Delivery is not available at the moment.</p>
      )}
      {s?.payment_mode === "demo" && (
        <p>These are demonstration rates. Nothing is delivered while the store is in demonstration mode.</p>
      )}
      <h2>Following your order</h2>
      <p>
        Your order page shows each step as it happens, and the tracking number once the courier has it. You can also{" "}
        <Link className="link" to="/track">
          track an order
        </Link>{" "}
        with its number and your email.
      </p>
      <h2>If delivery fails</h2>
      <p>
        If the courier cannot deliver, contact us with your order number. We will confirm the address and tell you the
        next step.
      </p>
      <h2>Duties and taxes</h2>
      <p>
        Any tax we collect is listed before you order. Import duties, if your country charges them, are decided by its
        customs office and are not included.
      </p>
    </Page>
  );
}
export function Returns() {
  const { data: s } = useStorefront();
  return (
    <Page
      policy
      title="Returns and refunds"
      path="/returns"
      description="How to request a return and when refunds are made."
      intro="Requests start from your order page."
    >
      <h2>When you can ask</h2>
      <p>
        {s?.return_window_days ? (
          `You can request a return within ${s.return_window_days} days of delivery.`
        ) : (
          <Pending what="The return period" />
        )}{" "}
        Your legal rights as a consumer are not affected by anything on this page.
      </p>
      <h2>How it works</h2>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>Open your order and choose “Request a return”.</li>
        <li>
          We review the request and reply on the same page. Please do not send anything back before it is approved.
        </li>
        <li>Once the item arrives and has been checked, we record the refund.</li>
      </ol>
      <h2>Refunds</h2>
      <p>
        Refunds go back to the way you paid. Your order page shows a refund as complete only after the payment provider
        confirms it. Your bank then decides how soon the money appears.
      </p>
      <h2>Cancelling</h2>
      <p>
        You can cancel an unpaid order yourself until it ships. For a paid order, contact us and we will refund it if it
        has not shipped.
      </p>
      <h2>Questions</h2>
      <p>{supportLine(s)}</p>
    </Page>
  );
}
export function Warranty() {
  const { data: s } = useStorefront();
  return (
    <Page policy title="Warranty" path="/warranty" description="Warranty information for products sold by ROVADO.">
      <p>
        Warranty length and cover differ by manufacturer, model and country.{" "}
        <Pending what="Confirmed warranty terms for each product" />
      </p>
      <h2>If something goes wrong</h2>
      <p>Contact us with your order number, the model and a short description of the fault. {supportLine(s)}</p>
      <p>Your legal rights as a consumer apply in addition to any manufacturer warranty.</p>
    </Page>
  );
}
export function Payments() {
  const { data: s } = useStorefront();
  const names = {
    demo: "Demonstration order: no money changes hands.",
    card: "Card: entered on a secure page run by Stripe, our payment provider. We receive confirmation of the payment, never the card number.",
    cod:
      s?.payment_mode === "demo"
        ? "Cash on delivery: demonstration only, nothing is collected."
        : "Cash on delivery: pay the courier when your order arrives.",
  };
  return (
    <Page title="Payment" path="/payments" description="Ways to pay at ROVADO and how payments are protected.">
      <h2>Ways to pay today</h2>
      {s?.payment_methods.length ? (
        <ul>
          {s.payment_methods.map((m) => (
            <li key={m}>{names[m]}</li>
          ))}
        </ul>
      ) : (
        <p>No payment method is available at the moment.</p>
      )}
      <h2>Currency</h2>
      <p>
        Prices are in {s?.currency ?? "USD"}. If your card uses another currency, your bank sets the exchange rate and
        any fee.
      </p>
      <h2>If a payment fails</h2>
      <p>
        You are not charged for the order, and the items go back on sale after a short time. You can try again from your
        order page while the items are held.
      </p>
      <h2>If you press pay twice</h2>
      <p>
        Each order has a single payment page, and a repeated request returns the same order. If you ever see two
        charges, contact us and we will put it right.
      </p>
    </Page>
  );
}
export function PrivacyPolicy() {
  const { data: s } = useStorefront();
  return (
    <Page
      policy
      title="Privacy"
      path="/privacy"
      description="What personal data ROVADO collects, why, and the choices you have."
      intro="What we collect, why, and what you can do about it."
    >
      <h2>Who is responsible</h2>
      <p>
        {s?.legal_entity_name ? (
          `${s.legal_entity_name}${s.postal_address ? `, ${s.postal_address}` : ""}.`
        ) : (
          <Pending what="The name and address of the business responsible for your data" />
        )}{" "}
        {supportLine(s)}
      </p>
      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Orders:</strong> name, email, phone, delivery address and what you bought, so we can deliver and
          support your order.
        </li>
        <li>
          <strong>Accounts:</strong> email, a protected form of your password, and anything you add to your profile.
        </li>
        <li>
          <strong>Messages:</strong> what you send through the contact form.
        </li>
        <li>
          <strong>Shopping steps:</strong> only if you agree, anonymous counts such as product views.
        </li>
        <li>
          <strong>Protection:</strong> a scrambled form of your network address, kept briefly to limit abuse.
        </li>
      </ul>
      <h2>Who else handles it</h2>
      <ul>
        <li>Supabase stores our database and accounts.</li>
        <li>Vercel delivers the website.</li>
        <li>Stripe handles card payments, when card payment is on.</li>
        <li>Resend delivers our order emails, when they are on.</li>
        <li>
          Google processes questions you type to the shopping assistant, when it is on. Do not include personal details.
        </li>
        <li>Product photos may load from the websites that host them, which then see your network address.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>
        <Pending what="Confirmed retention periods" />
      </p>
      <h2>Your choices</h2>
      <p>
        From{" "}
        <Link className="link" to="/account/privacy">
          your account
        </Link>{" "}
        you can download your data, ask for your account to be deleted, and change the anonymous counting choice.
        Without an account,{" "}
        <Link className="link" to="/contact">
          contact us
        </Link>
        .
      </p>
    </Page>
  );
}
export function Terms() {
  const { data: s } = useStorefront();
  return (
    <Page policy title="Terms" path="/terms" description="The terms for buying from ROVADO.">
      <h2>Who you are buying from</h2>
      <p>
        {s?.legal_entity_name ? (
          `${s.legal_entity_name}${s.postal_address ? `, ${s.postal_address}` : ""}.`
        ) : (
          <Pending what="The seller's legal name and address" />
        )}
      </p>
      {s?.payment_mode === "demo" && (
        <>
          <h2>Demonstration mode</h2>
          <p>
            The store is a demonstration. An order placed now is a test: it creates no contract, takes no payment and
            leads to no delivery.
          </p>
        </>
      )}
      <h2>Ordering</h2>
      <p>
        We check price and stock when you order, and show the full total before you confirm. If something changed, we
        ask you to review it first.
      </p>
      <h2>Prices and tax</h2>
      <p>
        Prices are in {s?.currency ?? "USD"}. Delivery and any tax we collect are listed separately before you order.
      </p>
      <h2>Delivery, returns and warranty</h2>
      <p>
        See{" "}
        <Link className="link" to="/shipping">
          delivery
        </Link>
        ,{" "}
        <Link className="link" to="/returns">
          returns and refunds
        </Link>{" "}
        and{" "}
        <Link className="link" to="/warranty">
          warranty
        </Link>
        .
      </p>
      <h2>Reviews</h2>
      <p>
        Write honestly about products you have used. We do not publish reviews that are abusive, unlawful or unrelated
        to the product.
      </p>
      <h2>Governing law</h2>
      <p>
        <Pending what="The governing law and dispute process" />
      </p>
    </Page>
  );
}
export function Cookies() {
  const choice = consent.use();
  return (
    <Page
      title="Cookies and storage"
      path="/cookies"
      description="What ROVADO keeps in your browser and how to control it."
      intro="We do not use advertising or tracking cookies."
    >
      <h2>Needed for the shop to work</h2>
      <ul>
        <li>Your cart, wishlist, comparison list, recent products and recent searches.</li>
        <li>Your sign-in, if you have an account.</li>
        <li>Checkout details you are typing, until you close the tab.</li>
        <li>Your theme and privacy choices.</li>
      </ul>
      <h2>Only if you agree</h2>
      <p>A random number that lets us count shopping steps without knowing who you are.</p>
      <p>
        Your current choice:{" "}
        <strong>{choice === "granted" ? "allowed" : choice === "denied" ? "not allowed" : "not made yet"}</strong>.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" disabled={choice === "denied"} onClick={() => setConsent("denied")}>
          Do not allow
        </Button>
        <Button variant="secondary" disabled={choice === "granted"} onClick={() => setConsent("granted")}>
          Allow
        </Button>
      </div>
      <h2>Clearing it</h2>
      <p>
        All of this lives in your browser. Clearing site data for ROVADO removes it, including your cart if you are not
        signed in.
      </p>
    </Page>
  );
}
export function Accessibility() {
  const { data: s } = useStorefront();
  return (
    <Page
      title="Accessibility"
      path="/accessibility"
      description="How ROVADO works towards an accessible store and how to report a problem."
    >
      <p>
        We want everyone to be able to shop here. We design towards the Web Content Accessibility Guidelines (WCAG) 2.2,
        level AA. We do not claim full conformance: the site has not had an independent audit.
      </p>
      <h2>What we do</h2>
      <ul>
        <li>Every page works with a keyboard, with a visible focus outline and a link to skip to the content.</li>
        <li>Text and controls meet AA contrast in the light and dark themes.</li>
        <li>Pages adapt to small screens and to large zoom.</li>
        <li>Animation is reduced when your device asks for it.</li>
      </ul>
      <h2>Known gaps</h2>
      <ul>
        <li>Product photos are described by the product name only.</li>
        <li>Large comparison and admin tables scroll sideways on small screens.</li>
      </ul>
      <h2>Tell us about a problem</h2>
      <p>Say which page you were on and what you use, for example a screen reader. {supportLine(s)}</p>
    </Page>
  );
}
export function Help() {
  const { data: s } = useStorefront();
  const faqs: [string, [string, ReactNode][]][] = [
    [
      "Orders",
      [
        [
          "Where is my order?",
          <>
            Open it from{" "}
            <Link className="link" to="/account">
              your account
            </Link>
            , or{" "}
            <Link className="link" to="/track">
              track it
            </Link>{" "}
            with the order number and email.
          </>,
        ],
        [
          "Can I change or cancel an order?",
          "You can cancel an unpaid order from its page until it ships. To change an address or a paid order, contact us as soon as you can.",
        ],
        [
          "I lost my order number",
          "If you were signed in, it is in your account. Otherwise contact us from the email address you used.",
        ],
        [
          "Do I need an account to buy?",
          s?.guest_checkout === false
            ? "Yes. Your cart is kept while you create one."
            : "No. An account only adds order history, saved addresses and a wishlist on every device.",
        ],
      ],
    ],
    [
      "Payment and price",
      [
        [
          "How can I pay?",
          <>
            See{" "}
            <Link className="link" to="/payments">
              payment
            </Link>{" "}
            for the options available today.
          </>,
        ],
        [
          "Why did the total change at checkout?",
          "Delivery and any tax depend on your address. If a price or stock level changed while you shopped, we show you the new total before you confirm.",
        ],
        [
          "My offer code does not work",
          "The message under the code explains why: for example, a minimum spend, an end date, or products it does not cover.",
        ],
      ],
    ],
    [
      "Delivery and returns",
      [
        [
          "Where do you deliver?",
          s?.countries.length ? (
            <>
              {s.countries.map((c) => countryName(c.code)).join(", ")}. See{" "}
              <Link className="link" to="/shipping">
                delivery
              </Link>
              .
            </>
          ) : (
            "Delivery is not available at the moment."
          ),
        ],
        [
          "How do I return something?",
          <>
            Choose “Request a return” on a delivered order. See{" "}
            <Link className="link" to="/returns">
              returns and refunds
            </Link>
            .
          </>,
        ],
        [
          "The product arrived damaged",
          "Request a return with the reason “Arrived damaged” and describe what you see. Keep the packaging until we reply.",
        ],
      ],
    ],
    [
      "Your account",
      [
        [
          "I cannot sign in",
          <>
            Use{" "}
            <Link className="link" to="/forgot-password">
              reset your password
            </Link>
            . The email can take a few minutes.
          </>,
        ],
        [
          "How do I delete my account?",
          <>
            Ask from{" "}
            <Link className="link" to="/account/privacy">
              the privacy page
            </Link>{" "}
            in your account.
          </>,
        ],
      ],
    ],
  ];
  useSeo({
    title: "Help centre",
    description: "Answers about ROVADO orders, payment, delivery, returns and accounts.",
    path: "/help",
  });
  return (
    <div className="space-y-5">
      <PageHeading
        title="Help centre"
        actions={
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/track">Track an order</ButtonLink>
            <ButtonLink variant="secondary" to="/contact">
              Contact us
            </ButtonLink>
          </div>
        }
      >
        Find an answer, or send us a message.
      </PageHeading>
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">
        {faqs.map(([group, items]) => (
          <section key={group} aria-label={group} className="panel p-5">
            <h2 className="text-lg">{group}</h2>
            {items.map(([q, a]) => (
              <Accordion key={q} title={q}>
                {a}
              </Accordion>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
const TOPICS = [
  "An order",
  "Payment or refund",
  "A product question",
  "Returns or warranty",
  "My account or privacy",
  "Website problem",
  "Something else",
];
export function Contact() {
  const [params] = useSearchParams();
  const { data: s } = useStorefront();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  useSeo({
    title: "Contact us",
    description: "Send ROVADO a message about an order, a product or your account.",
    path: "/contact",
  });
  const order = params.get("order") ?? "";
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(null);
    try {
      setReference(
        (
          await rpc<{ reference: string }>("submit_support_request", {
            p_name: v.name,
            p_email: v.email,
            p_topic: v.topic,
            p_message: v.message,
            p_order_ref: v.order || null,
          })
        ).reference,
      );
      window.scrollTo(0, 0);
    } catch (x) {
      setError(asApiError(x).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeading title="Contact us">
        {s?.support_email ? supportLine(s) : "Send a message and we will reply by email."}
      </PageHeading>
      {reference ? (
        <Alert tone="ok" title="We have your message">
          <p>
            Your reference is <strong>{reference}</strong>. Please keep it. We do not send an automatic confirmation
            email.
          </p>
          <p>
            <Link className="link" to="/">
              Back to the store
            </Link>
          </p>
        </Alert>
      ) : (
        <form onSubmit={submit} className="panel grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 sm:p-7">
          <Field label="Name" name="name" required minLength={2} maxLength={150} autoComplete="name" />
          <Field
            label="Email"
            name="email"
            type="email"
            required
            autoComplete="email"
            key={user?.email}
            defaultValue={user?.email}
          />
          <SelectField label="What is it about?" name="topic" defaultValue={order ? TOPICS[0] : undefined}>
            {TOPICS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </SelectField>
          <Field label="Order number" name="order" optional maxLength={20} defaultValue={order} />
          <TextareaField
            className="sm:col-span-2"
            label="Message"
            name="message"
            required
            minLength={10}
            maxLength={5000}
            rows={6}
            hint="Never include passwords or card numbers."
          />
          {error && (
            <Alert tone="danger" className="sm:col-span-2">
              {error}
            </Alert>
          )}
          <Button type="submit" busy={busy} className="sm:col-span-2 sm:justify-self-start">
            Send message
          </Button>
        </form>
      )}
    </div>
  );
}
