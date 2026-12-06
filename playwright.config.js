const { defineConfig } = require('@playwright/test');
require('dotenv').config();

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 180000,
  expect: {
    timeout: 15000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
    actionTimeout: 45000,
    navigationTimeout: 45000,
    headless: process.env.PW_HEADLESS === 'false' ? false : true,
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: process.env.PW_VIDEO || 'retain-on-failure',
    viewport: { width: 1440, height: 900 },
  },
});
