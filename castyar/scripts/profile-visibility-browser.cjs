const {chromium}=require('../.cache/qa/node_modules/playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const origin=process.env.SITE_ORIGIN||'https://185.26.32.132';
const out=path.resolve(__dirname,'../.cache/reveal-fix-20261124');fs.mkdirSync(out,{recursive:true});
let browser;
async function invisible(page){return page.locator('.talent-profile .reveal').evaluateAll(es=>es.flatMap(e=>{const s=getComputedStyle(e);return Number(s.opacity)<0.99||s.visibility!=='visible'||s.display==='none'||s.filter!=='none'?[{tag:e.tagName,classes:e.className,opacity:s.opacity,visibility:s.visibility,filter:s.filter}]:[]}))}
(async()=>{browser=await chromium.launch({headless:true});const results=[];
for(const width of [1920,390])for(const motion of ['no-preference','reduce'])for(const plan of ['guest','gold']){
 const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:motion});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 if(plan==='gold')await page.route(origin+'/api/v1/**',route=>{const api=new URL(route.request().url()).pathname.slice('/api/v1'.length);assert.equal(route.request().method(),'GET','This test never mutates account data');let body;
 if(api==='/me')body={userId:'visibility-fixture',handle:'visibility-fixture',plan:'gold',version:1,account:{first:'Visibility',last:'Fixture',gender:'',birth:null,province:'',city:'',email:'',instagram:'',imdb:''},profile:{},preferences:{theme:'light'},entitlements:{id:'gold',canManageProjects:true}};
 if(['/specialties','/notifications','/calls','/projects'].includes(api))body=[];
 if(api==='/site/bookmarks')body={items:[]};return body===undefined?route.continue():route.fulfill({json:body});});
 await page.goto(origin+'/talent/sara-karimi?group=acting',{waitUntil:'networkidle'});if(plan==='gold')await page.locator('.s-auth .s-user').waitFor();await page.waitForTimeout(1400);
 assert(await page.locator('.pf-main .card').count()>=5,'Profile content was not rendered');
 const before=await invisible(page);results.push({width,motion,plan,phase:'initial',invisible:before});console.log(width,motion,plan,'hidden',before.length);
 if(process.env.VISIBILITY_DIAGNOSE==='1'){if(width===1920&&motion==='no-preference')await page.screenshot({path:path.join(out,'before-'+plan+'.png'),fullPage:true});await context.close();continue}
 assert.deepEqual(before,[],'SSR profile content is hidden by animation CSS');
 await page.evaluate(()=>scrollTo({top:document.body.scrollHeight,behavior:'instant'}));await page.waitForTimeout(100);assert.deepEqual(await invisible(page),[],'Scrolling must not be required to reveal content');
 await page.locator('.pf-specialties a[href*=directing]').click();await page.waitForURL('**group=directing');await page.waitForTimeout(1400);assert.deepEqual(await invisible(page),[],'Specialty navigation hid profile content');
 await page.goto(origin+'/talent/farhad-amini?group=acting',{waitUntil:'networkidle'});await page.waitForTimeout(1400);assert.deepEqual(await invisible(page),[],'Other artist content is hidden');assert(await page.locator('.mem').count()===2);
 assert.deepEqual(errors,[]);if(width===1920&&motion==='no-preference'&&plan==='gold'){await page.goto(origin+'/talent/sara-karimi?group=acting',{waitUntil:'networkidle'});await page.waitForTimeout(1400);await page.screenshot({path:path.join(out,'fixed-sara-gold-desktop.png'),fullPage:true})}await context.close();
}
if(process.env.VISIBILITY_DIAGNOSE!=='1')for(const width of [1920,390]){const context=await browser.newContext({viewport:{width,height:1000},javaScriptEnabled:false,reducedMotion:'no-preference'});const page=await context.newPage();await page.goto(origin+'/talent/sara-karimi?group=acting',{waitUntil:'networkidle'});await page.waitForTimeout(1400);const missing=await invisible(page);assert.deepEqual(missing,[],'Server-rendered content must remain readable without JavaScript');results.push({width,motion:'no-preference',plan:'no-javascript',invisible:missing});await context.close()}
fs.writeFileSync(path.join(out,process.env.VISIBILITY_DIAGNOSE==='1'?'before.json':'verification.json'),JSON.stringify(results,null,2));await browser.close();console.log(process.env.VISIBILITY_DIAGNOSE==='1'?'Diagnostic saved':'PASS: visible profile sections with normal/reduced motion, guest/gold, desktop/mobile, specialty navigation and JavaScript disabled')})().catch(async e=>{console.error(e);if(browser)await browser.close();process.exitCode=1});
