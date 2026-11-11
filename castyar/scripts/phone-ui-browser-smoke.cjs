// Form and fallback checks only; never sends SMS or submits login credentials.
const { chromium } = require('../.cache/qa/node_modules/playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
(async () => {
  const base = process.env.PHONE_UI_BASE || 'https://185.26.32.132';
  const mock = process.env.PHONE_UI_MOCK === 'true';
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  if (mock) {
    await context.route('**/api/v1/auth/config', route => route.fulfill({ json: { mode: 'phone', allowPassword: true } }));
    await context.route('**/api/v1/me', route => route.fulfill({ status: 401, json: { error: 'login required' } }));
  } else {
    const result = await context.request.get(base + '/api/v1/auth/config');
    assert.equal(result.status(), 200);
    assert.deepEqual(await result.json(), { mode: 'phone', allowPassword: true });
  }
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base + '/account');
      await page.locator('#authPhone').waitFor();
      assert.equal(await page.locator('#authScreen input[type=email],#authScreen input[type=password]').count(), 0);
      assert.ok(await page.getByRole('button', { name: 'ورود با روش قبلی', exact: true }).isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: path.resolve(__dirname, `../.cache/phone-auth/phone-ui-${width}.png`), fullPage: true });
      await page.getByRole('button', { name: 'ورود با روش قبلی', exact: true }).click();
      await page.locator('#authScreen input[type=password]').waitFor();
      assert.ok(await page.locator('#authScreen input[type=email]').isVisible());
      await page.getByRole('button', { name: 'ورود با شماره موبایل', exact: true }).click();
      await page.locator('#authPhone').waitFor();
      assert.equal(await page.locator('#authScreen input[type=password]').count(), 0);
    }
    assert.deepEqual(errors, []);
    console.log(`PASS: phone form is default; password fallback and return link work at 320/390/1440px. ${mock ? 'Mock config.' : 'Live HTTPS/config.'} No SMS or login submitted.`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
