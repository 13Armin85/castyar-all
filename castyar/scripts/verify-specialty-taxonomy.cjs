// Browser-only account/save fixtures; no customer account or production write.
const {chromium,expect}=require('../.cache/qa/node_modules/playwright/test');
const assert=require('node:assert/strict');
const seed=require('../backend/internal/httpapi/specialty-taxonomy-seed.json');
const plans=require('../backend/internal/membership/plans.json');
const oldTypes=require('../backend/internal/catalog/data/profile-types.json');
const oldGroups=require('../backend/internal/catalog/data/specialty-groups.json');
const path=require('node:path'),fs=require('node:fs');
const evidence=path.resolve(__dirname,'../.cache/taxonomy-browser');fs.mkdirSync(evidence,{recursive:true});
const origin=process.env.SITE_ORIGIN||'http://127.0.0.1:3111';
function ancestors(c){return c.parent_id?[...ancestors(seed.find(n=>n.id===c.parent_id)),c]:[c]}
const categories=seed.map(c=>{const path=ancestors(c);return {id:c.id,nameFa:c.name_fa,nameEn:c.name_en,slug:c.slug,parentId:c.parent_id,rootId:c.root_id,description:'',sortOrder:c.sort_order,isActive:true,group:seed.find(n=>n.id===c.root_id).group_key,path:path.map(n=>n.name_fa),pathIds:path.map(n=>n.id),pathSlugs:path.map(n=>n.slug)}});
(async()=>{const browser=await chromium.launch({headless:true});try{for(const width of [1440,390])for(const theme of ['light','dark']){
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:950}}),page=await context.newPage(),errors=[];let records=[],writes=0,fail=true;
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/api/v1/**',async route=>{const req=route.request(),u=new URL(req.url()),p=u.pathname.replace('/api/v1','');const send=json=>route.fulfill({json});
 if(p==='/me')return send({profileId:1,ownerProfileId:1,profiles:[{id:1,name:'Tester'}],account:{first:'کاربر',last:'آزمایشی',birth:null,gender:'',province:'',city:'',email:'',instagram:'',imdb:''},profile:{nid:'',langs:[],appearance:{},gallery:[],awards:[],personalSkills:[],profileSaved:{}},plan:'gold',entitlements:plans.find(p=>p.id==='gold'),preferences:{theme},version:1,loginPhone:'',nidOk:false});
 if(p==='/auth/config')return send({mode:'phone',allowPassword:false,csrfToken:'browser-only-fixture'});
 if(p==='/catalog/profile-types')return send(oldTypes);
 if(p==='/catalog/specialty-groups')return send(oldGroups);
 if(p==='/catalog/categories'){if(fail){fail=false;return route.fulfill({status:503,json:{error:'خطای موقت دسته‌بندی'}})}return send(categories)}
 if(p==='/specialties'&&req.method()==='GET')return send(records);
 if(p.startsWith('/specialties')&&req.method()!=='GET'){
  const d=req.postDataJSON();assert(d.taxonomy.categoryIds.length>0);assert.equal(d.taxonomy.workLinks.length,u.searchParams.get('submit')==='true'?1:0);writes++;
  const out={...d,id:1,version:writes,status:u.searchParams.get('submit')==='true'?'submitted':'draft',reviewStatus:'review',saved:true,group:'directing',roles:d.taxonomy.categories.map(c=>c.nameFa)};records=[out];return send(out);
 }
 if(p==='/notifications/inbox')return send({items:[],unread:0,next:''});
 if(p==='/public/config')return route.continue();
 if(req.method()!=='GET')throw Error('Unexpected write '+p);
 return send([]);
 });
 const visit=async()=>{await page.goto(origin+'/skills',{waitUntil:'networkidle'});await page.locator('#intro').waitFor({state:'hidden'})};await visit();await page.locator('#addSpecialty').click();const sheet=page.locator('#skillSheet');await expect(sheet).toBeVisible();await expect(sheet.getByRole('alert')).toContainText('خطای موقت');await sheet.getByRole('button',{name:'تلاش دوباره'}).click();await expect(sheet.locator('.taxonomy-roots [role=radio]')).toHaveCount(4);
 const choose=async(level,name)=>{await page.locator(`#taxonomy-level-${level}`).click();await page.locator(`#taxonomy-level-${level}-picker`).getByRole('option',{name,exact:true}).click()};
 await sheet.getByRole('radio',{name:'گروه کارگردانی'}).click();await choose(0,'کارگردان');await choose(1,'فیلم');await choose(2,'فیلم بلند');await choose(3,'درام');await expect(sheet.locator('.taxonomy-selects .field')).toHaveCount(4);await sheet.getByRole('button',{name:'افزودن این مسیر به تخصص‌ها',exact:true}).click();
 await choose(1,'تئاتر');await expect(sheet.locator('.taxonomy-selects .field')).toHaveCount(3);await expect(sheet.locator('#taxonomy-level-2')).toContainText('انتخاب کنید');await choose(2,'رئالیسم');await sheet.getByRole('button',{name:'افزودن این مسیر به تخصص‌ها',exact:true}).click();
 await sheet.getByRole('radio',{name:'بازیگر',exact:true}).click();await expect(sheet.locator('.taxonomy-selects .field')).toHaveCount(1);await choose(0,'بازیگر سینما');await sheet.getByRole('button',{name:'افزودن این مسیر به تخصص‌ها',exact:true}).click();await expect(sheet.locator('.taxonomy-selected .taxonomy-result')).toHaveCount(3);
 await sheet.getByRole('button',{name:'نمایش درخت کامل دسته‌بندی‌ها'}).click();await expect(sheet.locator('.taxonomy-tree>li')).toHaveCount(4);
 const query=sheet.getByRole('searchbox');await query.fill('موشن گرافیک');await expect(sheet.locator('.taxonomy-results .taxonomy-result')).toHaveCount(1);await query.fill('عنوان پیدا نشود');await expect(sheet.getByText('دسته‌بندی مطابق جست‌وجوی شما پیدا نشد.')).toBeVisible();await query.fill('');
 await page.evaluate(()=>document.fonts.ready);
 const lines=await sheet.locator('.skill-stepper').evaluate(el=>[...el.children].slice(0,-1).map((li,i)=>{const line=getComputedStyle(li,'::after'),a=li.querySelector('.skill-step>span').getBoundingClientRect(),b=el.children[i+1].querySelector('.skill-step>span').getBoundingClientRect(),r=li.getBoundingClientRect();const right=r.right-parseFloat(line.right),left=right-parseFloat(line.width),mid=r.top+parseFloat(line.top)+.5;return {left,right,mid,expectedLeft:b.right+4,expectedRight:a.left-4,expectedMid:a.top+a.height/2}}));
 for(const l of lines){assert(Math.abs(l.left-l.expectedLeft)<=1,JSON.stringify(l));assert(Math.abs(l.right-l.expectedRight)<=1,JSON.stringify(l));assert(Math.abs(l.mid-l.expectedMid)<=1,JSON.stringify(l))}
 assert(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'modal overflow');await page.screenshot({path:evidence+`/taxonomy-${width}-${theme}.png`,fullPage:true});
 await sheet.locator('#skillNext').click();await expect(sheet.locator('#specialty-artisticBio')).toBeVisible();await sheet.locator('#specialty-artisticBio').fill('بیوگرافی هنری ذخیره‌شده');await sheet.locator('#specialty-directingStyle').fill('رویکرد کارگردانی ذخیره‌شده');await sheet.locator('#skillNext').click();await sheet.locator('#specialty-portfolio').fill('پورتفولیو ذخیره‌شده');await sheet.locator('#specialty-awards').fill('افتخارات ذخیره‌شده');await sheet.locator('#skillNext').click();await sheet.getByRole('button',{name:'افزودن لینک',exact:true}).click();const url=sheet.locator('input[type=url]');await url.fill('javascript:alert(1)');await expect(sheet.locator('#skillNext')).toBeDisabled();await sheet.locator('#skillBack').click();await sheet.locator('#skillNext').click();await expect(url).toHaveValue('javascript:alert(1)');await url.fill('https://example.com/portfolio');await sheet.locator('.taxonomy-link-row input').first().fill('لینک نمونه‌کار');await sheet.locator('#skillNext').click();await expect(sheet).not.toBeVisible();assert.equal(writes,4);assert.equal(records[0].taxonomy.categoryIds.length,3);
 await page.reload({waitUntil:'networkidle'});await page.locator('#intro').waitFor({state:'hidden'});await page.locator('[data-edit-specialty="1"]').click();await expect(sheet.locator('.taxonomy-selected .taxonomy-result')).toHaveCount(3);await sheet.locator('#skillNext').click();await expect(sheet.locator('#specialty-artisticBio')).toHaveValue('بیوگرافی هنری ذخیره‌شده');await expect(sheet.locator('#specialty-directingStyle')).toHaveValue('رویکرد کارگردانی ذخیره‌شده');assert.equal(writes,4,'submitted edit saved before final step');assert.deepEqual(errors,[]);console.log('PASS taxonomy paths, dynamic reset, search/tree, links, save/reload and exact connector alignment',width,theme);await context.close();
 }}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
