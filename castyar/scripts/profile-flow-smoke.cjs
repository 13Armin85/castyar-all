// Local real password signup + profile save, or read-only live UI with mocked session.
const { chromium } = require('../.cache/qa/node_modules/playwright');
const assert = require('node:assert/strict');
const types = require('../backend/internal/catalog/data/profile-types.json');
const groups = require('../backend/internal/catalog/data/specialty-groups.json');
(async () => {
  const base = process.env.CASTYAR_URL || 'http://127.0.0.1:13000';
  const mock = process.env.PROFILE_FLOW_MOCK === 'true';
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let me = { account: {first:'',last:'',gender:'',birth:null,province:'',city:'',email:'',instagram:'',imdb:''}, profile: {}, version:1, plan:'free', loginEmail:'', preferences:{theme:'light'} };
  let signedIn = false, phoneRequest;
  if (mock) await context.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()), p = url.pathname.replace('/api/v1','');
    const respond = (json,status=200) => route.fulfill({json,status});
    if (p === '/auth/config') return respond({mode:'phone',allowPassword:false});
    if (p === '/auth/phone/start') { phoneRequest=route.request().postDataJSON(); return respond({expiresAt:new Date(Date.now()+120000).toISOString(),resendAfterSeconds:60}); }
    if (p === '/auth/phone/verify') { signedIn=true; return respond({registered:true}); }
    if (p === '/me') return respond(me,signedIn?200:401);
    if (p === '/catalog/profile-types') return respond(types);
    if (p === '/catalog/specialty-groups') return respond(groups);
    if (p === '/specialties' && route.request().method()==='POST') return respond({...route.request().postDataJSON(),id:1,saved:true});
    if (p === '/specialties' || p === '/notifications') return respond([]);
    if (p === '/me/profile') { const body=route.request().postDataJSON(); me.profile=body.profile; me.version++; return respond({version:me.version}); }
    return respond({});
  });
  try {
    await page.goto(base+'/profile');
    await page.locator('#authScreen').waitFor({state:'visible'});
    if (mock) {
      await page.getByRole('button',{name:'حساب ندارم؛ ثبت‌نام',exact:true}).click();
      assert.equal(await page.locator('#phoneAuthForm input').count(),1);
      await page.locator('#authPhone').fill('09123456789');
      await page.locator('#phoneAuthForm button[type=submit]').click();
      await page.locator('#authOTP').fill('00123');
      await page.locator('#phoneAuthForm button[type=submit]').click();
      assert.deepEqual(phoneRequest,{phone:'09123456789',purpose:'registration'});
    } else {
      if (await page.getByRole('button',{name:'ورود با روش قبلی',exact:true}).isVisible()) await page.getByRole('button',{name:'ورود با روش قبلی',exact:true}).click();
      await page.locator('#authSwitch').click();
      assert.equal(await page.locator('#authForm input').count(),2);
      await page.locator('[name=email]').fill(`profile-flow-${Date.now()}@example.test`);
      await page.locator('[name=password]').fill('Profile-flow-smoke-2026');
      const registered = page.waitForResponse(r=>r.url().endsWith('/auth/register')&&r.request().method()==='POST');
      await page.locator('#authForm button[type=submit]').click();
      const response = await registered;
      assert.equal(response.status(),201,await response.text());
    }
    await page.locator('#authScreen').waitFor({state:'hidden'});
    assert.equal(await page.locator('#onboardingForm').count(),0);
    await page.locator('#intro').waitFor({state:'hidden'});
    for (const width of [390,1440]) {
      await page.setViewportSize({width,height:1000});
      assert.deepEqual(await page.locator('#profilePage h2').allTextContents(),['تصویر پروفایل','نوع پروفایل و زیرمجموعه','بیوگرافی','افتخارات و جوایز','گالری عمومی']);
      assert.equal(await page.locator('[data-catalog=fields],[data-catalog=group]').count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.locator('#profile-type').selectOption('2');
    await page.locator('[data-catalog=type] [role=checkbox]').first().click();
    await page.locator('#biography').fill('Profile flow verification');
    const saved = page.waitForResponse(r=>r.url().endsWith('/me/profile')&&r.request().method()==='PUT');
    await page.locator('#saveProfile').click();
    assert.equal((await saved).status(),200,'classification must save without hidden required fields');
    await page.waitForFunction(()=>document.querySelector('#saveProfile').disabled);
    if (!mock) await page.reload();
    await page.locator('#profile-type').waitFor();
    assert.equal(await page.locator('#profile-type').inputValue(),'2');
    await page.locator('.nav [data-nav=skills]').click();
    await page.locator('#addSpecialty').click();
    await page.locator('[data-job-group=acting]').click();
    assert.ok(await page.locator('[data-role-tag]').count()>0);
    await page.locator('[data-role-tag]').first().click();
    await page.locator('#skillNext').click();
    await page.locator('#skillSheet .skill-sheet[data-step="2"]').waitFor();
    assert.ok(await page.locator('#skillSheet .appearance-grid').count()>0);
    assert.deepEqual(errors,[]);
    console.log(`PASS: credentials-only signup, no onboarding, five profile sections, classification save, existing specialty wizard. ${mock?'Mock session/API; no real SMS or production records changed.':'Real local account and API.'}`);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
