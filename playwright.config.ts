import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/visual',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: process.env.VAULT_BASE_URL ?? 'http://127.0.0.1:8080',
    viewport: { width: 1440, height: 960 },
    channel: 'chrome',
    screenshot: 'only-on-failure',
  },
  outputDir: 'test-results/visual',
});
