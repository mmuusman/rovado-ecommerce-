type Env = Record<string, string | undefined>;

/**
 * Vercel's shared settings point at the live database. A preview of the modernization branch must use the
 * staging project instead, so it is chosen here. Production builds and other branches are left alone.
 * Both values are public: they are in every browser that opens the preview. Never put a secret here.
 */
export function previewValues(env: Env): Env {
  if (env.VERCEL_ENV !== "preview" || env.VERCEL_GIT_COMMIT_REF !== "feat/commerce-modernization") return {};
  return {
    VITE_SUPABASE_URL: "https://dwdhbqkwpigxrnsfealj.supabase.co",
    VITE_SUPABASE_ANON_KEY: "sb_publishable_2C_5VaLMsQGKUeel3kFYxQ_E4Dj9FwX",
  };
}
