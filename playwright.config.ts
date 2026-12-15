import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e", fullyParallel: true, forbidOnly: true, retries: 0, workers: 1,
  timeout: 30_000, globalTimeout: 240_000, expect: { timeout: 8000 },
  reporter: [["list"], ["json", { outputFile: process.env.PLAYWRIGHT_JSON_OUTPUT_FILE ?? "e2e-smoke-report.json" }]],
  outputDir: `.e2e-output/results-${process.env.SELLERORDER_SMOKE_SHARD ?? "local"}`,
  use: { baseURL: process.env.SELLERORDER_SMOKE_URL, viewport: { width: 1440, height: 900 }, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
