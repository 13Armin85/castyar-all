// UI contract tests with isolated browser fixtures; never logs in or sends SMS.
const { chromium } = require('../.cache/qa/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.REFERENCE6_URL || 'http://127.0.0.1:3000';
const catalog = name => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../backend/internal/catalog/data', name)));
const plans = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../backend/internal/membership/plans.json')));
const output = path.resolve(__dirname, '../artifacts/reference6');
fs.mkdirSync(output, {recursive:true});
(async () => {
 const browser = await chromium.launch({headless:true});
 try {
  for (const plan of ['free','silver','gold','expired']) {
   const context = await browser.newContext({viewport:{width:1440,height:1000}});
   const page = await context.newPage(), errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   const entitlements=plans.find(p=>p.id===(plan==='expired'?'free':plan));
   const profile={avatar:'',langs:['فارسی'],otherLang:'',appearance:{height:'',weight:'',hair:'',eyes:''},personalSkills:[],specialAppearanceStatus:'no',specialAppearance:'',biography:'',profileSaved:{specialAppearance:false,biography:false,otherLang:false},awards:[],gallery:[],nid:''};
   const me={account:{first:'آرش',last:'رحیمی',gender:'male',birth:null,province:'تهران',city:'تهران',email:'',instagram:'',imdb:''},profile,version:1,plan,previousPlan:'gold',planExpiresAt:null,planRemainingDays:plan==='gold'||plan==='silver'?325:null,entitlements,loginEmail:'',loginPhone:'09120000000',userId:'00000000-0000-0000-0000-000000000001',nidOk:false,preferences:{theme:'light'}};
   let mediaID=100;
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
    else if(p==='/groups') { if(route.request().method()==='PUT') {group={...route.request().postDataJSON(),status:'review',version:1}} json=group; }
    else if(p==='/media') {mediaID++;json={id:mediaID,name:'fixture.png',url:'/api/v1/media/'+mediaID,done:true};}
    else if(p.startsWith('/media/')) {await route.fulfill({contentType:'image/png',body:png});return}
    else if(p==='/jobs/1') json={...call,organizer:'گروه نمونه',description:'تست فرم حضور',requirements:'',application:null,requiresPlan:false,workflow:{project:'نمایش آزمایشی',schema:{attendance:true,fee:0,note:'شرایط حضور',fields:[]},invited:false,canSend:true,payload:{values:{fullName:'آرش رحیمی',phone:'09120000000'},files:{},consent:false},version:0,status:'',revised:false,revisionKey:'',events:[]}};
    else if(p==='/jobs') json={items:plan==='silver'?[call]:[],filters:{},personal:{groups:[],incomplete:true},options:{groups:[],types:[{value:'invitation',label:'دعوت'}],cities:[],genders:[],ages:[],experience:[]},total:plan==='silver'?1:0,hasMore:false,mode:'all'};
    else {await route.fulfill({status:404,json:{error:'unhandled fixture'}});return}
    await route.fulfill({json});
   });
   await page.goto(base+'/');
   await page.locator('#authScreen').waitFor({state:'hidden'});
   await page.locator('#intro').waitFor({state:'hidden'});
   assert.match(await page.locator('.dash-hero h1').innerText(),/آرش/);
   assert.equal(await page.locator('[data-nav=projects]').isVisible(),plan==='gold'||plan==='expired');
   assert.equal(await page.locator('[data-nav=groups]').isVisible(),plan!=='free');
   assert.equal(await page.locator('#viewAs').count(),0);
   assert.equal(await page.locator('.expired-banner').count(),plan==='expired'?1:0);
   await page.locator('[data-nav=plans]').click();
   await page.locator('[data-testid=plan-free]').waitFor();
   assert.equal(await page.locator('.plan-card').count(),3);
   await page.locator('#view').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
   await page.screenshot({path:path.join(output,`plans-${plan}.png`),fullPage:true});
   await page.locator('[data-nav=history]').click();
   await page.locator('.hist-timeline li').waitFor();
   if(plan==='free') {
    await page.locator('[data-nav=account]').click();
    assert.equal(await page.locator('#account-handle').inputValue(),'owner_artist');
    await page.locator('#account-handle').fill('taken_artist');
    await page.locator('.handle-form button').click();
    await page.locator('#handle-error').filter({hasText:'قبلاً'}).waitFor();
    await page.locator('#account-handle').fill('New_Artist');
    await page.locator('.handle-form button').click();
    await page.waitForFunction(()=>document.querySelector('#account-handle').value==='new_artist');
    assert.equal(me.handle,'new_artist');
    assert.equal(await page.locator('.handle-form button').isDisabled(),true);
    for(const width of [1440,390,320]) {
     await page.setViewportSize({width,height:1000});
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     await page.screenshot({path:path.join(output,`handle-${width}.png`),fullPage:true});
    }
    await page.setViewportSize({width:1440,height:1000});
   }
   if(plan==='expired') {
    await page.locator('[data-nav=skills]').click();
    await page.locator('#skillsPage').waitFor();
    assert.equal(await page.locator('.is-plan-locked').count(),1);
    assert.equal(await page.locator('[data-edit-specialty="2"]').isDisabled(),true);
    await page.locator('[data-nav=groups]').click();
    await page.locator('[data-testid=group-card]').waitFor();
    assert.equal(await page.locator('[data-testid=group-card] button').isDisabled(),true);
   }
   if(plan==='silver') {
    await page.locator('[data-nav=groups]').click();
    await page.locator('[data-testid=add-group]').click();
    await page.locator('#g-name').fill('گروه تئاتر آینه');
    await page.locator('#g-year').selectOption('1400');
    await page.locator('#g-topic').selectOption('تئاتر');
    await page.locator('#g-city').selectOption('تهران');
    await page.locator('#groupSheet .skill-sheet-footer .btn-accent').click();
    await page.locator('.skill-media').first().waitFor();
    assert.equal(await page.locator('#groupSheet .skill-sheet-footer .btn-accent').isDisabled(),true);
    await page.locator('#groupSheet .skill-media').nth(0).locator('input').setInputFiles({name:'cover.png',mimeType:'image/png',buffer:png});
    await page.locator('#groupSheet .skill-media').nth(0).locator('.thumb').waitFor();
    await page.locator('#groupSheet .skill-media').nth(1).locator('input').setInputFiles({name:'work.png',mimeType:'image/png',buffer:png});
    await page.locator('#groupSheet .skill-media').nth(1).locator('.thumb').waitFor();
    await page.locator('#groupSheet .skill-sheet-footer .btn-accent').click();
    await page.locator('.member-add').click();
    assert.equal(await page.locator('.member-picker-actions .btn-accent').isDisabled(),true);
    await page.locator('#member-pid').fill('missing_artist');
    await page.locator('.member-search-form button[type=submit]').click();
    await page.locator('#member-search-error').filter({hasText:'unhandled'}).waitFor();
    await page.locator('#member-pid').fill('owner_artist');
    await page.locator('.member-search-form button[type=submit]').click();
    await page.locator('#member-search-error').filter({hasText:'سرپرست'}).waitFor();
    await page.locator('#member-pid').fill('member_artist');
    await page.locator('.member-search-form button[type=submit]').click();
    await page.locator('[data-testid=member-match]').waitFor();
    // Editing a resolved handle invalidates the selected identity immediately.
    await page.locator('#member-pid').fill('member_artist2');
    assert.equal(await page.locator('.member-picker-actions .btn-accent').isDisabled(),true);
    await page.locator('#member-pid').fill('member_artist');
    await page.locator('.member-search-form button[type=submit]').click();
    await page.locator('[data-testid=member-match]').waitFor();
    for(const width of [1440,390,320]) {
     await page.setViewportSize({width,height:1000});
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     assert.ok(await page.locator('#groupSheet').evaluate(el=>el.scrollWidth<=el.clientWidth));
     await page.screenshot({path:path.join(output,`member-picker-${width}.png`),fullPage:true});
    }
    await page.setViewportSize({width:1440,height:1000});
    await page.locator('.member-picker-actions .btn-accent').click();
    await page.locator('.member-add').click();
    await page.locator('#member-pid').fill('member_artist');
    await page.locator('.member-search-form button[type=submit]').click();
    await page.locator('#member-search-error').filter({hasText:'قبلاً'}).waitFor();
    await page.locator('.member-picker-actions .btn').last().click();
    await page.locator('#groupSheet .skill-sheet-footer .btn-accent').click();
    await page.locator('.group-pledge input').check();
    await page.locator('#groupSheet .skill-sheet-footer .btn-accent').click();
    await page.locator('[data-testid=group-card]').waitFor();
    assert.equal(group.status,'review');assert.equal(group.members.length,1);
    await page.locator('[data-testid=group-card] button').click();
    await page.keyboard.press('Escape');
    await page.locator('#groupSheet').waitFor({state:'hidden'});
    await page.locator('[data-nav=jobs]').click();
    await page.locator('.job-call-open').first().click();
    await page.locator('[data-testid=apply-call]').click();
    await page.locator('[data-testid=call-registration-phone]').waitFor();
    assert.equal(await page.locator('[data-testid=call-registration-phone]').inputValue(),'09120000000');
    assert.equal(await page.locator('[data-testid=call-registration-phone]').getAttribute('readonly'),'');
    assert.equal(await page.locator('[data-testid=call-registration-name]').getAttribute('readonly'),'');
    assert.ok(await page.locator('[data-testid=call-registration-consent]').isVisible());
    await page.locator('[data-testid=close-call-detail]').click();
   }
   for(const width of [390,320]) {
    await page.setViewportSize({width,height:900});
    await page.goto(base+'/plans');
    await page.locator('#intro').waitFor({state:'hidden'});
    await page.locator('[data-testid=plan-silver]').waitFor();
    const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,items:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.right>innerWidth+1&&getComputedStyle(e).position!=='fixed'}).slice(0,8).map(e=>({tag:e.tagName,cls:e.className,width:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right}))}));
    if(overflow.scroll>width){await page.screenshot({path:path.join(output,`overflow-${plan}-${width}.png`),fullPage:true});console.log(overflow)}
    assert.ok(overflow.scroll<=width,`overflow ${plan} ${width}`);
   }
   assert.deepEqual(errors,[]);
   console.log(`PASS UI fixture: ${plan}; menu, dashboard, plans, history, locks and mobile.`);
   await context.close();
  }
 } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
