import fs from 'node:fs';
import { defineConfig } from '@playwright/test';
import { BYPASS_STATE } from './e2e/global-setup';

// BASE_URL=https://... runs the suite against a deployed site. Without it the
// suite builds the app and serves it with `vite preview`, using the dev
// fixtures (labeled as fixtures) when public/runs/ has no recorded traces.
// For a protected Vercel preview also set VERCEL_AUTOMATION_BYPASS_SECRET.
const baseURL = process.env.BASE_URL ?? 'http://localhost:4173';
const fixtures = !fs.existsSync('public/runs/index.json');

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    storageState: process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? BYPASS_STATE : undefined,
  },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    {
      name: 'phone',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npx vite build && npx vite preview --port 4173 --strictPort',
        env: fixtures ? { DEMO_FIXTURES: '1' } : {},
        url: baseURL,
        timeout: 120_000,
        reuseExistingServer: !process.env.CI,
      },
});
