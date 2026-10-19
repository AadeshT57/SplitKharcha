import { defineConfig, devices } from '@playwright/test';
import { BACKEND_PORT, FRONTEND_PORT, FRONTEND_URL, backendEnv } from './e2e/support/env';

const isCI = Boolean(process.env['CI']);

export default defineConfig({
  testDir: './e2e',
  // Specs share one seeded database, so run them one at a time for deterministic balances.
  workers: 1,
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: FRONTEND_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node e2e/support/start-backend.mjs',
      url: `http://localhost:${BACKEND_PORT}/api/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      stdout: 'pipe',
      env: backendEnv(),
    },
    {
      command: `npm run dev -w @splitkharcha/frontend -- --port ${FRONTEND_PORT} --strictPort`,
      url: FRONTEND_URL,
      timeout: 120_000,
      reuseExistingServer: !isCI,
      env: { VITE_API_PROXY_TARGET: `http://localhost:${BACKEND_PORT}` },
    },
  ],
});
