// Browser regression checks for the additive ZIP features. Synthetic account only.
const {chromium}=require('../.cache/qa/node_modules/playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const base=process.env.CASTYAR_URL||'http://127.0.0.1:13000',email='zip-smoke-'+Date.now()+'@example.test';
 const out=path.resolve(__dirname,'../.cache/zip-release');fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1050}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const api=async(p,opts={})=>{const r=await context.request.fetch(base+'/api/v1'+p,{headers:{'X-Requested-With':'Castyar',Origin:base},...opts});assert.ok(r.ok(),p+': '+r.status()+' '+await r.text());return r.json()};
 const settled=async()=>{await page.locator('#intro').waitFor({state:'hidden'});await page.locator('#authScreen').waitFor({state:'hidden'});await page.waitForFunction(()=>document.querySelector('#jobsResults')?.getAttribute('aria-busy')==='false')};
 let identityID;
 try{
  await api('/auth/register',{method:'POST',data:{email,password:'Zip-regression-password-2026',first:'Zip',last:'Artist'}});
  let me=await api('/me');identityID=me.userId;
  fs.writeFileSync(path.join(out,'fixture.json'),JSON.stringify({email,identityID},null,2));
  const noProfile=await api('/jobs?mode=mine');assert.equal(noProfile.total,0);assert.deepEqual(noProfile.items,[]);
  me.account.city='تهران';me.account.gender='male';me.account.birth={y:1372,m:1,d:1};
  await api('/me/account',{method:'PUT',data:{account:me.account,version:me.version,nid:''}});
  me=await api('/me');me.profile.catalog={typeId:1,groupId:'acting',subtypeIds:[],jobs:[],fields:{},filters:{}};
  await api('/me/profile',{method:'PUT',data:{profile:me.profile,version:me.version}});
  const all=await api('/jobs');assert.equal(all.total,35);assert.ok(all.items.some(j=>j.recommended));
  for(const [key,value,predicate] of [
   ['group','acting',j=>j.group==='acting'],['type','competition',j=>j.type==='competition'],
   ['city','شیراز',j=>j.city==='شیراز'],['gender','female',j=>['female','any'].includes(j.gender)],
   ['age','child',j=>j.ages.includes('child')],['experience','beginner',j=>j.experience==='beginner']]){
   const data=await api('/jobs?'+new URLSearchParams({[key]:value}));assert.ok(data.items.length);assert.ok(data.items.every(predicate),key);
  }
  await page.goto(base+'/jobs');await settled();assert.equal(await page.locator('.job-call-card').count(),35);
  for(const [w,theme] of [[1440,'light'],[1440,'dark'],[390,'light'],[390,'dark']]){
   await api('/me/preferences',{method:'PUT',data:{theme}});
   await page.setViewportSize({width:w,height:1050});await page.reload();await settled();
   assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
   assert.equal(await page.locator('.job-calls-grid').evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(' ').length),w===390?2:4);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');
   await page.screenshot({path:path.join(out,'jobs-'+w+'-'+theme+'.png')});
  }
  await page.setViewportSize({width:1440,height:1050});
  await page.locator('[data-job-filter=city]').selectOption('شیراز');await settled();
  await page.locator('[data-jobs-mode=mine]').click();await settled();
  assert.equal(await page.locator('[data-job-filter=city]').inputValue(),'تهران');assert.ok(await page.locator('[data-job-filter=city]').isDisabled());
  assert.ok((await api('/jobs?mode=mine')).items.every(j=>j.recommended&&j.city==='تهران'&&j.group==='acting'));
  await page.locator('[data-jobs-mode=all]').click();await settled();
  assert.equal(await page.locator('[data-job-filter=city]').inputValue(),'شیراز');
  await page.locator('[data-clear-job-filter=city]').click();await settled();assert.equal(await page.locator('.job-call-card').count(),35);
  await page.locator('[data-job-filter=group]').selectOption('directing');await settled();
  await page.locator('[data-job-filter=city]').selectOption('رشت');await settled();
  assert.equal(await page.locator('.job-call-card').count(),0);await page.locator('[data-reset-jobs]').click();await settled();assert.equal(await page.locator('.job-call-card').count(),35);
  await page.route('**/api/v1/jobs?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Temporary test failure'})}),{times:1});
  await page.locator('[data-job-filter=type]').selectOption('competition');await page.locator('#jobsResults [role=alert]').waitFor();
  await page.getByRole('button',{name:'تلاش دوباره',exact:true}).click();await settled();assert.ok(await page.locator('.job-call-card').count());
  await page.route('**/api/v1/jobs?*',route=>route.fulfill({status:502,contentType:'text/html',body:'<html>Bad Gateway</html>'}),{times:1});
  await page.locator('[data-job-filter=type]').selectOption('invitation');await page.locator('#jobsResults [role=alert]').waitFor();
  await page.getByRole('button',{name:'تلاش دوباره',exact:true}).click();await settled();assert.ok(await page.locator('.job-call-card').count());
  console.log('PASS jobs: all filters, recommendations, mode restoration, clear/reset, error/retry, desktop/mobile and both themes');
  const png=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=160;c.height=100;c.getContext('2d').fillRect(0,0,160,100);return c.toDataURL().split(',')[1]}),'base64');
  const webm=Buffer.from(await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=c.height=32;const stream=c.captureStream(10),recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks=[];const done=new Promise(resolve=>{recorder.ondataavailable=e=>chunks.push(e.data);recorder.onstop=async()=>{resolve(btoa(String.fromCharCode(...new Uint8Array(await new Blob(chunks).arrayBuffer()))));stream.getTracks().forEach(t=>t.stop())}});recorder.start();c.getContext('2d').fillRect(0,0,32,32);await new Promise(r=>setTimeout(r,300));recorder.stop();return done}),'base64');
  const img=await api('/media?kind=images',{method:'POST',multipart:{file:{name:'portfolio.png',mimeType:'image/png',buffer:png}}});
  const video=await api('/media?kind=videos',{method:'POST',multipart:{file:{name:'portfolio.webm',mimeType:'video/webm',buffer:webm}}});
  let specialty=await api('/specialties?submit=true',{method:'POST',data:{id:0,group:'directing',roles:['کارگردان'],step:4,saved:true,actor:{},abilities:[],experience:'experienced',experiences:['تئاتر'],resume:'Regression fixture',resumeSaved:true,travel:'no',images:[img],videos:[video],status:'draft',reviewStatus:'active',filters:{}}});
  assert.equal(specialty.reviewStatus,'review');
  await page.goto(base+'/skills');await page.locator('.specialty-card').waitFor();
  for(const value of ['active','revision']){await page.locator('#specialtyFilter').selectOption(value);assert.equal(await page.locator('.specialty-card').count(),0)}
  await page.locator('#specialtyFilter').selectOption('review');assert.equal(await page.locator('.specialty-card').count(),1);
  await page.locator('.specialty-edit').click();
  for(let i=0;i<3;i++){await page.locator('#skillNext:enabled').click();await page.waitForFunction(step=>document.querySelector('#skillSheet .skill-sheet')?.dataset.step===String(step),i+2)}
  await page.locator('[data-edit-project=images]').click();await page.locator('#skillProjectName').fill('discarded');
  await page.keyboard.press('Escape');await page.locator('#skillProjectEditor:popover-open').waitFor({state:'hidden'});assert.ok(await page.locator('#skillSheet.open').count());
  const imageTitle='فیلم کوتاه من',videoTitle='پشت صحنه پروژه';
  for(const [kind,title] of [['images',imageTitle],['videos',videoTitle]]){
   await page.locator('[data-edit-project='+kind+']').click();await page.locator('#skillProjectName').fill(title);await page.locator('[data-testid=save-project-name]').click();
   assert.equal(await page.locator('[data-skill-media='+kind+'] .media-project-title').textContent(),title);
  }
  await page.locator('[data-edit-project=images]').click();await page.screenshot({path:path.join(out,'project-title-dark.png')});await page.keyboard.press('Escape');
  await page.locator('#skillNext:enabled').click();await page.locator('#skillSheet.open').waitFor({state:'hidden'});
  specialty=(await api('/specialties'))[0];assert.equal(specialty.images[0].projectTitle,imageTitle);assert.equal(specialty.videos[0].projectTitle,videoTitle);
  await page.reload();await page.locator('.specialty-card').waitFor();
  assert.equal((await api('/specialties'))[0].images[0].projectTitle,imageTitle);
  await page.screenshot({path:path.join(out,'specialties-dark.png')});
  for(const route of ['/account','/profile','/skills','/jobs','/plans'])assert.equal((await context.request.get(base+route)).status(),200);
  assert.deepEqual(errors,[]);console.log('PASS specialties: review/status filters, native popover/Escape, persisted image/video titles, existing routes and no browser exceptions');
  fs.writeFileSync(path.join(out,'browser-result.json'),JSON.stringify({base,email,identityID,passed:true,errors},null,2));
 }finally{console.log('Synthetic fixture: '+email+' '+identityID);await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
