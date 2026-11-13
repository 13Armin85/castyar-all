// UI contract tests with isolated browser fixtures; never logs in or sends SMS.
const { chromium } = require('../.cache/qa/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.REFERENCE6_URL || 'http://127.0.0.1:3000';
const catalog = name => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../backend/internal/catalog/data', name)));
const plans = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../backend/internal/membership/plans.json')));
const output = path.resolve(__dirname, '../artifacts/upload-progress');
fs.mkdirSync(output, {recursive:true});
(async () => {
 const browser = await chromium.launch({headless:true});
 try {
  for (const plan of ['silver']) {
   const context = await browser.newContext({viewport:{width:1440,height:1000}});
   const page = await context.newPage(), errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   const entitlements=plans.find(p=>p.id===(plan==='expired'?'free':plan));
   const profile={avatar:'',langs:['فارسی'],otherLang:'',appearance:{height:'',weight:'',hair:'',eyes:''},personalSkills:[],specialAppearanceStatus:'no',specialAppearance:'',biography:'',profileSaved:{specialAppearance:false,biography:false,otherLang:false},awards:[],gallery:[],nid:''};
   const me={account:{first:'آرش',last:'رحیمی',gender:'male',birth:null,province:'تهران',city:'تهران',email:'',instagram:'',imdb:''},profile,version:1,plan,previousPlan:'gold',planExpiresAt:null,planRemainingDays:plan==='gold'||plan==='silver'?325:null,entitlements,loginEmail:'',loginPhone:'09120000000',userId:'00000000-0000-0000-0000-000000000001',nidOk:false,preferences:{theme:'light'}};
   let mediaID=100, failUpload=false;
   me.handle='owner_artist';
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
   let group=plan==='expired'?{name:'گروه آزمایشی',topic:'تئاتر',city:'تهران',year:1400,instagram:'',travel:false,cover:[{id:1,url:'/images/jobs/call-01.webp',name:'cover',done:true}],images:[],videos:[],members:[],status:'approved',version:1}:null;
   const specialty=id=>({id,group:'acting',roles:['بازیگر'],step:4,saved:true,actor:profile,abilities:[],experience:'interested',experiences:[],resume:'',resumeSaved:false,travel:'no',images:[],videos:[],status:'submitted',filters:{}});
   const records=plan==='expired'?[specialty(1),specialty(2)]:[];
   const call={id:1,title:'دعوت به تماشای نمایش',group:'acting',type:'invitation',city:'تهران',gender:'any',ages:['young'],experience:'beginner',image:'/images/jobs/call-01.webp',remainingDays:5,closesOn:'2026-12-01',sample:true,recommended:true,invited:false,applicationStatus:'',attendance:true};
   await context.route('**/api/v1/**', async route=>{
    const url=new URL(route.request().url()),p=url.pathname.slice('/api/v1'.length);
    let json;
    if(p==='/me') json=me;
    else if(p==='/specialties') json=records;
    else if(p==='/notifications') json=[];
    else if(p==='/catalog/profile-types') json=catalog('profile-types.json');
    else if(p==='/catalog/specialty-groups') json=catalog('specialty-groups.json');
    else if(p==='/dashboard') json={invitations:3,applications:2};
    else if(p==='/history') json=[{id:1,title:'ایجاد حساب کاربری',description:'حساب آزمایشی',icon:'user-plus',createdAt:'2026-11-13T10:00:00Z'}];
    else if(p==='/auth/config') json={mode:'phone',provider:'central',allowPassword:false,csrfToken:'fixture'};
    else if(p==='/members/member_artist') json={profileId:42,name:'عضو آزمایشی',handle:'member_artist'};
    else if(p==='/members/owner_artist') json={profileId:1,name:'آرش رحیمی',handle:'owner_artist'};
    else if(p==='/me/handle') {
     const body=route.request().postDataJSON();
     if(body.handle==='taken_artist') {await route.fulfill({status:409,json:{error:'این آیدی قبلاً انتخاب شده است'}});return;}
     assert.equal(body.expectedHandle,me.handle);me.handle=body.handle;json={handle:me.handle};
    }
    else if(p==='/avatar') {await new Promise(resolve=>setTimeout(resolve,1800));json={name:'avatar.png',url:'/api/v1/avatar/fixture',done:true};}
    else if(p==='/me/profile') json={version:2};
    else if(p==='/groups') { if(route.request().method()==='PUT') {group={...route.request().postDataJSON(),status:'review',version:1}} json=group; }
    else if(p==='/media') { assert.equal(route.request().headers()['x-castyar-csrf'],'fixture'); await new Promise(resolve=>setTimeout(resolve,1800)); if(failUpload){await route.fulfill({status:500,json:{error:'Upload fixture failed'}});return;} mediaID++;json={id:mediaID,name:'fixture.png',url:'/api/v1/media/'+mediaID,done:true};}
    else if(p.startsWith('/media/')) {await route.fulfill({contentType:'image/png',body:png});return}
    else if(p==='/jobs/1') json={...call,attendance:false,organizer:'گروه نمونه',description:'تست فرم حضور',requirements:'',application:null,requiresPlan:false,workflow:{project:'نمایش آزمایشی',schema:{attendance:false,fee:0,note:'شرایط حضور',fields:[{key:'photo',title:'عکس',type:'image',hint:'',min:1,max:3}]},invited:false,canSend:true,payload:{values:{fullName:'آرش رحیمی',phone:'09120000000'},files:{},consent:false},version:0,status:'',revised:false,revisionKey:'',events:[]}};
    else if(p==='/jobs') json={items:plan==='silver'?[call]:[],filters:{},personal:{groups:[],incomplete:true},options:{groups:[],types:[{value:'invitation',label:'دعوت'}],cities:[],genders:[],ages:[],experience:[]},total:plan==='silver'?1:0,hasMore:false,mode:'all'};
    else {await route.fulfill({status:404,json:{error:'unhandled fixture'}});return}
    await route.fulfill({json});
   });

   await page.goto(base+'/profile');
   await page.locator('#authScreen').waitFor({state:'hidden'});
   await page.locator('#intro').waitFor({state:'hidden'});
   const photo={name:'photo.png',mimeType:'image/png',buffer:png};
   for (const kind of ['gallery','awards']) {
    await page.locator(`[data-up=${kind}] input[type=file]`).setInputFiles(photo);
   }
   await page.locator('#avatarInput').setInputFiles(photo);
   await page.locator('#cropDone').click();
   await page.locator('#saveProfile').click();
   for (const kind of ['gallery','awards']) {
    const bar=page.locator(`[data-up=${kind}] [role=progressbar]`);
    await bar.waitFor();
    assert.ok(Number(await bar.getAttribute('aria-valuenow'))<100);
    assert.match(await bar.locator('small').innerText(),/بارگذاری|پردازش/);
    assert.notEqual(await bar.locator('..').locator('img').evaluate(el=>getComputedStyle(el).filter),'none');
    await page.screenshot({path:path.join(output,kind+'.png'),fullPage:true});
    await bar.waitFor({state:'detached'});
   }
   const avatar=page.locator('.avatar-upload-preview [role=progressbar]');
   await avatar.waitFor();
   await avatar.waitFor({state:'detached'});
   await page.locator('#saveProfile').getByText('ذخیره تغییرات').waitFor();
   await page.locator('[data-nav=groups]').click();
   await page.locator('[data-testid=add-group]').click();
   await page.locator('#g-name').fill('گروه آزمایشی');
   await page.locator('#g-year').selectOption('1400');
   await page.locator('#g-topic').selectOption('تئاتر');
   await page.locator('#g-city').selectOption('تهران');
   await page.locator('#groupSheet .skill-sheet-footer .btn-accent').click();
   const cover=page.locator('#groupSheet .skill-media').nth(0);
   failUpload=true;
   await cover.locator('input').setInputFiles(photo);
   await cover.locator('[role=progressbar]').waitFor();
   assert.equal(await page.locator('#groupSheet .skill-sheet-footer .btn-accent').isDisabled(),true);
   await cover.locator('[role=progressbar]').waitFor({state:'detached'});
   assert.equal(await cover.locator('.thumb').count(),0);
   failUpload=false;
   await cover.locator('input').setInputFiles(photo);
   const bar=cover.locator('[role=progressbar]');
   await bar.waitFor();
   assert.ok(Number(await bar.getAttribute('aria-valuenow'))<100);
   await page.setViewportSize({width:390,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:path.join(output,'group-mobile.png'),fullPage:true});
   await bar.waitFor({state:'detached'});
   assert.equal(await cover.locator('.thumb img').count(),1);
   await page.setViewportSize({width:1440,height:1000});
   await page.locator('#groupSheet .skill-sheet-header .icon-btn').click();
   await page.locator('[data-nav=jobs]').click();
   await page.locator('.job-call-card').first().click();
   await page.locator('[data-testid=apply-call]').click();
   const callMedia=page.locator('[data-call-media=photo]');
   await callMedia.locator('input[type=file]').setInputFiles(photo);
   await callMedia.locator('[role=progressbar]').waitFor();
   assert.ok(Number(await callMedia.locator('[role=progressbar]').getAttribute('aria-valuenow'))<100);
   await callMedia.locator('[role=progressbar]').waitFor({state:'detached'});
   assert.equal(await callMedia.locator('.thumb img').count(),1);
   assert.deepEqual(errors,[]);
   console.log('PASS: gallery, awards, avatar, group and call loading; previews, server wait, errors, retry, CSRF and mobile.');
   await context.close();
  }
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1)});
