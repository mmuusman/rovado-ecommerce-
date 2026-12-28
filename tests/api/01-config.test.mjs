import { describe, expect, it } from "vitest";
import { loadConfig } from "../../backend/src/config.js";
import { fromMinor, normaliseEvent, toMinor } from "../../backend/src/payments.js";
import { ANON_KEY, SERVICE_KEY } from "../harness/api.mjs";

const good = { SUPABASE_URL: "http://db", SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc" };

describe("configuration", () => {
  it("turns payments on only when every setting is real", () => {
    expect(loadConfig(good).paymentsReady).toBe(true);
    for (const key of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]) expect(loadConfig({ ...good, [key]: "" }).paymentsReady).toBe(false);
  });
  it("treats placeholders as missing", () => expect(loadConfig({ ...good, STRIPE_SECRET_KEY: "sk_test_mock_key_00000000" }).paymentsReady).toBe(false));
  it("rejects the public key in the service-role slot, which is how this project was configured", () => {
    const c = loadConfig({ ...good, SUPABASE_SERVICE_ROLE_KEY: ANON_KEY });
    expect(c.paymentsReady).toBe(false);
    expect(c.problems[0]).toMatch(/anon key/);
  });
  it("ignores live keys outside production and test keys inside it", () => {
    expect(loadConfig({ ...good, STRIPE_SECRET_KEY: "sk_live_abc" }).paymentsReady).toBe(false);
    expect(loadConfig({ ...good, APP_ENV: "production" }).paymentsReady).toBe(false);
    expect(loadConfig({ ...good, APP_ENV: "production", STRIPE_SECRET_KEY: "sk_live_abc" }).paymentsReady).toBe(true);
  });
});

describe("money conversion", () => {
  it.each([[19.99, "usd", 1999], [1.1, "usd", 110], [1399, "USD", 139900], [500, "jpy", 500]])("%d %s is %d minor units", (amount, currency, minor) => {
    expect(toMinor(amount, currency)).toBe(minor);
    expect(fromMinor(minor, currency)).toBe(amount);
  });
});

describe("event translation", () => {
  const event = (type, object) => normaliseEvent({ id: "evt_1", type, created: 1, data: { object } });
  it("does not treat a completed but unpaid checkout as paid", () => expect(event("checkout.session.completed", { payment_status: "unpaid", currency: "usd" })).toBeNull());
  it("ignores pending refunds and unknown events", () => {
    expect(event("refund.updated", { status: "pending", currency: "usd" })).toBeNull();
    expect(event("customer.created", {})).toBeNull();
  });
  it("reads a paid checkout", () => expect(event("checkout.session.completed", { payment_status: "paid", client_reference_id: "RV-1", payment_intent: "pi_9", amount_total: 1999, currency: "usd" }))
    .toMatchObject({ p_kind: "payment_succeeded", p_order_ref: "RV-1", p_payment_ref: "pi_9", p_amount: 19.99 }));
});
