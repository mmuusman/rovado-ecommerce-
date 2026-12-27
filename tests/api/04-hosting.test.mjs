import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { toRegex } from "../harness/static-server.mjs";

const load = (p) => JSON.parse(fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8"));
const site = load("frontend/vercel.json"), root = load("vercel.json");
const app = (p) => site.rewrites.some((r) => toRegex(r.source).test(p));
describe("hosting configuration", () => {
  it("is the same whichever folder the host builds from", () => {
    for (const k of ["cleanUrls", "trailingSlash", "redirects", "rewrites", "headers"]) expect(root[k], k).toEqual(site[k]);
    expect(root.outputDirectory).toBe("frontend/dist");
  });
  it.each(["/cart", "/checkout", "/account/addresses", "/admin", "/admin/orders/5", "/order/RV-1", "/product/new-item", "/auth/callback", "/profile/orders/3"])("serves the app at %s", (p) => expect(app(p)).toBe(true));
  it.each(["/nope", "/cart/extra", "/wp-login.php", "/administrator", "/.env"])("does not answer %s with the app", (p) => expect(app(p)).toBe(false));
  it("sends no scripts from elsewhere and cannot be framed", () => {
    const csp = site.headers[0].headers.find((h) => h.key === "Content-Security-Policy").value;
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/);
  });
});
