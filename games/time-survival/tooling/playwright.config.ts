import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: '../tooling/test-results',
  webServer: {
    command: 'node tooling/scripts/serve-build.mjs 4173',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: true,
    timeout: 30000,
  },
  use: {
    browserName: 'chromium',
    channel: 'chrome',
    headless: true,
    baseURL: process.env.PW_BASE_URL || 'http://127.0.0.1:4173/',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
