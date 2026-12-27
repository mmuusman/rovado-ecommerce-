// Records what the payment server sends to Stripe and answers in Stripe's format. Test use only.
import http from "node:http";

export async function startFakeStripe({ port = 0, onSession } = {}) {
  const calls = []; const byKey = new Map(); let n = 0;
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const form = Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString()));
    const key = req.headers["idempotency-key"];
    calls.push({ path: req.url, form, key });
    if (!byKey.has(key)) {
      const id = ++n;
      byKey.set(key, req.url.includes("/refunds")
        ? { id: `re_${id}`, object: "refund", status: "pending", amount: Number(form.amount) }
        : { id: `cs_test_${id}`, object: "checkout.session", url: onSession ? onSession(form, id) : `https://checkout.stripe.test/c/${id}` });
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(byKey.get(key)));
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { calls, options: { host: "127.0.0.1", port: server.address().port, protocol: "http" }, stop: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}
