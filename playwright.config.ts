import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e',
  testIgnore: '**/account-sync.spec.ts',
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: true,
  workers: 2,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure', screenshot: 'only-on-failure', serviceWorkers: 'allow',
    // Start unrelated flows after today's donation prompt.
    storageState: { cookies: [], origins: [4173, 4176].map(port => ({
      origin: 'http://localhost:' + port,
      localStorage: [{ name: 'mihon-donation-shown', value: new Date().toDateString() }],
    })) },
  },
  projects: [
    { name: 'chromium-mobile', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    { name: 'webkit-mobile', use: { ...devices['iPhone 13'], browserName: 'webkit' } },
  ],
  webServer: { command: 'npm run start', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI, timeout: 30000,
    // Registration is closed by default; the e2e server allows it so the
    // account specs can seed users through the API.
    env: { ALLOW_ACCOUNT_REGISTRATION: '1' } },
});
