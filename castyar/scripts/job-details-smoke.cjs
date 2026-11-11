// Run against a local Next server. CASTYAR_MOCK_API=1 exercises UI only.
const { chromium } = require('../.cache/qa/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const base = process.env.CASTYAR_URL || 'http://127.0.0.1:13000';
  const mock = process.env.CASTYAR_MOCK_API === '1';
  const out = path.resolve(__dirname, '../.cache/job-details-qa');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const me = {
    account: { first: 'هنرمند', last: 'آزمایشی', city: 'تهران', province: 'تهران', birth: null, gender: '', email: '', instagram: '', imdb: '' },
    profile: {}, plan: 'free', version: 1, preferences: { theme: 'light' }, nidOk: false,
    loginEmail: 'modal@example.test', userId: 'modal-fixture',
  };
  const filters = { group: '', type: '', city: '', gender: '', age: '', experience: '' };
  const job = { id: 1, title: 'بازیگر نقش اصلی مرد برای فیلم کوتاه', group: 'acting', type: 'job', city: 'تهران', gender: 'male', ages: ['young'], experience: 'experienced', image: '/images/jobs/call-02.webp', remainingDays: 20, closesOn: '2026-12-01', sample: true, recommended: false };
  const options = { groups: [{ value: 'acting', label: 'بازیگری و اجرا' }], types: [{ value: 'job', label: 'موقعیت شغلی' }], cities: [{ value: 'تهران', label: 'تهران' }], genders: [{ value: 'male', label: 'مرد' }], ages: [{ value: 'young', label: 'جوان' }], experience: [{ value: 'experienced', label: 'با تجربه' }] };
  let application = null;
  const mockAPI = (url, method, data) => {
    const route = new URL(url, base).pathname.replace('/api/v1', '');
    if (route === '/me') return me;
    if (route === '/me/preferences') { me.preferences = data; return data; }
    if (route === '/specialties' || route === '/notifications') return [];
    if (route === '/catalog/profile-types') return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../backend/internal/catalog/data/profile-types.json'), 'utf8'));
    if (route === '/catalog/specialty-groups') return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../backend/internal/catalog/data/specialty-groups.json'), 'utf8'));
    if (route === '/jobs') return { items: [job], total: 1, hasMore: false, options, filters, personal: { ...filters, groups: [], incomplete: true }, mode: 'all' };
    if (route === '/jobs/1') return { ...job, organizer: 'گروه هنری نمونه', description: 'این فراخوان نمونه برای نمایش امکانات کست‌یار درج شده است و بیانگر یک پیشنهاد همکاری واقعی نیست.', requirements: 'مشخصات، تخصص‌ها و نمونه‌کارهای مرتبط را در پروفایل خود تکمیل کنید.', application };
    if (route === '/jobs/1/applications' && method === 'POST') return application ||= { id: 17, createdAt: new Date().toISOString() };
    throw new Error('Unexpected mock API: ' + route);
  };
  if (mock) await context.route('**/api/v1/**', async route => {
    const req = route.request();
    const result = mockAPI(req.url(), req.method(), req.postData() ? req.postDataJSON() : null);
    await route.fulfill({ json: result });
  });
  const api = async (endpoint, method = 'GET', data) => {
    if (mock) return mockAPI('/api/v1' + endpoint, method, data);
    const response = await context.request.fetch(base + '/api/v1' + endpoint, { method, data, headers: { 'X-Requested-With': 'Castyar', Origin: base } });
    assert.ok(response.ok(), endpoint + ': ' + response.status() + ' ' + await response.text());
    return response.json();
  };
  const settled = async () => {
    await page.locator('#intro').waitFor({ state: 'hidden' });
    await page.locator('#authScreen').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#jobsResults')?.getAttribute('aria-busy') === 'false');
  };
  const loaded = () => page.waitForFunction(() => document.querySelector('.job-details-content')?.getAttribute('aria-busy') === 'false');
  const close = async () => { await page.keyboard.press('Escape'); await page.locator('#jobDetailsWrap').waitFor({ state: 'detached' }); };
  try {
    if (!mock) {
      const email = 'job-modal-' + Date.now() + '@example.test';
      await api('/auth/register', 'POST', { email, password: 'Job-modal-regression-2026', first: 'Modal', last: 'Artist' });
      const user = await api('/me');
      fs.writeFileSync(path.join(out, 'fixture.json'), JSON.stringify({ email, userID: user.userId }));
    }
    const list = await api('/jobs');
    assert.ok(list.items.length, 'Needs one open call');
    const selected = list.items[0];
    const trigger = page.locator('[data-call-id="' + selected.id + '"] .job-call-open');
    const apply = page.locator('[data-apply-job]');
    for (const [width, height] of [[1440, 1050], [390, 844], [320, 640]]) for (const theme of ['light', 'dark']) {
      await api('/me/preferences', 'PUT', { theme });
      await page.setViewportSize({ width, height });
      await page.goto(base + '/jobs'); await settled();
      await trigger.focus(); await page.keyboard.press('Enter'); await loaded();
      assert.equal(await page.locator('#jobDetailsTitle').textContent(), selected.title);
      assert.ok(await page.locator('.job-details-copy').count());
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      await page.evaluate(() => document.fonts.ready);
      // Wait for the dialog's existing CSS transition, then inspect its bounds.
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.job-details-modal')).opacity === '1');
      const bounds = await page.locator('.job-details-modal').boundingBox();
      assert.ok(bounds.x >= -1 && bounds.x + bounds.width <= width + 1, 'dialog horizontal overflow');
      assert.ok(bounds.y >= -1 && bounds.y + bounds.height <= height + 1, 'dialog vertical overflow');
      const artwork = await page.locator('.job-details-artwork').boundingBox();
      const content = await page.locator('.job-details-content').boundingBox();
      if (width < 640) assert.ok(artwork.y + artwork.height <= content.y, 'artwork overlaps detail text');
      const action = await apply.boundingBox();
      assert.ok(action.y >= 0 && action.y + action.height <= height, 'apply button outside viewport');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      for (let i = 0; i < 9; i++) {
        await page.keyboard.press('Tab');
        assert.ok(await page.evaluate(() => document.querySelector('#jobDetailsWrap [role=dialog]')?.contains(document.activeElement)), 'focus escaped');
      }
      await page.screenshot({ path: path.join(out, `modal-${width}-${theme}.png`) });
      await close();
      assert.ok(await trigger.evaluate(el => el === document.activeElement), 'focus was not restored');
      assert.ok(await page.evaluate(() => !document.body.classList.contains('locked')), 'scroll lock leaked');
    }
    await trigger.click(); await loaded();
    await page.route('**/api/v1/jobs/' + selected.id + '/applications', route => route.fulfill({ status: 503, json: { error: 'خطای آزمایشی؛ دوباره تلاش کنید.' } }), { times: 1 });
    await apply.click(); await page.locator('.job-details-foot [role=alert]').waitFor();
    assert.ok(await apply.isEnabled(), 'failed application cannot retry');
    await apply.click(); await page.locator('.job-details-success').waitFor();
    assert.ok(await apply.isDisabled());
    const saved = await api('/jobs/' + selected.id);
    assert.ok(saved.application?.id, 'application missing from API');
    await close(); await page.reload(); await settled();
    await trigger.click(); await loaded();
    assert.ok(await apply.isDisabled(), 'application forgotten after reload');
    await close();
    await page.route('**/api/v1/jobs/' + selected.id, route => route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' }), { times: 1 });
    await trigger.click(); await page.locator('.job-details-content [role=alert]').waitFor();
    assert.ok(await apply.isDisabled(), 'application enabled before valid detail');
    await page.locator('.job-details-content').getByRole('button', { name: 'تلاش دوباره' }).click(); await loaded();
    await close();
    await page.route('**/api/v1/jobs/' + selected.id, route => route.fulfill({ status: 404, json: { error: 'مهلت فراخوان تمام شده است.' } }), { times: 1 });
    await trigger.click(); await page.locator('.job-details-content [role=alert]').waitFor();
    assert.ok(await apply.isDisabled()); await close();
    await trigger.click(); await loaded();
    await page.locator('#jobDetailsWrap .drawer-scrim').click({ position: { x: 2, y: 2 } });
    await page.locator('#jobDetailsWrap').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    console.log('PASS job modal: responsive, light/dark, keyboard/focus, close/scroll, save/reopen/reload, API errors/retry and expired call. API mode: ' + (mock ? 'mocked (UI only)' : 'live'));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
