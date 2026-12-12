import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.mjs/,
  timeout: 30000,
  reporter: 'list',
  use: { channel: 'msedge', headless: true },
  webServer: { command: 'node tests/serve.mjs', env: { PORT: '8768' }, url: 'http://127.0.0.1:8768/', reuseExistingServer: false },
});
