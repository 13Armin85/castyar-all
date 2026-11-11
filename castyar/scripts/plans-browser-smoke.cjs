// Serve the built Next frontend; all sessions/uploads are mocked. Never sends SMS.
const {chromium}=require('../.cache/qa/node_modules/playwright');
const assert=require('node:assert/strict');
const plans=require('../backend/internal/membership/plans.json');
const types=require('../backend/internal/catalog/data/profile-types.json');
const groups=require('../backend/internal/catalog/data/specialty-groups.json');
(async()=>{
 const base=process.env.CASTYAR_URL||'http://127.0.0.1:13100';
 const browser=await chromium.launch({headless:true});
 try {
  for(const plan of plans){
   const ctx=await browser.newContext({viewport:{width:1440,height:1000}}),page=await ctx.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   const actor={avatar:'',langs:['فارسی'],appearance:{height:'',weight:'',hair:'',eyes:''},gallery:[],awards:[],personalSkills:[],profileSaved:{},biography:''};
   let submitted=false,id=10,uploads={images:0,videos:0};
   const record={id:1,group:'directing',roles:['کارگردان'],step:4,saved:true,actor,abilities:[],experience:'experienced',experiences:['سینمایی'],resume:'Test resume',resumeSaved:true,travel:'no',images:[],videos:[],filters:{},status:'draft'};
   await ctx.route('**/api/v1/**',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname.replace('/api/v1','');
    const send=json=>route.fulfill({json});
    if(p==='/me')return send({account:{first:'Test',last:'Artist'},profile:actor,plan:plan.id,entitlements:plan,version:1,preferences:{theme:'light'}});
    if(p==='/catalog/profile-types')return send(types);
    if(p==='/catalog/specialty-groups')return send(groups);
    if(p==='/specialties')return send([{...record,status:submitted?'submitted':'draft'}]);
    if(p==='/notifications')return send([]);
    if(p==='/auth/config')return send({mode:'phone'});
    if(p==='/media'&&req.method()==='POST'){
     const kind=u.searchParams.get('kind'); uploads[kind]++;
     id++;
     return send({id,url:`/test-media-${id}.png`,name:'test',done:true});
    }
    return send({});
   });
   await page.goto(base+'/skills');await page.locator('#authScreen').waitFor({state:'hidden'});await page.locator('#intro').waitFor({state:'hidden'});
   assert.equal(await page.locator('#planTag').textContent(),plan.name);
   assert.equal(await page.locator('#viewAs').isDisabled(),true);
   for(const feature of ['projects','groups']) assert.equal(await page.locator(`.nav [data-nav=${feature}]`).isVisible(),plan.id!=='free');
   await page.locator('#addSpecialty').click();
   await page.locator('[data-skill-media=images]').waitFor();
   assert.equal((await page.locator('[data-skill-media=images] .count').innerText()).trim(),`۰ از ${plan.id==='free'?'۵':'۲۰'}`);
   assert.equal((await page.locator('[data-skill-media=videos] .count').innerText()).trim(),plan.id==='free'?'۰ از ۱':'۰');
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6uWQAAAAASUVORK5CYII=','base64');
   const imageCount=plan.specialtyImages+1;
   await page.locator('[data-skill-media=images] input').setInputFiles(Array.from({length:imageCount},(_,i)=>({name:`${i}.png`,mimeType:'image/png',buffer:png})));
   await page.waitForFunction(n=>document.querySelectorAll('[data-skill-media=images] .thumb:not(.loading)').length===n,plan.specialtyImages);
   assert.equal(uploads.images,plan.specialtyImages);
   assert.equal(await page.locator('[data-skill-media=images] input').isDisabled(),true);
   assert.ok((await page.locator('[data-skill-media=images] .up-errors').innerText()).length>0);
   const videoCount=plan.id==='free'?2:6;
   await page.locator('[data-skill-media=videos] input').setInputFiles(Array.from({length:videoCount},(_,i)=>({name:`${i}.webm`,mimeType:'video/webm',buffer:Buffer.from('mock-video')})));
   const accepted=plan.id==='free'?1:6;
   await page.waitForFunction(n=>document.querySelectorAll('[data-skill-media=videos] .thumb:not(.loading)').length===n,accepted);
   assert.equal(uploads.videos,accepted);
   assert.equal(await page.locator('[data-skill-media=videos] input').isDisabled(),plan.id==='free');
   await page.screenshot({path:`castyar/.cache/plans-${plan.id}.png`,fullPage:true});
   await page.locator('#skillSheet [data-close-skill].icon-btn').click();
   submitted=true;await page.reload();await page.locator('#authScreen').waitFor({state:'hidden'});await page.locator('#intro').waitFor({state:'hidden'});
   await page.locator('#addSpecialty').click();
   await page.locator(plan.id==='free'?'#skillUpgrade':'#skillSheet').waitFor();
   await page.keyboard.press('Escape');
   await page.locator('.nav [data-nav=profile]').click();
   assert.match(await page.locator('[data-up=gallery] .count').innerText(),plan.id==='free'?/از ۵/:/از ۲۰/);
   for(const section of ['projects','groups']){
    await page.goto(base+'/'+section);await page.locator('#authScreen').waitFor({state:'hidden'});
    assert.equal(await page.locator('.page h1').innerText(),plan.id==='free'?'داشبورد':section==='projects'?'پروژه و فراخوان':'گروه‌های هنری');
   }
   for(const width of [390,1440]){
    await page.setViewportSize({width,height:1000});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   assert.deepEqual(errors,[]);await ctx.close();
   console.log(`PASS ${plan.id}: reference navigation, specialty gate, image/video limits, gallery and routes.`);
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
