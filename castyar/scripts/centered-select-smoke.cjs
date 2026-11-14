// Isolated browser fixtures: no real login, SMS or production writes.
const {chromium} = require('../.cache/qa/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.CLEANUP_URL || 'http://127.0.0.1:8080';
const catalog = name => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../backend/internal/catalog/data', name)));
const plans = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../backend/internal/membership/plans.json')));
(async()=>{
 const browser=await chromium.launch({headless:true});
 const context=await browser.newContext(), page=await context.newPage(), errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const profile={avatar:'',langs:['فارسی'],otherLang:'',appearance:{height:'',weight:'',hair:'',eyes:''},personalSkills:[],specialAppearanceStatus:'no',specialAppearance:'',biography:'',profileSaved:{specialAppearance:false,biography:false,otherLang:false},awards:[],gallery:[],nid:''};
 const me={account:{first:'آرش',last:'رحیمی',gender:'male',birth:null,province:'تهران',city:'تهران',email:'',instagram:'',imdb:''},profile,version:1,plan:'gold',entitlements:plans.find(p=>p.id==='gold'),loginEmail:'',loginPhone:'09120000000',handle:'test_artist',nidOk:false,preferences:{theme:'light'}};
 let lastFilters;
 await context.route('**/api/v1/**',async route=>{
  const url=new URL(route.request().url()), p=url.pathname.slice('/api/v1'.length);
  let json;
  if(p==='/me')json=me;
  else if(p==='/specialties'||p==='/notifications')json=[];
  else if(p==='/catalog/profile-types')json=catalog('profile-types.json');
  else if(p==='/catalog/specialty-groups')json=catalog('specialty-groups.json');
  else if(p==='/dashboard')json={invitations:0,applications:0};
  else if(p==='/groups')json=null;
  else if(p==='/jobs'){
   lastFilters=url.searchParams;
   json={items:[],total:0,hasMore:false,mode:'all',personal:{groups:[],incomplete:true},options:{groups:[{value:'acting',label:'بازیگری'}],types:[{value:'job',label:'موقعیت شغلی'}],cities:[],genders:[],ages:[],experience:[]}};
  } else {await route.fulfill({status:404,json:{error:'unhandled fixture'}});return;}
  await route.fulfill({json});
 });
 async function centered(selector,width,height){
  const element=page.locator(selector); await element.waitFor();
  await page.waitForTimeout(550);
  const box=await element.boundingBox();
  assert.ok(Math.abs(box.x+box.width/2-width/2)<2,JSON.stringify(box));
  assert.ok(Math.abs(box.y+box.height/2-height/2)<2,JSON.stringify(box));
  assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1);
 }
 try{
  for(const width of [1440,390,320]){
   const height=900;await page.setViewportSize({width,height});await page.goto(base+'/account');
   await page.locator('#authScreen').waitFor({state:'hidden'});await page.locator('#intro').waitFor({state:'hidden'});
   await page.locator('#acc-province').click();await centered('.centered-select-dialog',width,height);
   await page.getByRole('textbox',{name:'جستجو در گزینه‌ها'}).fill('فارس');
   await page.getByRole('option',{name:'فارس',exact:true}).click();
   await page.waitForTimeout(100);
   assert.equal(await page.locator('#acc-province').innerText(),'فارس');
   assert.equal(await page.locator('#acc-province-native').inputValue(),'فارس');
   await page.locator('#acc-city').click();await centered('.centered-select-dialog',width,height);
   assert.ok(await page.getByRole('option').count()>0);await page.keyboard.press('Escape');
   assert.equal(await page.locator('#acc-city').evaluate(el=>el===document.activeElement),true);
   // Nested calendar picker closes independently and restores focus.
   await page.locator('#birthBtn').click();
   await page.locator('#calMonth').click();await centered('.centered-select-dialog',width,height);
   await page.keyboard.press('Escape');assert.equal(await page.locator('#calWrap').getAttribute('aria-hidden'),'false');
   await page.keyboard.press('Escape');
   await page.locator('#userBtn').click();await centered('#userMenu .header-menu',width,height);
   await page.getByRole('button',{name:'بستن منوی کاربر'}).click();
   assert.equal(await page.locator('#userMenu').getAttribute('aria-hidden'),'true');
   await page.locator('#notifBtn').click();await centered('#notificationMenu .header-menu',width,height);
   await page.keyboard.press('Escape');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   // Use a fresh navigation to discard unsaved fixture account edits.
   await page.goto(base+'/jobs');await page.locator('#job-filter-type').waitFor();
   await page.locator('#job-filter-type').click();await centered('.centered-select-dialog',width,height);
   await page.getByRole('option',{name:'موقعیت شغلی',exact:true}).focus();
   await page.keyboard.press('Enter');await page.waitForTimeout(400);assert.equal(lastFilters.get('type'),'job');
   assert.equal(await page.locator('.job-call-card').count(),0);
   if(width===390){await page.locator('#job-filter-type').click();await page.screenshot({path:path.resolve(__dirname,'../artifacts/centered-select-mobile.png')});await page.keyboard.press('Escape');}
  }
  assert.deepEqual(errors,[]);console.log('PASS: centered dropdowns at 1440/390/320px; search, native values, dependent cities, keyboard, focus, nested calendar, header menus, real filter events and empty jobs.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
