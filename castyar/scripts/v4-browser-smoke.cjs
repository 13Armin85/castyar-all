const {chromium}=require('../.cache/qa/node_modules/playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const base=process.env.CASTYAR_URL||'http://127.0.0.1:13002',out=process.env.V4_BROWSER_OUTPUT||path.resolve(__dirname,'../.cache/v4-browser');
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1050}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log('Browser error:',e.message)});
 const api=async(endpoint,method='GET',data,want=200)=>{const r=await context.request.fetch(base+'/api/v1'+endpoint,{method,data,headers:{Origin:base,'X-Requested-With':'Castyar'}});assert.equal(r.status(),want,endpoint+' '+await r.text());return r.json()};
 const open=async(id)=>{await page.locator(`[data-call-id="${id}"] .job-call-open`).click();await page.locator('[data-testid="call-detail-title"]').waitFor()};
 const close=async()=>{await page.getByTestId('close-call-detail').click();await page.locator('#jobDetailWrap').waitFor({state:'detached'})};
 try{
  await api('/auth/login','POST',{email:'v4-paid@example.test',password:'Browser-validation-2026'});
  const jobs=await api('/jobs');assert.equal(jobs.items.length,35);
  const writing=jobs.items.find(j=>j.group==='writing'&&j.type==='job'),acting=jobs.items.find(j=>j.group==='acting'&&j.type==='job');
  for(const [width,height] of [[1440,1050],[390,844],[320,640]])for(const theme of ['light','dark']){
   await api('/me/preferences','PUT',{theme});await page.setViewportSize({width,height});await page.goto(base+'/jobs');await page.locator('#jobsResults[aria-busy="false"]').waitFor();await open(acting.id);
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('.call-sheet')).transform==='matrix(1, 0, 0, 1, 0, 0)');
   const box=await page.locator('.call-sheet').boundingBox();assert.ok(box.x>=-1&&box.y>=-1&&box.x+box.width<=width+1&&box.y+box.height<=height+1);
   assert.equal((await page.getByTestId('apply-call').textContent()).trim(),'ارسال درخواست');
   await page.screenshot({path:path.join(out,`v4-detail-${width}-${theme}.png`)});
   await page.getByTestId('apply-call').click();await page.screenshot({path:path.join(out,'after-advance.png')});await page.getByTestId('submit-call-details').waitFor();assert.equal(await page.locator('.cf-media-field').count(),2);
   await page.screenshot({path:path.join(out,`v4-submit-${width}-${theme}.png`)});await close();
  }
  await page.setViewportSize({width:1440,height:1050});await open(writing.id);await page.getByTestId('apply-call').click();
  const detail=await api('/jobs/'+writing.id);const texts=detail.workflow.schema.fields.filter(f=>f.type==='text');
  for(const f of texts)await page.getByTestId('call-input-'+f.key).fill('این متن نمونه برای بررسی ذخیره پایدار درخواست و اتصال واقعی دیتابیس آماده شده است.');
  await page.getByRole('button',{name:'ذخیره پیش‌نویس',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.cf-local-media-note')?.textContent.includes('روی سرور ذخیره'));
  await close();await page.reload();await page.locator('#jobsResults[aria-busy="false"]').waitFor();await open(writing.id);await page.getByTestId('apply-call').click();assert.ok((await page.getByTestId('call-input-material0').inputValue()).includes('اتصال واقعی دیتابیس'));
  // Use a tiny genuine MP4 signature accepted by the project's existing video validator.
  const movie=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(128)]);
  for(const f of detail.workflow.schema.fields.filter(f=>f.type==='video'))await page.getByTestId('call-file-'+f.key).setInputFiles({name:'sample.mp4',mimeType:'video/mp4',buffer:movie});
  await page.waitForFunction(()=>!document.querySelector('[data-testid="submit-call-details"]').disabled);
  await page.getByRole('button',{name:'ویرایش عنوان فایل'}).click();await page.locator('#callMediaEditor:popover-open').waitFor();await page.getByTestId('input-project-name').fill('نمونه ویدئویی من');await page.getByTestId('save-project-name').click();await page.getByText('نمونه ویدئویی من',{exact:true}).waitFor();
  await page.getByTestId('submit-call-details').click();await page.locator('#jobDetailWrap').waitFor({state:'detached'});
  await page.goto(base+'/my-jobs');await page.locator('#jobsResults[aria-busy="false"]').waitFor();await page.getByTestId('my-jobs-invitations').click();await page.locator('#jobsResults[aria-busy="false"]').waitFor();assert.equal(await page.locator('[data-call-id]').count(),1);await page.getByTestId('my-jobs-applications').click();await page.locator('#jobsResults[aria-busy="false"]').waitFor();assert.equal(await page.locator('[data-call-id]').count(),1);await open(writing.id);await page.getByTestId('apply-call').click();await page.getByTestId('call-feedback-timeline').waitFor();
  await page.getByRole('button',{name:'نمایش پاسخ نمونه برگزارکننده'}).click();await page.getByTestId('revise-call').waitFor();await page.getByTestId('revise-call').click();await page.getByTestId('call-input-material0').fill('نسخه تکمیلی متن با توضیحات جدید و تمرکز بیشتر بر نیازمندی‌های برگزارکننده ارسال می‌شود.');await page.getByTestId('submit-call-details').click();
  await page.locator('#jobDetailWrap').waitFor({state:'detached'});await open(writing.id);await page.getByTestId('apply-call').click();await page.getByRole('button',{name:'نمایش پاسخ نمونه برگزارکننده'}).click();await page.getByText('پذیرفته شده',{exact:true}).waitFor();
  await page.screenshot({path:path.join(out,'v4-feedback.png')});await close();
  await api('/auth/logout','POST');await api('/auth/login','POST',{email:'v4-free@example.test',password:'Browser-validation-2026'});await page.goto(base+'/jobs');await page.locator('#jobsResults[aria-busy="false"]').waitFor();await open(acting.id);await page.getByTestId('apply-call').click();await page.locator('#jobRequestGate.open').waitFor();assert.ok(await page.getByRole('link',{name:'خرید پلن'}).isVisible());
  await api('/jobs/'+acting.id+'/applications','POST',{payload:{values:{},files:{}},version:0},403);
  await page.keyboard.press('Escape');await page.locator('#jobRequestGate.open').waitFor({state:'hidden'});await close();await page.goto(base+'/my-jobs');await page.locator('#jobsResults[aria-busy="false"]').waitFor();assert.equal(await page.locator('[data-call-id]').count(),0);
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'browser-result.json'),JSON.stringify({all35CallsFromDatabase:true,responsiveAndLightDark:true,persistentDraftAfterReload:true,realStorageUpload:true,submissionAndMyJobs:true,persistentFeedbackAndRevision:true,freePlanBlocked:true,crossAccountDataPrivate:true,browserErrors:errors},null,2));
  console.log('PASS v4 browser: responsive/light/dark, drafts/reload, upload, submit, my jobs, feedback/revision, entitlement and cross-account isolation.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
