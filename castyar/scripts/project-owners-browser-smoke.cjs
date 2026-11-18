// Isolated owner-selection fixtures; no production users, groups or projects are changed.
const {chromium, expect} = require('../.cache/qa/node_modules/playwright/test');
const assert = require('node:assert/strict');
const cfg = require('../backend/internal/httpapi/project-catalog.json');
const plans = require('../backend/internal/membership/plans.json');
const catalog = require('../backend/internal/catalog/data/profile-types.json');
const specialties = require('../backend/internal/catalog/data/specialty-groups.json');
const base = process.env.PROJECT_OWNERS_URL || 'http://127.0.0.1:3107';
(async () => {
 const browser = await chromium.launch({headless:true});
 try {
  for (const scenario of ['no-group','group','retry','edit-group']) {
   const context = await browser.newContext({viewport:{width:390,height:844}});
   const page = await context.newPage(), errors=[];
   page.on('pageerror', error=>errors.push(error.message));
   let attempts=0, saved;
   const group = {name:'گروه هنری آزمایشی',status:'review'};
   let projects = scenario==='edit-group' ? [{id:1,version:1,type:'casting',owner:'group',ownerName:'نام قدیمی گروه',name:'پروژه آزمایشی',summary:'خلاصه پروژه آزمایشی',genre:cfg.genres[0],city:'تهران',start:'',desc:'',status:'active',regNo:'',members:'',leader:'',coverId:0,documentId:0,callCount:0,applicationCount:0,createdAt:new Date().toISOString()}] : [];
   await context.route('**/api/v1/**', async route=>{
    const req=route.request(), p=new URL(req.url()).pathname.replace('/api/v1','');
    const send=json=>route.fulfill({json});
    if(p==='/me')return send({account:{first:'آرش',last:'رحیمی',birth:null,gender:'male',province:'تهران',city:'تهران',email:'',instagram:'',imdb:''},profile:{nid:'',langs:[],appearance:{},gallery:[],awards:[],personalSkills:[],profileSaved:{}},plan:'gold',entitlements:plans.find(p=>p.id==='gold'),preferences:{theme:'light'},version:1,loginPhone:'09120000000',nidOk:false});
    if(p==='/auth/config')return send({mode:'phone',allowPassword:false,csrfToken:'fixture'});
    if(p==='/catalog/profile-types')return send(catalog);
    if(p==='/catalog/specialty-groups')return send(specialties);
    if(p==='/projects/config')return send(cfg);
    if(p==='/groups') {
     attempts++;
     if(scenario==='retry' && attempts===1)return route.fulfill({status:503,json:{error:'Temporary failure'}});
     return send(scenario==='no-group'?null:group);
    }
    if(p==='/projects'||p==='/projects/1') {
     if(req.method()==='GET')return send(projects);
     saved=req.postDataJSON();projects=[{...saved.data,id:1,version:2,createdAt:new Date().toISOString(),callCount:0,applicationCount:0}];return send({id:1,version:2});
    }
    if(p==='/notifications/inbox')return send({items:[],unread:0,next:''});
    if(p==='/notifications/read')return send({ok:true});
    return send([]);
   });
   await page.goto(base+(scenario==='edit-group'?'/projects/1/edit':'/projects/new'));
   await page.locator('#intro').waitFor({state:'hidden'});
   for(const type of ['equipment','education','entertainment','contest','investor'])await expect(page.locator(`[data-type=${type}]`)).toBeDisabled();
   await page.locator('[data-type=casting]').click();
   await page.locator('[data-workspace-next]').click();
   await expect(page.locator('[data-owner=company]')).toHaveCount(0);
   const personal=page.locator('[data-owner=personal]'), grouped=page.locator('[data-owner=group]'), ownerName=page.locator('[data-f=ownerName]');
   assert.equal(await ownerName.count(),0);await expect(personal).toHaveAttribute('type','radio');await expect(grouped).toHaveAttribute('name','project-owner');
   if(scenario==='no-group') {
    await expect(grouped).toBeDisabled();
    await expect(personal).toBeChecked();
    await expect(personal).toBeChecked();
    await expect(page.locator('a[href="/groups"]').filter({hasText:'گروه هنری خود را ثبت کنید'})).toBeVisible();
   } else {
    if(scenario==='retry') {
     await expect(grouped).toBeDisabled();
     await expect(personal).toBeEnabled();
     await page.getByRole('button',{name:'تلاش دوباره',exact:true}).click();
    }
    await expect(grouped).toBeEnabled();
    if(scenario==='edit-group')await expect(grouped).toBeChecked();
    await grouped.check();await expect(grouped).toBeChecked();
    await personal.check();await expect(personal).toBeChecked();await personal.focus();await page.keyboard.press("ArrowDown");await expect(grouped).toBeChecked();
    await grouped.click();
   }
   await page.setViewportSize({width:320,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.locator('[data-workspace-next]').click();
   await page.locator('[data-f=name]').fill('پروژه آزمایشی');
   await page.locator('[data-f=genre]').selectOption({label:cfg.genres[0]});
   await page.locator('.wz-body textarea').first().fill('خلاصه کامل پروژه آزمایشی برای بررسی مالکیت');
   await page.locator('[data-f=city]').fill('تهران');
   await page.locator('[data-workspace-next]').click();
   await page.locator('[data-workspace-next]').click();
   await page.getByRole('heading',{name:/پروژه.*ذخیره شد/}).waitFor();
   assert.equal(saved.data.owner,scenario==='no-group'?'personal':'group');
   assert.equal(saved.data.ownerName,scenario==='no-group'?'آرش رحیمی':group.name);
   if(scenario==='edit-group')assert.equal(saved.version,1);
   assert.deepEqual(errors,[]);
   console.log('PASS '+scenario+': correct owner selection, locked name, payload and mobile layout');
   await context.close();
  }
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
