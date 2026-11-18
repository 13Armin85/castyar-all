const {chromium, expect} = require('../.cache/qa/node_modules/playwright/test');
const assert = require('node:assert/strict');
const catalog = require('../backend/internal/catalog/data/profile-types.json');
const groups = require('../backend/internal/catalog/data/specialty-groups.json');
const plans = require('../backend/internal/membership/plans.json');
(async () => {
 const browser = await chromium.launch({headless:true});
 try {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  const page = await context.newPage(), errors=[];
  page.on('pageerror', error=>{errors.push(error.message);console.error(error.message)});
  let verified=false, failed=true, devices=0, checks=0;
  await context.route('**/api/v1/**', async route=>{
   const p=new URL(route.request().url()).pathname.replace('/api/v1','');
   const send=json=>route.fulfill({json});
   if(p.includes('/sessions/')) {devices++;return send({sessions:[]});}
   if(p==='/me')return send({account:{first:'آرش',last:'رحیمی',province:'تهران',city:'تهران',birth:null,gender:'male',email:'',instagram:'',imdb:''},profile:{nid:'0010007709',langs:[],appearance:{},gallery:[],awards:[],personalSkills:[],profileSaved:{}},plan:'gold',entitlements:plans.find(p=>p.id==='gold'),preferences:{theme:'light'},version:1,loginPhone:'09120000000',nidOk:verified});
   if(p==='/notifications/inbox')return send({items:[],unread:0});
   if(p==='/me/identity') {
    checks++;assert.deepEqual(route.request().postDataJSON(),{nid:'0010007709'});
    if(failed)return route.fulfill({status:503,json:{error:'سرویس موقتاً در دسترس نیست'}});
    verified=true;return send({nidOk:true});
   }
   if(p==='/auth/config')return send({mode:'phone',allowPassword:false,provider:'central'});
   if(p==='/catalog/profile-types')return send(catalog);
   if(p==='/catalog/specialty-groups')return send(groups);
   return send([]);
  });
  await page.goto(process.env.CASTYAR_URL||'http://127.0.0.1:13200/account');
  await page.locator('#intro').waitFor({state:'hidden'});
  await expect(page.locator('#connectedDevicesTitle')).toHaveCount(0);
  await expect(page.locator('#idState')).toContainText('تأیید نشده');
  await page.locator('#nidBtn').click();
  await expect(page.getByText('سرویس موقتاً در دسترس نیست',{exact:true})).toBeVisible();
  await expect(page.locator('#idState')).toContainText('تأیید نشده');
  failed=false;
  await page.locator('#nidBtn').click();
  await expect(page.locator('#idState')).toContainText('تأیید شده');
  await expect(page.locator('#nidBtn')).toBeDisabled();
  await page.reload();
  await expect(page.locator('#idState')).toContainText('تأیید شده');
  await page.locator('#nidInput').fill('0010007701');
  await expect(page.locator('#idState')).toContainText('تأیید نشده');
  assert.equal(checks,2);assert.equal(devices,0);assert.deepEqual(errors,[]);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('PASS: no device UI/network requests; identity failure, success, reload persistence, ID edits and mobile.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
