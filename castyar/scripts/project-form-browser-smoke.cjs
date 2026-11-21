// Browser fixtures intercept API calls; this never writes production accounts or projects.
const {chromium, expect} = require('../.cache/qa/node_modules/playwright/test');
const assert = require('node:assert/strict');
const cfg = require('../backend/internal/httpapi/project-catalog.json');
const plans = require('../backend/internal/membership/plans.json');
const catalog = require('../backend/internal/catalog/data/profile-types.json');
const specialties = require('../backend/internal/catalog/data/specialty-groups.json');
const locations = require('../frontend/public/data/iran/locations.json');
const base = process.env.PROJECT_FORM_URL || 'http://127.0.0.1:3107';
(async () => {
 const browser = await chromium.launch({headless:true});
 try {
  for (const scenario of ['dates','optional','edit']) {
   const context=await browser.newContext({viewport:{width:390,height:844},ignoreHTTPSErrors:true});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   let saved;
   const existing={id:1,version:3,type:'casting',owner:'personal',ownerName:'آرش رحیمی',name:'پروژه آزمایشی',summary:'خلاصه پروژه آزمایشی',genre:cfg.genres[0],province:'تهران',city:'تهران',start:'1405/09/01',end:'1405/10/01',desc:'',status:'active',regNo:'',members:'',leader:'',coverId:0,documentId:0,callCount:0,applicationCount:0,createdAt:new Date().toISOString()};
   await context.route('**/api/v1/**',async route=>{
    const req=route.request(),p=new URL(req.url()).pathname.replace('/api/v1','');const send=json=>route.fulfill({json});
    if(p==='/me')return send({handle:'arash_rahimi',account:{first:'آرش',last:'رحیمی',birth:null,gender:'male',province:'تهران',city:'تهران',email:'',instagram:'',imdb:''},profile:{nid:'',langs:[],appearance:{},gallery:[],awards:[],personalSkills:[],profileSaved:{}},plan:'gold',entitlements:plans.find(p=>p.id==='gold'),preferences:{theme:'light'},version:1,loginPhone:'09120000000',nidOk:false});
    if(p==='/auth/config')return send({mode:'phone',allowPassword:false,csrfToken:'fixture'});
    if(p==='/catalog/profile-types')return send(catalog);
    if(p==='/catalog/specialty-groups')return send(specialties);
    if(p==='/projects/config')return send(cfg);
    if(p==='/groups')return send(null);
    if(p==='/projects'||p==='/projects/1'){
     if(req.method()==='GET')return send(scenario==='edit'?[existing]:[]);
     saved=req.postDataJSON();return send({id:1,version:4});
    }
    if(p==='/notifications/inbox')return send({items:[],unread:0,next:''});
    return send([]);
   });
   await page.goto(base+(scenario==='edit'?'/projects/1/edit':'/projects/new'));
   await page.locator('#intro').waitFor({state:'hidden'});
   await page.locator('[data-type=casting]').click();await page.locator('[data-workspace-next]').click();
   const personal=page.locator('label').filter({has:page.locator('[data-owner=personal]')});
   await expect(personal.locator('small').first()).toHaveText('کاربر کست‌یار');await expect(personal.getByLabel('نام و نام خانوادگی')).toHaveText('آرش رحیمی');
   await expect(personal.getByLabel('یوزرنیم حساب')).toHaveText('@arash_rahimi');
   await expect(page.locator('[data-owner=group]')).toBeDisabled();
   await page.locator('[data-workspace-next]').click();
   const province=page.locator('[data-f=province]'),city=page.locator('[data-f=city]');
   assert.equal(await province.locator('option').count(),32);
   await expect(page.getByText('وضعیت پروژه',{exact:true})).toHaveCount(0);
   if(scenario==='edit') {
    await expect(province).toHaveValue('تهران');await expect(city).toHaveValue('تهران');
    await expect(page.locator('[data-f=end]')).toContainText('دی');
   } else {
    await expect(city).toBeDisabled();
    await page.locator('[data-f=name]').fill('پروژه آزمایشی');await page.locator('[data-f=summary]').fill('خلاصه پروژه آزمایشی');await page.locator('[data-f=genre]').selectOption(cfg.genres[0]);
    for(const row of locations){await province.selectOption(row.name);assert.equal(await city.locator('option').count(),row.cities.length+1);}
    await province.selectOption('تهران');await city.selectOption('تهران');
    await province.selectOption('فارس');await expect(city).toHaveValue('');await expect(page.locator('[data-workspace-next]')).toBeDisabled();
    await city.selectOption('شیراز');
   }
   const pick=async(field,year,month,day)=>{
    await page.locator(`[data-f=${field}]`).click();const dialog=page.getByRole('dialog');
    await dialog.getByLabel('سال',{exact:true}).selectOption(String(year));await dialog.getByLabel('ماه',{exact:true}).selectOption(String(month));
    await dialog.locator(`[data-day="${day}"]`).click();await expect(dialog).toHaveCount(0);
   };
   if(scenario==='dates'){
    await pick('start',1404,12,29);await pick('end',1404,12,28);
    await expect(page.locator('[data-workspace-next]')).toBeDisabled();await expect(page.locator('p[role=alert]')).toContainText('پایان');
    await page.locator('[data-f=start]').click();let dialog=page.getByRole('dialog');
    assert.equal(await dialog.locator('[data-day="30"]').count(),0);
    await dialog.getByLabel('سال',{exact:true}).selectOption('1403');assert.equal(await dialog.locator('[data-day="30"]').count(),1);
    await dialog.getByLabel('بستن تقویم').click();
    await pick('end',1405,1,1);
    // Keyboard opening, month navigation and escape preserve the draft.
    await page.locator('[data-f=end]').focus();await page.keyboard.press('Enter');dialog=page.getByRole('dialog');
    await dialog.getByLabel('ماه بعد',{exact:true}).click();await expect(dialog.getByLabel('ماه',{exact:true})).toHaveValue('2');
    await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
   } else if(scenario==='edit'){
    await page.locator('[data-f=end]').click();await page.getByRole('button',{name:'پاک کردن تاریخ'}).click();
   }
   await page.setViewportSize({width:320,height:800});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.locator('[data-workspace-next]').click();await page.locator('[data-workspace-next]').click();
   await expect(page.getByText('پروژه «پروژه آزمایشی» ذخیره شد')).toBeVisible();
   assert.equal(saved.data.status,'active');assert.equal(saved.data.ownerName,'آرش رحیمی');
   assert.equal(saved.data.end,scenario==='dates'?'1405/01/01':'');
   assert.equal(saved.data.province,scenario==='edit'?'تهران':'فارس');assert.equal(saved.data.city,scenario==='edit'?'تهران':'شیراز');
   if(scenario==='optional')assert.equal(saved.data.start,'');
   if(scenario==='edit')assert.equal(saved.version,3);
   assert.deepEqual(errors,[]);console.log('PASS project form:',scenario);await context.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
