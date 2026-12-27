import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { include: ["db/**/*.test.mjs", "api/**/*.test.mjs"], globalSetup: ["./harness/global-setup.mjs"], testTimeout: 20000, hookTimeout: 40000 },
});
