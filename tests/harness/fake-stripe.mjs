// Records what the payment server sends to Stripe and answers in Stripe's format. With `webhookUrl` it also shows a
// stand-in payment page whose buttons send signed webhooks, as Stripe would. Test use only; no real provider is contacted.
import crypto from "node:crypto";
import http from "node:http";

export async function startFakeStripe(options = {}) {
  const { port = 0, secret } = options; // `webhookUrl` is read late: the payment server starts after this one
  const calls = []; const byKey = new Map(); const sessions = new Map(); let n = 0; let base = "";
  const send = async (type, object) => {
    const payload = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, object: "event", type, created: Math.floor(Date.now() / 1000), data: { object } });
    const t = Math.floor(Date.now() / 1000);
    const v1 = crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
    await fetch(options.webhookUrl, { method: "POST", headers: { "Content-Type": "application/json", "stripe-signature": `t=${t},v1=${v1}` }, body: payload });
  };
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const form = Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString()));
    const page = /^\/pay\/(\w+)$/.exec(req.url);
    if (page) {
      const s = sessions.get(page[1]);
      if (req.method === "GET") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(`<!doctype html><title>Test payment page</title><h1>Test payment page</h1><p>Total ${s.amount}</p><form method="post"><button name="do" value="pay">Pay</button><button name="do" value="fail">Fail</button><button name="do" value="cancel">Cancel</button></form>`); }
      const object = { id: page[1], object: "checkout.session", payment_status: "paid", client_reference_id: s.ref, payment_intent: `pi_${page[1]}`, amount_total: s.amount, currency: s.currency };
      if (form.do === "pay") await send("checkout.session.completed", object);
      if (form.do === "fail") await send("checkout.session.expired", { ...object, payment_status: "unpaid" });
      res.writeHead(303, { Location: form.do === "cancel" ? s.cancel : s.success }); return res.end();
    }
    const key = req.headers["idempotency-key"];
    calls.push({ path: req.url, form, key });
    if (!byKey.has(key)) {
      const id = `t${++n}`;
      if (req.url.includes("/refunds")) {
        byKey.set(key, { id: `re_${id}`, object: "refund", status: "pending", amount: Number(form.amount) });
        if (options.webhookUrl) setTimeout(() => void send("refund.updated", { id: `re_${id}`, object: "refund", status: "succeeded", amount: Number(form.amount), currency: "usd", payment_intent: form.payment_intent, metadata: { order_ref: form["metadata[order_ref]"] } }), 100);
      } else {
        sessions.set(id, { ref: form.client_reference_id, amount: Number(form["line_items[0][price_data][unit_amount]"]), currency: form["line_items[0][price_data][currency]"], success: form.success_url, cancel: form.cancel_url });
        byKey.set(key, { id: `cs_test_${id}`, object: "checkout.session", url: options.webhookUrl ? `${base}/pay/${id}` : `https://checkout.stripe.test/c/${id}` });
      }
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(byKey.get(key)));
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  return { calls, options: { host: "127.0.0.1", port: server.address().port, protocol: "http" }, stop: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}
