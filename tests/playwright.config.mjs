import { defineConfig, devices } from "@playwright/test";

const channel = process.env.PW_CHANNEL ?? (process.env.CI ? undefined : "chrome");
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  timeout: 45_000,
  expect: { timeout: 6_000 },
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: { baseURL: "http://127.0.0.1:4173", channel, locale: "en-US", timezoneId: "UTC", trace: "retain-on-failure", actionTimeout: 6_000 },
  webServer: { command: "node harness/e2e-stack.mjs", url: "http://127.0.0.1:4174", reuseExistingServer: !process.env.CI, timeout: 180_000, stdout: "ignore" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel } },
    // The complete purchase again on a phone, with touch and a phone-sized screen.
    { name: "phone", use: { ...devices["Pixel 7"], channel }, grep: /@phone/ },
    ...(process.env.ALL_BROWSERS ? [
      { name: "firefox", use: { ...devices["Desktop Firefox"], channel: undefined }, grep: /@phone/ },
      { name: "safari-engine", use: { ...devices["iPhone 14"], channel: undefined }, grep: /@phone/ },
    ] : []),
  ],
});
