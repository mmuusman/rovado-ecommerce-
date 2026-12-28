import { beforeEach, describe, expect, it, vi } from "vitest";
import { activeCount, parseFilters, toParams } from "@/lib/catalog";
import { toApiError } from "@/lib/api";
import { validateCheckout, type CheckoutDraft } from "@/lib/checkout";
import { formatMoney, t, tn } from "@/lib/i18n";
import { clearQueries, dehydrateQueries, hydrateQueries, invalidate, load } from "@/lib/query";
import { read, safePath, uuid } from "@/lib/storage";
import type { Country } from "@/lib/types";
import { isImageUrl, likeTerm, numberOr, toLocalInput } from "@/pages/admin/kit";

describe("money and text", () => {
  it("formats exact amounts and hides empty cents", () => {
    expect(formatMoney(1399)).toBe("$1,399");
    expect(formatMoney(999.9)).toBe("$999.90");
    expect(formatMoney(0.1 + 0.2)).toBe("$0.30");
    expect(formatMoney(1500, "JPY")).toBe("¥1,500");
  });
  it("fills values and leaves unknown ones visible", () => expect(t("Hi {a} {b}", { a: "x" })).toBe("Hi x {b}"));
  it("chooses singular and plural", () =>
    expect([tn(1, "{n} item", "{n} items"), tn(0, "{n} item", "{n} items"), tn(1200, "{n} item", "{n} items")]).toEqual(
      ["1 item", "0 items", "1,200 items"],
    ));
});

describe("redirect safety", () => {
  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "/a\\b",
    "/a b",
    "",
    null,
  ])("refuses %s", (p) => expect(safePath(p)).toBe("/account"));
  it("accepts pages of this site", () => expect(safePath("/checkout?step=1")).toBe("/checkout?step=1"));
});

describe("catalogue filters in the address bar", () => {
  const parse = (q: string, c: string | null = null) => parseFilters(new URLSearchParams(q), c);
  it("survives a round trip", () => {
    const q = "q=pixel&brand=Google&brand=Apple&min=100&max=900&stock=1&rating=4&sort=price_asc&page=3";
    expect(toParams(parse(q), false).toString()).toBe(q);
  });
  it("ignores nonsense", () =>
    expect(parse("min=-5&max=abc&sort=drop&page=-2&rating=")).toMatchObject({
      min: null,
      max: null,
      sort: "relevance",
      page: 1,
      rating: null,
    }));
  it("keeps the category in the path", () => expect(toParams(parse("", "laptops"), true).toString()).toBe(""));
  it("counts active filters", () => expect(activeCount(parse("brand=A&brand=B&min=1&max=2&stock=1"))).toBe(4));
});

describe("checkout validation", () => {
  const us: Country = {
    code: "US",
    postal_required: true,
    postal_pattern: "^[0-9]{5}(-[0-9]{4})?$",
    postal_example: "10001",
    region_required: true,
    region_label: "State",
  } as Country;
  const good: CheckoutDraft = {
    email: "a@b.co",
    phone: "+1 (212) 555-0100",
    full_name: "Ann Lee",
    line1: "1 Main St",
    line2: "",
    city: "New York",
    region: "NY",
    postal_code: "10001",
    country: "US",
    method: 1,
    payment: "cod",
    notes: "",
  };
  it("accepts a complete address", () => expect(validateCheckout(good, [us])).toEqual({}));
  it("explains each problem next to its field", () => {
    const e = validateCheckout({ ...good, email: "nope", phone: "12", postal_code: "ABC", region: " ", payment: "" }, [
      us,
    ]);
    expect(Object.keys(e).sort()).toEqual(["email", "payment", "phone", "postal_code", "region"]);
    expect(e.postal_code).toContain("10001");
  });
  it("refuses a country that is not served", () =>
    expect(validateCheckout({ ...good, country: "FR" }, [us]).country).toBeTruthy());
});

describe("database errors", () => {
  it("shows our own messages with their code and details", () =>
    expect(toApiError({ message: "Only 2 left", hint: "OUT_OF_STOCK", details: '{"id":4}' })).toMatchObject({
      message: "Only 2 left",
      code: "OUT_OF_STOCK",
      details: { id: 4 },
    }));
  it("never shows raw database text", () =>
    expect(toApiError({ message: 'relation "secret" does not exist', code: "42P01" }).message).not.toContain("secret"));
  it("recognises an expired session and a lost connection", () =>
    expect([toApiError({ code: "PGRST303" }).code, toApiError({ message: "Failed to fetch" }).code]).toEqual([
      "SESSION_EXPIRED",
      "OFFLINE",
    ]));
});

describe("request cache", () => {
  beforeEach(() => clearQueries());
  it("shares identical requests that run together", async () => {
    const f = vi.fn(async () => 1);
    await Promise.all([load("k", f), load("k", f)]);
    expect(f).toHaveBeenCalledOnce();
    expect(dehydrateQueries()).toEqual({ k: 1 });
  });
  it("ignores an answer that was overtaken by a change", async () => {
    let done!: (v: string) => void;
    const slow = load("k", () => new Promise<string>((r) => (done = r)));
    invalidate("k");
    await load("k", async () => "new");
    done("old");
    await slow;
    expect(dehydrateQueries()).toEqual({ k: "new" });
  });
  it("keeps earlier data when a refresh fails", async () => {
    hydrateQueries({ k: "earlier" });
    await load("k", async () => {
      throw new Error("Failed to fetch");
    });
    expect(dehydrateQueries()).toEqual({ k: "earlier" });
  });
});

describe("storage", () => {
  it("falls back when stored data is damaged", () => {
    localStorage.setItem("x", "{oops");
    expect(read("x", 5)).toBe(5);
  });
  it("creates valid ids without randomUUID", () => {
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    Object.defineProperty(crypto, "randomUUID", { value: original, configurable: true });
  });
});

describe("admin input", () => {
  it("accepts only safe photo addresses", () =>
    expect(
      ["https://x.io/a.png", "/a.png", "javascript:alert(1)", "//x.io/a", "http://x.io/a.png", 'https://x/"a'].map(
        isImageUrl,
      ),
    ).toEqual([true, true, false, false, false, false]));
  it("removes filter syntax from searches", () => expect(likeTerm("a,b)*%(c")).toBe("a b    c"));
  it("checks numbers", () => {
    expect(numberOr("2.5", "x")).toBe(2.5);
    expect(numberOr("", "x", { optional: true })).toBeNull();
    for (const [v, o] of [
      ["", {}],
      ["-1", {}],
      ["abc", {}],
      ["1.5", { integer: true }],
    ] as const)
      expect(() => numberOr(v, "bad", o)).toThrow("bad");
  });
  it("keeps the same moment when editing a date", () =>
    expect(new Date(toLocalInput("2027-01-05T10:30:00Z")).toISOString()).toBe("2027-01-05T10:30:00.000Z"));
});
