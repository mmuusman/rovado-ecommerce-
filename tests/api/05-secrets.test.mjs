import { expect, it } from "vitest";
import { findSecrets } from "../../scripts/check-secrets.mjs";
const token = (role) => `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ iss: "supabase", role })).toString("base64url")}.${"x".repeat(43)}`;
// Built at run time so this file does not trip the check itself.
it.each([["Stripe live key", "sk_" + "live_" + "a".repeat(24)], ["Google API key", "AI" + "za" + "b".repeat(35)], ["Private key", "-----BEGIN " + "RSA PRIVATE KEY-----"], ["Signed token (role: service_role)", token("service_role")], ["Database address with a password", "postgres" + "://admin:hunter22@db.example.com/x"]])("recognises a %s", (name, text) => expect(findSecrets(`key = "${text}"`)).toEqual([name]));
it.each([token("anon"), "sk_test_x", "postgres://postgres:postgres@127.0.0.1:5432/x", "STRIPE_SECRET_KEY="])("accepts %s", (text) => expect(findSecrets(text)).toEqual([]));
