/* UI tests use mocked API responses only. They never send real SMS. */
const { chromium } = require('../.cache/qa/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const base = process.env.PHONE_AUTH_BASE || 'http://127.0.0.1:13003';
  const out = path.resolve(__dirname, '../.cache/phone-auth');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let signed = false, purpose = '', starts = 0, verifies = 0, expiry = 300, cooldown = 60, unavailable = false, verifiedPhone = '+989123456789';
  await context.route('**/api/v1/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace('/api/v1', '');
    let value;
    if (p === '/auth/config') value = { mode: 'phone' };
    else if (p === '/auth/phone/start' || p === '/auth/phone/link/start') {
      if (unavailable) return route.fulfill({ status: 503, json: { error: 'ارسال پیامک در دسترس نیست' } });
      const body = route.request().postDataJSON();
      assert.equal(body.phone, '09123456789');
      assert.ok(['login', 'registration', 'link'].includes(body.purpose));
      assert.equal(body.password, undefined);
      purpose = body.purpose; starts++;
      value = { expiresAt: new Date(Date.now() + expiry * 1000).toISOString(), resendAfterSeconds: cooldown };
    } else if (p === '/auth/phone/verify') {
      const body = route.request().postDataJSON(); verifies++;
      assert.deepEqual(Object.keys(body), ['code']);
      if (body.code !== '00123') return route.fulfill({ status: 401, json: { error: 'کد پذیرفته نشد یا منقضی شده است' } });
      signed = true; verifiedPhone = '+989123456789'; value = { ok: true, registered: purpose === 'registration' };
    } else if (p === '/me') {
      if (!signed) return route.fulfill({ status: 401, json: { error: 'ورود لازم است' } });
      value = { account: { first: 'هنرمند', last: 'آزمایشی', city: '', province: '', email: '', gender: '', birth: null, instagram: '', imdb: '' }, profile: {}, version: 1, plan: 'free', preferences: { theme: 'light' }, userId: 'phone-test', loginEmail: '', loginPhone: verifiedPhone, nidOk: false };
    } else if (p === '/specialties' || p === '/notifications') value = [];
    else if (p === '/catalog/profile-types' || p === '/catalog/specialty-groups') value = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../backend/internal/catalog/data', p.endsWith('profile-types') ? 'profile-types.json' : 'specialty-groups.json'), 'utf8'));
    else if (p === '/jobs') value = { items: [], total: 0, hasMore: false, options: { groups: [], types: [], cities: [], ages: [], genders: [], experience: [] }, filters: {}, personal: { groups: [], incomplete: true }, mode: 'all' };
    else return route.fulfill({ status: 404, json: { error: 'unexpected test API' } });
    return route.fulfill({ json: value });
  });
  try {
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base + '/account');
      await page.locator('#authPhone').waitFor();
      assert.equal(await page.locator('input[type=password]').count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: path.join(out, `phone-login-${width}.png`), fullPage: true });
    }
    await page.getByRole('button', { name: 'حساب ندارم؛ ثبت‌نام', exact: true }).click();
    await page.locator('#phoneFirst').fill('هنرمند');
    await page.locator('#phoneLast').fill('آزمایشی');
    await page.locator('#authPhone').fill('۰۹۱۲۳۴۵۶۷۸۹');
    await page.getByRole('button', { name: 'دریافت کد پیامکی', exact: true }).click();
    await page.locator('#authOTP').waitFor();
    assert.equal(purpose, 'registration');
    assert.equal(await page.locator('#authOTP').getAttribute('type'), 'text');
    await page.locator('#authOTP').fill('00001');
    await page.getByRole('button', { name: 'تأیید و ورود', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.auth-error')?.textContent.includes('کد پذیرفته نشد'));
    await page.locator('#authOTP').fill('۰۰۱۲۳');
    await page.getByRole('button', { name: 'تأیید و ورود', exact: true }).click();
    await page.locator('#onboardingForm').waitFor();
    assert.equal(verifies, 2);
    signed = false; expiry = 2; cooldown = 1;
    await page.goto(base + '/account'); await page.locator('#authPhone').waitFor();
    await page.locator('#authPhone').fill('09123456789');
    await page.getByRole('button', { name: 'دریافت کد پیامکی', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#otpExpiry')?.textContent.includes('منقضی'));
    assert.equal(await page.locator('#authOTP').isDisabled(), true);
    const before = starts;
    await page.getByRole('button', { name: 'ارسال دوباره کد', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#otpExpiry')?.textContent.includes('اعتبار'));
    assert.equal(starts, before + 1);
    await page.getByRole('button', { name: 'اصلاح شماره موبایل', exact: true }).click();
    await page.locator('#authPhone').waitFor();
    await page.waitForTimeout(1100); unavailable = true;
    await page.getByRole('button', { name: 'دریافت کد پیامکی', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.auth-error')?.textContent.includes('در دسترس نیست'));
    assert.equal(await page.locator('#authOTP').count(), 0);
    signed = true; unavailable = false; verifiedPhone = ''; expiry = 300; cooldown = 60;
    await page.goto(base + '/account'); await page.locator('#authPhone').waitFor();
    await page.locator('#authPhone').fill('09123456789');
    await page.getByRole('button', { name: 'دریافت کد پیامکی', exact: true }).click();
    await page.locator('#authOTP').waitFor(); assert.equal(purpose, 'link');
    await page.locator('#authOTP').fill('00123');
    await page.getByRole('button', { name: 'تأیید و ورود', exact: true }).click();
    await page.getByRole('heading', { name: 'شماره موبایل ورود', exact: true }).waitFor();
    assert.equal(await page.locator('#authOTP').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS: phone-only UI, 320/390/1440px, Persian digits, leading-zero OTP, wrong code, onboarding, expiry/resend, edit number and SMS outage. Mock responses; no real SMS sent.');
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
