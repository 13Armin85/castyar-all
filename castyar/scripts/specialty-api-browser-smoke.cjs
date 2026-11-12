// Exact catalog transport + API-driven wizard. Sessions/uploads are mocked.
const {chromium}=require('../.cache/qa/node_modules/playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const types=require('../backend/internal/catalog/data/profile-types.json');
const groups=require('../backend/internal/catalog/data/specialty-groups.json').data;
const plans=require('../backend/internal/membership/plans.json');
const media=f=>['gallery','video_gallery','file'].includes(f.type);
(async()=>{
 const base=process.env.CASTYAR_URL||'http://127.0.0.1:13100';
 const browser=await chromium.launch({headless:true});
 try{
  for(const plan of plans){
   const ctx=await browser.newContext({viewport:{width:1440,height:1000}}),page=await ctx.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   for(const [path,file] of [['profile-types','profile-types.json'],['specialty-groups','specialty-groups.json']]){
    const response=await ctx.request.get(base+'/api/v1/catalog/'+path);
    assert.equal(response.status(),200);
    assert.deepEqual(await response.body(),fs.readFileSync('castyar/backend/internal/catalog/data/'+file));
   }
   let records=[],nextID=1,mediaID=100,savedBody;
   const profile={langs:[],appearance:{height:'',weight:'',hair:'',eyes:''},gallery:[],awards:[],personalSkills:[],profileSaved:{}};
   await ctx.route('**/api/v1/**',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname.replace('/api/v1',''),send=(json,status=200)=>route.fulfill({json,status});
    if(p==='/me')return send({account:{first:'API',last:'Artist'},profile,plan:plan.id,entitlements:plan,version:1,preferences:{theme:'light'}});
    if(p==='/auth/config')return send({mode:'phone'});
    if(p==='/catalog/profile-types')return send(types);
    if(p==='/catalog/specialty-groups')return send({data:groups});
    if(p==='/notifications')return send([]);
    if(p.startsWith('/specialties')){
     if(req.method()==='GET')return send(records);
     savedBody=req.postDataJSON();const id=p==='/specialties'?nextID++:Number(p.split('/')[2]);
     const value={...savedBody,id,saved:true,status:u.searchParams.get('submit')==='true'?'submitted':'draft',reviewStatus:'review'};
     records=[...records.filter(r=>r.id!==id),value];return send(value);
    }
    if(p==='/media')return send({id:++mediaID,url:'/api/v1/media/'+mediaID,name:'api-photo.png',done:true});
    return send({});
   });
   await page.goto(base+'/skills');await page.locator('#authScreen').waitFor({state:'hidden'});await page.locator('#intro').waitFor({state:'hidden'});await page.locator('#addSpecialty').click();
   assert.equal(await page.locator('[data-job-group]').count(),groups.length);
   const hasMedia=g=>types.find(t=>t.slug===g.profile_type_slug).fields.some(media);
   const tested=plan.id==='free'?[...groups.filter(hasMedia),...groups.filter(g=>!hasMedia(g))]:groups.filter(g=>g.id==='acting');
   for(const g of tested){
    await page.locator(`[data-job-group=${g.id}]`).click();
    assert.equal(await page.locator(`[data-job-group=${g.id}] .job-group-icon`).innerText(),g.icon);
    assert.deepEqual(await page.locator('[data-role-tag]').allTextContents(),g.jobs);
    await page.locator('[data-role-tag]').nth(0).click();
    await page.locator('[data-role-tag]').nth(1).click();
    assert.equal(await page.locator(plan.id==='free'?'[data-role-tag][aria-checked=true]':'[data-role-tag][aria-pressed=true]').count(),plan.id==='free'?1:2);
    await page.locator('#skillNext').click();await page.locator('#skillSheet .skill-sheet[data-step="2"]').waitFor();
    const t=types.find(t=>t.slug===g.profile_type_slug),ordered=[...t.fields].sort((a,b)=>a.sort_order-b.sort_order);
    assert.deepEqual(await page.locator('[data-catalog-field]').evaluateAll(es=>es.map(e=>e.dataset.catalogField)),ordered.filter(f=>!media(f)).map(f=>f.key));
    if(t.subtypes.length){
     const subtypes=page.getByRole('group',{name:'زیرمجموعه‌های '+t.name,exact:true});
     assert.deepEqual(await subtypes.getByRole('checkbox').allTextContents(),t.subtypes.map(s=>s.name));
     await subtypes.getByRole('checkbox').first().click();
    }
    for(const f of ordered.filter(f=>!media(f))){
     const field=page.locator(`[data-catalog-field=${f.key}]`);
     if(f.type==='select'&&f.options?.items){
      assert.deepEqual(await field.locator('option').evaluateAll(es=>es.slice(1).map(e=>({value:e.value,label:e.textContent}))),f.options.items);
     }
     if(f.is_required){
      if(f.type==='multiselect')await field.getByRole('checkbox').first().click();
      else if(f.type==='select')await field.locator('select').selectOption(f.options?.items?.[0].value||'yes');
      else await field.locator('input,textarea').fill('API required answer');
     }
    }
    await page.locator('#skillNext').click();await page.locator('#skillSheet .skill-sheet[data-step="3"]').waitFor();
    assert.deepEqual(await page.locator('[data-schema-section] > h3').allTextContents(),g.schema.map(s=>s.title));
    for(let i=0;i<g.schema.length;i++){
     assert.deepEqual(await page.locator(`[data-schema-section="${i}"] button`).allTextContents(),g.schema[i].items.filter(v=>!v.startsWith('__LABEL__:')));
    }
    if(g.schema.some(s=>s.items.some(v=>!v.startsWith('__LABEL__:'))))await page.locator('[data-schema-section] button').first().click();
    assert.equal(await page.locator('.skill-stepper li').count(),hasMedia(g)?4:3);
    if(hasMedia(g)){
     await page.locator('#skillNext').click();await page.locator('#skillSheet .skill-sheet[data-step="4"]').waitFor();
     assert.deepEqual(await page.locator('[data-catalog-field]').evaluateAll(es=>es.map(e=>e.dataset.catalogField)),ordered.filter(media).map(f=>f.key));
    }else{
     assert.equal(await page.locator('#skillNext').innerText(),'تکمیل و ارسال');
     assert.equal(await page.getByText('برای این تخصص فایل دیگری تعریف نشده است.',{exact:false}).count(),0);
    }
    assert.equal(savedBody.catalog.typeId,t.id);
    if(g.id==='acting'){
     assert.match(await page.locator('[data-catalog-field=photo_gallery] small').first().innerText(),/۵۰/);
     for(const width of [390,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
    }
    if(g===tested.at(-1)){
     await page.locator('#skillNext').click();await page.locator('#skillSheet').waitFor({state:'hidden'});
    }else{
     for(let i=0;i<(hasMedia(g)?3:2);i++)await page.locator('#skillBack').click();
    }
   }
   assert.equal(records.length,1);assert.equal(records[0].status,'submitted');
   await page.locator('#addSpecialty').click();await page.locator(plan.id==='free'?'#skillUpgrade':'#skillSheet').waitFor();
   await page.keyboard.press('Escape');
   assert.equal(await page.locator('#viewAs').isDisabled(),true);
   for(const section of ['projects','groups'])assert.equal(await page.locator(`.nav [data-nav=${section}]`).isVisible(),plan.id!=='free');
   await page.locator('.nav [data-nav=profile]').click();
   assert.match(await page.locator('[data-up=gallery] .count').innerText(),plan.id==='free'?/از ۵/:/از ۲۰/);
   assert.deepEqual(errors,[]);await ctx.close();
   console.log(`PASS ${plan.id}: exact JSON, ${tested.length} groups, API titles/subtypes/fields/schema/media, title selection, persistence and specialty gate.`);
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
