import { defineConfig } from '@playwright/test';
import productionConfig from './playwright.pwa.config';

export default defineConfig({
  ...productionConfig,
  use: {
    ...productionConfig.use,
    baseURL: 'http://127.0.0.1:4173/ftn/',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort --base=/ftn/',
    env: { FTN_PWA_TEST: '1' },
    url: 'http://127.0.0.1:4173/ftn/',
    reuseExistingServer: false,
  },
});
