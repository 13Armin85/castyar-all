// Isolated browser fixtures for UI verification; no login or SMS is sent.
const {chromium}=require('../.cache/qa/node_modules/playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.REFERENCE7_URL||'http://127.0.0.1:3107';
const read=name=>JSON.parse(fs.readFileSync(path.join(__dirname,'../backend',name),'utf8'));
const cfg=read('internal/httpapi/project-catalog.json');
const plans=read('internal/membership/plans.json');
const output=path.resolve(__dirname,'../artifacts/casting-only');fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const profile={avatar:'',langs:['فارسی'],otherLang:'',appearance:{height:'',weight:'',hair:'',eyes:''},personalSkills:[],specialAppearanceStatus:'no',specialAppearance:'',biography:'',profileSaved:{specialAppearance:false,biography:false,otherLang:false},awards:[],gallery:[],nid:''};
  const me={account:{first:'آرش',last:'رحیمی',gender:'male',birth:null,province:'تهران',city:'تهران',email:'',instagram:'',imdb:''},profile,version:1,plan:'gold',previousPlan:'gold',planExpiresAt:null,planRemainingDays:325,entitlements:plans.find(p=>p.id==='gold'),loginEmail:'',loginPhone:'09120000000',userId:'00000000-0000-0000-0000-000000000001',nidOk:false,preferences:{theme:'light'}};
  let projects=[],calls=[],notices=[{id:1,t:'اعتبار پلن تمدید شد',s:'پلن طلایی فعال است.',u:true,i:'crown',tone:'accent',href:'/plans',createdAt:new Date().toISOString()}];
  let applicants=[{id:91,callId:1,profileId:2,name:'نگار رحیمی',city:'تهران',age:28,height:'170',bio:'دانش‌آموخته هنر و علاقه‌مند به بازیگری.',status:'new',rating:0,note:'',version:1,createdAt:new Date().toISOString(),payload:{values:{text:'یک خلاصه فیلمنامه واقعی برای آزمون رابط کاربری'},files:{},consent:true},events:[],requests:[]}];
  await context.route('**/api/v1/**',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname.slice('/api/v1'.length);let json;
   if(p==='/me')json=me;
   else if(p==='/specialties'||p==='/notifications')json=[];
   else if(p==='/notifications/inbox')json={items:notices,unread:notices.filter(n=>n.u).length,next:''};
   else if(p==='/notifications/read'){const {id}=req.postDataJSON();notices=notices.map(n=>!id||n.id===id?{...n,u:false}:n);json={ok:true};}
   else if(p==='/catalog/profile-types')json=read('internal/catalog/data/profile-types.json');
   else if(p==='/catalog/specialty-groups')json=read('internal/catalog/data/specialty-groups.json');
   else if(p==='/auth/config')json={mode:'phone',provider:'central',allowPassword:false,csrfToken:'fixture'};
   else if(p==='/projects/config')json=cfg;
   else if(p==='/projects'){if(req.method()==='POST'){const {data}=req.postDataJSON();projects.push({...data,id:1,version:1,createdAt:new Date().toISOString(),callCount:0,applicationCount:0});json={id:1,version:1};}else json=projects;}
   else if(p==='/calls'){if(req.method()==='POST'){const {data}=req.postDataJSON();calls.push({...data,id:1,version:1,daysLeft:30,views:0,applicationCount:1});json={id:1,version:1};}else json=calls;}
   else if(p==='/calls/1/applications')json=applicants;
   else if(p==='/applications/91/review'){const data=req.postDataJSON();assert.equal(req.method(),'PUT');assert.equal(data.version,applicants[0].version);applicants=[{...applicants[0],...data,version:data.version+1}];json={version:applicants[0].version};}
   else if(p==='/dashboard')json={invitations:0,applications:0,received:1};
   else {await route.fulfill({status:404,json:{error:'Unhandled UI fixture: '+p}});return;}
   await route.fulfill({json});
  });
  await page.goto(base+'/projects/new');await page.locator('#intro').waitFor({state:'hidden'});
  for(const type of ['equipment','education','entertainment','contest','investor'])assert.ok(await page.locator('[data-type='+type+']').isDisabled());await page.locator('[data-type=casting]').click();await page.locator('[data-workspace-next]').click();
  assert.equal(await page.locator('[data-owner=company],[data-owner=group]').count(),0);assert.ok(await page.locator('[data-f=ownerName]').evaluate(e=>e.readOnly));await page.locator('[data-workspace-next]').click();
  await page.locator('[data-f=name]').fill('آخرین ایستگاه');await page.locator('[data-f=genre]').selectOption({label:'فیلم سینمایی'});
  await page.locator('.wz-body textarea').first().fill('درام اجتماعی درباره زنی که با گذشته‌اش روبه‌رو می‌شود.');
  await page.locator('[data-f=city]').fill('تهران');await page.locator('[data-f=start]').fill('۱۴۰۵/۰۹/۱۵');
  await page.locator('[data-workspace-next]').click();await page.screenshot({path:path.join(output,'project-review.png'),fullPage:true});await page.locator('[data-workspace-next]').click();
  await page.getByRole('heading',{name:/پروژه.*ذخیره شد/}).waitFor();assert.equal(projects.length,1);
  await page.getByRole('link',{name:'ساخت فراخوان',exact:true}).click();
  await page.locator('[data-role=writer]').click();await page.locator('[data-workspace-next]').click();
  await page.locator('[data-c=title]').fill('نویسنده قسمت‌های داستانی');await page.locator('[data-c=desc]').fill('نویسنده داستان کوتاه با تجربه نوشتن برای صدا؛ ژانر رازآلود و معمایی.');
  await page.locator('[data-workspace-next]').click();await page.screenshot({path:path.join(output,'call-requirements.png'),fullPage:true});
  await page.locator('[data-workspace-next]').click();await page.locator('[data-workspace-next]').click();await page.locator('[data-workspace-next]').click();
  await page.getByRole('heading',{name:'فراخوان ذخیره شد'}).waitFor();assert.equal(calls.length,1);assert.equal(calls[0].role,'writer');assert.ok(calls[0].subs.file.on);
  await page.goto(base+'/calls/1');await page.locator('[data-app="91"]').click();await page.locator('#applicantReview').waitFor();
  await page.locator('[data-setstatus=short]').click();await page.waitForFunction(()=>document.querySelector('#applicantReview .chip')?.textContent.includes('لیست کوتاه'));
  await page.locator('#applicantReview textarea').fill('یادداشت خصوصی آزمون');await page.getByRole('button',{name:'ذخیره و بستن'}).click();await page.locator('#applicantReview').waitFor({state:'hidden'});
  assert.equal(applicants[0].note,'یادداشت خصوصی آزمون');assert.equal(applicants[0].status,'short');
  for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:1000});
   await page.locator('#notifBtn').click();assert.ok(await page.locator('#notificationMenu').isVisible());
   const box=await page.locator('#notificationMenu').boundingBox();assert.ok(box.x>=-1&&box.x+box.width<=width+1,'notification menu viewport overflow at '+width);
   assert.ok(!await page.locator('#notificationMenu').getAttribute('aria-modal'));
   await page.screenshot({path:path.join(output,`notifications-${width}.png`),fullPage:true});
   await page.keyboard.press('Escape');await page.locator('#userBtn').click();assert.ok(await page.locator('#userMenu').isVisible());
   await page.screenshot({path:path.join(output,`user-${width}.png`),fullPage:true});await page.keyboard.press('Escape');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow at '+width);
  }
  await page.locator('#notifBtn').click();await page.locator('#readAll').click();await page.waitForFunction(()=>document.querySelector('#notifBadge').textContent==='');
  assert.equal(notices[0].u,false);assert.deepEqual(errors,[]);
  console.log('PASS: project/call wizards, server review writes, true dropdowns, notification read state, responsive 1440/390/320.');
  await context.close();
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
