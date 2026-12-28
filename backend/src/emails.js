import { logError } from "./http.js";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/&#60;/g, "&lt;").replace(/&#62;/g, "&gt;");
const money = (amount, currency) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);

/** What each message says. Nothing here may claim more than the database has recorded. */
const COPY = {
  order_received: (o) => ({ subject: `We have your order ${o.ref}`, lines: [`Thank you. You pay ${money(o.total, o.currency)} on delivery.`, "We will write again when your order ships."], items: true }),
  order_paid: (o) => ({ subject: `Payment received for order ${o.ref}`, lines: [`Thank you. Your payment of ${money(o.total, o.currency)} is confirmed.`, "We will write again when your order ships."], items: true }),
  payment_failed: (o) => ({ subject: `Order ${o.ref} was not completed`, lines: ["The payment was not completed, so we closed this order and released the items.", "If you still want them, please place a new order."] }),
  order_shipped: (o) => ({ subject: `Order ${o.ref} is on its way`, lines: ["We have handed your order to the carrier.", ...(o.carrier ? [`Carrier: ${o.carrier}`] : []), ...(o.tracking_number ? [`Tracking number: ${o.tracking_number}`] : [])], items: true }),
  order_delivered: (o) => ({ subject: `Order ${o.ref} was delivered`, lines: ["Your order is marked as delivered.", "If it has not arrived or something is wrong, open the order below and tell us."] }),
  order_cancelled: (o) => ({ subject: `Order ${o.ref} was cancelled`, lines: ["This order has been cancelled and will not be shipped.", "If you have already paid, we will write to you about the refund."] }),
  refund_made: (o, d) => ({ subject: `Refund for order ${o.ref}`, lines: [`We have refunded ${money(d.amount, o.currency)} to the way you paid.`, "Your bank decides how soon it appears on your statement."] }),
  return_requested: (o) => ({ subject: `We have your return request for order ${o.ref}`, lines: ["We will review it and write to you. Please keep the item until then."] }),
  return_approved: (o) => ({ subject: `Your return for order ${o.ref} was approved`, lines: ["You can now send the item back."] }),
  return_rejected: (o) => ({ subject: `Your return for order ${o.ref} was not approved`, lines: ["We could not accept this return."] }),
  return_received: (o) => ({ subject: `We received your return for order ${o.ref}`, lines: ["The item has arrived. We will write again if a refund is made."] }),
};

export function renderEmail({ kind, order, token, detail = {}, store = {} }, siteUrl) {
  const { subject, lines, items } = COPY[kind](order, detail);
  if (detail.note) lines.push(`Note from our team: ${detail.note}`);
  const link = `${siteUrl}/order/${encodeURIComponent(order.ref)}#t=${encodeURIComponent(token)}`;
  const rows = items ? order.items.map((i) => [`${i.qty} × ${i.title}`, money(i.price * i.qty, order.currency)]) : [];
  if (items) rows.push(...[["Discount", -order.discount], ["Delivery", order.shipping], ["Tax", order.tax]].filter(([, v]) => v).map(([k, v]) => [k, money(v, order.currency)]), ["Total", money(order.total, order.currency)]);
  const help = store.support_email ? `Questions? Write to ${store.support_email}.` : null;
  const sender = [store.name, store.address].filter(Boolean).join(", ");
  const keep = "Anyone with this link can see the order, so please keep it private.";
  const text = [...lines, ...(rows.length ? ["", ...rows.map(([k, v]) => `${k}: ${v}`)] : []), "", `View your order: ${link}`, keep, ...(help ? ["", help] : []), ...(sender ? ["", sender] : [])].join("\n");
  const p = (t, s = "") => `<p style="margin:0 0 12px;${s}">${esc(t)}</p>`;
  const small = "font-size:13px;color:#52605a;";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f4f6f5;color:#14201b;font:16px/1.5 system-ui,-apple-system,'Segoe UI',Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:24px;background:#fff;border-radius:12px">
<p style="margin:0 0 16px;font-weight:700">ROVADO</p><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${esc(subject)}</h1>${lines.map((l) => p(l)).join("")}
${rows.length ? `<table style="width:100%;margin:8px 0 20px;border-collapse:collapse">${rows.map(([k, v], i) => `<tr style="border-top:1px solid #dfe5e2;${i === rows.length - 1 ? "font-weight:700" : ""}"><td style="padding:8px 8px 8px 0">${esc(k)}</td><td style="padding:8px 0;text-align:right;white-space:nowrap">${esc(v)}</td></tr>`).join("")}</table>` : ""}
<p style="margin:20px 0"><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#14201b;color:#fff;text-decoration:none;font-weight:600">View your order</a></p>
${p(keep, small)}${help ? p(help, small) : ""}${sender ? p(sender, small) : ""}</div></body></html>`;
  return { subject, text, html };
}

/** Resend's HTTP API. The key makes a repeated request harmless if our first one arrived but its answer did not. */
const sendWith = (config) => async ({ key, to, subject, text, html }) => {
  const res = await fetch(`${config.emailApiUrl}/emails`, {
    method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${config.emailApiKey}`, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ from: config.emailFrom, to: [to], subject, text, html, ...(config.emailReplyTo && { reply_to: config.emailReplyTo }) }),
  });
  const body = await res.json().catch(() => null);
  if (res.ok) return body?.id ?? null;
  // A refused message will be refused again. Everything else, including a wrong key, can be put right and retried.
  throw Object.assign(new Error(`Email provider answered ${res.status}`), { status: res.status, permanent: res.status === 400 || res.status === 422 });
};

/** Returns a function that sends what is due and reports how many messages it handled. */
export function createMailer({ config, db, send = sendWith(config) }) {
  let busy = false;
  return async () => {
    if (busy) return 0;
    busy = true;
    try {
      const due = await db.rpc("claim_order_emails", { p_limit: 10 });
      for (const m of due) {
        try {
          const mail = renderEmail(m, config.siteUrl);
          if (config.appEnv !== "production") mail.subject = `[${config.appEnv}] ${mail.subject}`;
          const ref = await send({ ...mail, key: `rovado-order-email-${m.key}`, to: config.appEnv === "production" ? m.to : config.emailTestRecipient });
          await db.rpc("finish_order_email", { p_id: m.id, p_outcome: "accepted", p_provider_ref: ref });
        } catch (e) {
          logError("emails", { code: m.kind, status: e.status, message: `Email ${m.id}: ${e.message}` });
          await db.rpc("finish_order_email", { p_id: m.id, p_outcome: e.permanent ? "failed" : "retry", p_error: e.message });
        }
      }
      return due.length;
    } finally { busy = false; }
  };
}
