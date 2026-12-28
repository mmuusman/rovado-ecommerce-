import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { whileStaying } from "@/lib/part";
import { onceUnlessFailed } from "@/lib/supabase";

describe("a page part that does not arrive", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const failing = () => {
    let fail = (_: Error) => {};
    const load = () => new Promise<string>((_, reject) => (fail = reject));
    return { load, fail: () => fail(new Error("error loading dynamically imported module")) };
  };
  const outcome = async (p: Promise<unknown>) => {
    let seen = "waiting";
    p.then(
      () => (seen = "loaded"),
      () => (seen = "failed"),
    );
    await vi.advanceTimersByTimeAsync(0);
    return () => seen;
  };
  it("is reported at once while the shopper stays", async () => {
    const f = failing();
    const seen = await outcome(whileStaying(f.load)());
    f.fail();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen()).toBe("failed");
  });
  it("is ignored while the shopper is already leaving, so nothing interrupts where they are going", async () => {
    const f = failing();
    const seen = await outcome(whileStaying(f.load)());
    window.dispatchEvent(new Event("beforeunload"));
    f.fail();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(seen()).toBe("waiting");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(seen()).toBe("failed"); // still here after all, for example because the link was a download
  });
  it("stops listening once it has loaded, which keeps the browser's instant Back button available", async () => {
    const [add, remove] = [vi.spyOn(window, "addEventListener"), vi.spyOn(window, "removeEventListener")];
    await expect(whileStaying(async () => "page")()).resolves.toBe("page");
    expect(remove.mock.calls.filter(([t]) => t === "beforeunload")).toHaveLength(
      add.mock.calls.filter(([t]) => t === "beforeunload").length,
    );
    expect(add.mock.calls.some(([t]) => t === "beforeunload")).toBe(true);
  });
});

it("a failed download of the sign-in code is tried again next time", async () => {
  let n = 0;
  const get = onceUnlessFailed(async () => {
    if (++n === 1) throw new Error("offline");
    return "client";
  });
  await expect(get()).rejects.toThrow("offline");
  await expect(get()).resolves.toBe("client");
  await expect(get()).resolves.toBe("client");
  expect(n).toBe(2);
});
