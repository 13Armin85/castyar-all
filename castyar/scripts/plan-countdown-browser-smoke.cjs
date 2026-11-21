// Isolated subscription clock regression tests; no accounts or plans are changed.
const { chromium, expect } = require('../.cache/qa/node_modules/playwright/test');
const assert = require('node:assert/strict');
const plans = require('../backend/internal/membership/plans.json');
const types = require('../backend/internal/catalog/data/profile-types.json');
const groups = require('../backend/internal/catalog/data/specialty-groups.json');
const base = process.env.CASTYAR_URL || 'http://127.0.0.1:13200';
const day = 86400000;
const start = Date.parse('2026-11-15T08:00:00Z');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const plan of ['silver', 'gold', 'free', 'expired', 'undated']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      let now = start, offline = false;
      let expiry = plan === 'free' || plan === 'undated' ? null
        : plan === 'expired' ? start - day : start + 365 * day;
      const tier = plan === 'undated' ? 'gold' : plan;
      const profile = { avatar: '', langs: [], appearance: {}, gallery: [], awards: [], personalSkills: [], profileSaved: {} };
      await context.route('**/api/v1/**', async route => {
        const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
        const send = json => route.fulfill({ json });
        if (path === '/me') {
          if (offline) return route.fulfill({ status: 503, json: { error: 'Offline fixture' } });
          const current = expiry !== null && expiry <= now ? 'expired' : tier;
          return send({
            account: { first: 'آرش', last: 'رحیمی', province: 'تهران', city: 'تهران' },
            profile, plan: current, previousPlan: tier === 'expired' ? 'gold' : tier,
            planExpiresAt: expiry === null ? null : new Date(expiry).toISOString(),
            planRemainingDays: expiry === null ? null : Math.max(0, Math.ceil((expiry - now) / day)),
            entitlements: plans.find(p => p.id === (current === 'expired' ? 'free' : current)),
            preferences: { theme: 'light' }, version: 1, nidOk: false,
          });
        }
        if (path === '/catalog/profile-types') return send(types);
        if (path === '/notifications/inbox') return send({items:[],unread:0,next:''});
        if (path === '/catalog/specialty-groups') return send(groups);
        if (path === '/auth/config') return send({ mode: 'phone' });
        if (path === '/dashboard') return send({ invitations: 0, applications: 0 });
        if (path === '/groups') return send(null);
        return send([]);
      });
      await page.clock.install({ time: new Date(start) });
      await page.goto(base);
      await page.clock.pauseAt(new Date(start + 5000));
      now = start + 5000;
      await page.locator('#authScreen').waitFor({ state: 'hidden' });
      const card = page.locator('.dash-plan');
      const bar = card.getByRole('progressbar');
      const advance = async duration => {
        now += duration;
        await page.clock.fastForward(duration);
      };

      if (plan === 'silver' || plan === 'gold') {
        await expect(card).toContainText('۳۶۵ روز');
        await expect(bar).toHaveAttribute('aria-valuenow', '100');
        // Annual subscriptions must still tick beyond the browser timeout limit.
        await advance(day);
        await expect(card).toContainText('۳۶۴ روز');
        await expect(bar).toHaveAttribute('aria-valuenow', String((364 / 365) * 100));
        await advance(29 * day);
        await expect(card).toContainText('۳۳۵ روز');
        assert.ok(Number(await bar.getAttribute('aria-valuenow')) < 100);
        await advance(334 * day - 6000);
        await expect(card).toContainText('۲ روز');
        await advance(1000);
        await expect(card).toContainText('۱ روز');

        await page.locator('[data-nav=account]').click();
        await page.locator('#acc-first').fill('نام ذخیره نشده');
        offline = true;
        await advance(day - 1);
        await expect(page.locator('.plan-tag').first()).toContainText(/طلایی|نقره‌ای/);
        await advance(1);
        await expect(page.locator('.plan-tag').first()).toContainText('منقضی');
        await expect(page.locator('#acc-first')).toHaveValue('نام ذخیره نشده');
        await page.locator('[data-nav=dashboard]').click();
        await expect(card).toHaveClass(/dash-plan-expired/);
        await expect(bar).toHaveAttribute('aria-valuenow', '0');
        await expect(card.locator('a')).toContainText('تمدید پلن');
        await expect(page.locator('.expired-banner')).toBeVisible();
        assert.equal(await bar.locator('i').evaluate(el => el.getBoundingClientRect().width), 0);
        await page.locator('[data-nav=groups]').click();
        await expect(page.locator('[data-testid=add-group]')).toBeDisabled();

        // Returning online with a renewed expiry restores the paid UI.
        offline = false;
        expiry = now + 365 * day;
        await page.evaluate(() => window.dispatchEvent(new Event('online')));
        await expect(page.locator('[data-testid=add-group]')).toBeEnabled();
        await page.locator('[data-nav=dashboard]').click();
        await expect(card).toHaveClass(new RegExp('dash-plan-' + plan));
        await expect(card).toContainText('۳۶۵ روز');
        await page.setViewportSize({ width: 390, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      } else if (plan === 'expired') {
        await expect(card).toHaveClass(/dash-plan-expired/);
        await expect(bar).toHaveAttribute('aria-valuenow', '0');
      } else {
        await expect(bar).toHaveCount(0);
        await advance(2 * day);
        await expect(card).toHaveClass(new RegExp('dash-plan-' + tier));
      }
      assert.deepEqual(errors, []);
      console.log('PASS ' + plan + ': subscription clock, expiry and design states');
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
