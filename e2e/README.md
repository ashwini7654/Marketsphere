# MarketSphere Playwright E2E Smoke Suite

Smoke tests covering core storefront navigation, `/login` validation, `/promotions`, `/returns`, and non-blocking AI assistant drawer behavior.

## Running Locally

1. Start the API and Web apps (or Docker Compose stack):
   ```bash
   npm run dev:api
   npm run dev:web
   ```
2. Install Playwright and Chromium (one-time, not bundled in root `node_modules`):
   ```bash
   npm install --no-save @playwright/test
   npx playwright install chromium
   ```
3. Run the suite:
   ```bash
   E2E_BASE_URL=http://127.0.0.1:3000 npx playwright test -c e2e/playwright.config.ts
   ```
