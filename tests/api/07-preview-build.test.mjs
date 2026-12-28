import { describe, expect, it } from "vitest";
import { previewValues } from "../../frontend/preview-env.ts";

const LIVE = "mubgaawxyyeeksznyztp", BRANCH = "feat/commerce-modernization";
describe("which database a Vercel build uses", () => {
  it("is staging for a preview of this branch, whatever the project's shared values say", () => {
    const v = previewValues({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: BRANCH, VITE_SUPABASE_URL: `https://${LIVE}.supabase.co` });
    expect(v.VITE_SUPABASE_URL).toBe("https://dwdhbqkwpigxrnsfealj.supabase.co");
    expect(v.VITE_SUPABASE_ANON_KEY).toMatch(/^sb_publishable_/);
    expect(JSON.stringify(v)).not.toContain(LIVE);
  });
  it.each([
    ["production", { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" }],
    ["production, even from this branch", { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: BRANCH }],
    ["a preview of another branch", { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "other" }],
    ["a build outside Vercel", {}],
  ])("is left alone for %s", (_, env) => expect(previewValues(env)).toEqual({}));
});
