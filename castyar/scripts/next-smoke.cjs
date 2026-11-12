// Next.js routing, SSR, proxy streaming and React draft lifecycle regression checks.
// Run against Docker; only the uniquely named synthetic account is modified.
const {chromium}=require('../.cache/qa/node_modules/playwright');
const assert=require('node:assert/strict');
(async()=>{
 const base=process.env.CASTYAR_URL||'http://127.0.0.1:13000',email=`browser-smoke-${Date.now()}@example.test`,password='Browser-smoke-password-2026';
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1050}}),page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 const headers={'X-Requested-With':'Castyar',Origin:base};
 const api=async(path,options={})=>{const response=await context.request.fetch(base+'/api/v1'+path,{headers,...options});assert.ok(response.ok(),`${response.status()}: ${await response.text()}`);return response.json()};
 try{
  await api('/auth/register',{method:'POST',data:{email,password,first:'Next',last:'Artist'}});
  await api('/me/preferences',{method:'PUT',data:{theme:'dark'}});
  for(const path of ['/','/account','/profile','/skills','/jobs','/plans']){const response=await context.request.get(base+path);assert.equal(response.status(),200);const html=await response.text();assert.match(html,/data-theme="dark"/,'saved theme must be rendered before hydration');assert.match(html,/_next\/static/);assert.doesNotMatch(html,/<script[^>]+src="(?:app|specialties|api)\.js/);}
  assert.equal((await context.request.get(base+'/missing-page')).status(),404);
  await page.goto(base+'/#/skills');await page.waitForURL(base+'/skills');await page.locator('#authScreen').waitFor({state:'hidden'});await page.locator('#intro').waitFor({state:'hidden'});
  console.log('PASS: native Next.js pages, refresh, server-rendered theme and legacy URL compatibility');
  for(const origin of ['https://invalid.example','null'])assert.equal((await context.request.put(base+'/api/v1/me/preferences',{headers:{...headers,Origin:origin},data:{theme:'light'}})).status(),403);
  assert.equal((await context.request.put(base+'/api/v1/me/preferences',{headers:{Origin:base},data:{theme:'light'}})).status(),403);
  assert.equal((await api('/me')).preferences.theme,'dark');
  console.log('PASS: proxy preserves session cookies and rejects cross-origin or missing-header writes');
  const png=Buffer.from(await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=160;canvas.height=96;canvas.getContext('2d').fillRect(0,0,160,96);return canvas.toDataURL('image/png').split(',')[1]}),'base64');
  const actor=(await api('/me')).profile;actor.appearance={height:'1',weight:'medium',hair:'black',eyes:'brown'};
  const role=(await api('/catalog/specialty-groups')).data.find(g=>g.id==='acting').jobs[0];
  await api('/specialties',{method:'POST',data:{id:0,group:'acting',roles:[role],step:4,saved:true,actor,abilities:['درام'],experience:'experienced',experiences:['تئاتر'],resume:'Browser regression fixture',resumeSaved:true,travel:'no',images:[],videos:[],status:'draft'}});
  await page.reload();await page.locator('#authScreen').waitFor({state:'hidden'});await page.locator('#intro').waitFor({state:'hidden'});await page.locator('#addSpecialty').click();
  let release,entered;const uploaded=new Promise(resolve=>{entered=resolve}),gate=new Promise(resolve=>{release=resolve});
  await page.route('**/api/v1/media?kind=catalog',async route=>{entered();await gate;await route.continue()},{times:1});
  await page.locator('[data-catalog-field=photo_gallery] input').setInputFiles({name:'delayed.png',mimeType:'image/png',buffer:png});await uploaded;
  assert.equal(await page.locator('[data-close-skill].icon-btn').isDisabled(),true);
  assert.equal(await page.locator('[data-catalog-field=photo_gallery] .loading').count(),1);
  const settled=page.waitForResponse(response=>response.url().includes('/media?kind=catalog')&&response.ok());release();await settled;
  await page.waitForFunction(()=>!document.querySelector('[data-catalog-field=photo_gallery] .loading'));
  await page.locator('[data-close-skill].icon-btn').click();await page.locator('.nav [data-nav=account]').click();await page.locator('.nav [data-nav=skills]').click();await page.locator('#addSpecialty').click();
  assert.match(await page.locator('[data-catalog-field=photo_gallery] img').getAttribute('src'),/^\/api\/v1\/media\//);
  console.log('PASS: in-flight specialty uploads and draft survive modal close and Next.js navigation');
  const webm=Buffer.from(await page.evaluate(async()=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=32;const stream=canvas.captureStream(10),recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks=[];const result=new Promise(resolve=>{recorder.ondataavailable=e=>chunks.push(e.data);recorder.onstop=async()=>{const bytes=new Uint8Array(await new Blob(chunks).arrayBuffer());resolve(btoa(String.fromCharCode(...bytes)));stream.getTracks().forEach(track=>track.stop())}});recorder.start();canvas.getContext('2d').fillRect(0,0,32,32);await new Promise(resolve=>setTimeout(resolve,300));recorder.stop();return result}),'base64');
  await page.locator('[data-catalog-field=video_gallery] input').setInputFiles({name:'sample.webm',mimeType:'video/webm',buffer:webm});await page.waitForFunction(()=>document.querySelector('[data-catalog-field=video_gallery] .thumb')&&!document.querySelector('[data-catalog-field=video_gallery] .loading'));
  await page.locator('[data-catalog-field=video_gallery] video').evaluate(video=>video.readyState>=1?Promise.resolve():new Promise((resolve,reject)=>{video.onloadedmetadata=resolve;video.onerror=()=>reject(Error('Video preview failed'))}));await page.keyboard.press('Escape');
  const large=Buffer.alloc(12*1024*1024);webm.copy(large);
  const media=await api('/media?kind=videos',{method:'POST',multipart:{file:{name:'stream.webm',mimeType:'video/webm',buffer:large}}});
  const range=await context.request.get(base+media.url,{headers:{Range:'bytes=0-31'}});assert.equal(range.status(),206);assert.equal(range.headers()['content-range'],`bytes 0-31/${large.length}`);assert.deepEqual(await range.body(),large.subarray(0,32));await api(media.url.replace('/api/v1',''),{method:'DELETE'});
  console.log('PASS: real video preview, multipart uploads above 10 MiB and byte-range media streaming');
  await page.locator('.nav [data-nav=profile]').click();await page.locator('#avatarInput').setInputFiles({name:'crop.png',mimeType:'image/png',buffer:png});await page.locator('#cropDone:enabled').waitFor();const crop=page.locator('#cropBox'),before=await crop.boundingBox();await crop.focus();await page.keyboard.press('ArrowLeft');const after=await crop.boundingBox();assert.equal(after.x,before.x-2);await page.locator('#cropRotate').click();const stage=await page.locator('#cropStage').boundingBox();assert.ok(stage.height>stage.width);await page.keyboard.press('Escape');assert.equal((await api('/me')).profile.avatar,'');
  let uploads=0;await page.route('**/api/v1/media?kind=gallery',route=>++uploads===2?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Temporary test failure'})}):route.continue());
  await page.locator('[data-up=gallery] input').setInputFiles([{name:'first.png',mimeType:'image/png',buffer:png},{name:'second.png',mimeType:'image/png',buffer:png}]);
  await page.locator('#saveProfile').click();await page.waitForResponse(response=>response.url().includes('/media?kind=gallery')&&response.status()===503);await page.waitForFunction(()=>!document.querySelector('#profilePage').inert&&!document.querySelector('#saveProfile').disabled);assert.equal((await api('/me')).profile.gallery.length,0);
  await page.locator('#saveProfile').click();await page.waitForFunction(()=>!document.querySelector('#profilePage').inert&&document.querySelector('#saveProfile').disabled);assert.equal((await api('/me')).profile.gallery.length,2);assert.equal(uploads,3,'retry must reuse the first successful upload');
  console.log('PASS: crop keyboard/rotation/cancel and partial upload retry without duplicate files');
  assert.deepEqual(errors,[]);console.log('PASS: no browser or hydration exceptions');
 }finally{console.log('Test account: '+email);await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
