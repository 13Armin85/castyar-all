// Full catalog persistence and browser workflow checks. Creates only synthetic users.
const {chromium}=require("../.cache/qa/node_modules/playwright");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const base=process.env.CASTYAR_URL||"http://127.0.0.1:23100";
const out=path.resolve(__dirname,"../artifacts/profile-catalog");fs.mkdirSync(out,{recursive:true});
const sourceTypes=JSON.parse(fs.readFileSync(path.join(__dirname,"../backend/internal/profilecatalog/data/profile-types.json"),"utf8").replace(/^\uFEFF/,""));
const sourceGroups=JSON.parse(fs.readFileSync(path.join(__dirname,"../backend/internal/profilecatalog/data/specialty-groups.json"),"utf8").replace(/^\uFEFF/,"")).data;
(async()=>{
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1050}}),page=await context.newPage(),errors=[],passed=[];
 const email="catalog-smoke-"+Date.now()+"@example.test",password="Catalog-smoke-password-2026";
 fs.writeFileSync(path.join(out,"fixture.json"),JSON.stringify({email},null,2));
 page.on("pageerror",e=>errors.push(e.message));
 const headers={"X-Requested-With":"Castyar",Origin:base};
 const api=async(p,options={},want=200)=>{const r=await context.request.fetch(base+"/api/v1"+p,{headers,...options});assert.equal(r.status(),want,p+": "+(r.ok()?"":await r.text()));return r.json()};
 const pass=s=>{passed.push(s);console.log("PASS: "+s)};
 try{
  const c=await api("/profile-catalog");assert.equal(c.profileTypes.length,29);assert.equal(c.groups.length,29);
  for(const t of sourceTypes){const actual=c.profileTypes.find(x=>x.id===t.id);assert.equal(actual.slug,t.slug);assert.equal(actual.name,t.name);assert.deepEqual(actual.subtypes.map(s=>[s.id,s.slug,s.name]),t.subtypes.map(s=>[s.id,s.slug,s.name]));for(const f of t.fields){const a=actual.fields.find(x=>x.key===f.key);assert.equal(a.type,f.type);assert.equal(a.is_required,f.is_required);assert.equal(a.sort_order,f.sort_order);if(f.options?.items)assert.deepEqual(a.options.items,f.options.items)}}
  assert.deepEqual(c.groups,sourceGroups);
  pass("all supplied types, subtypes, fields, jobs and schemas retain original IDs, values and order");
  await page.goto(base+"/profile");await page.locator("#intro").waitFor({state:"hidden"});await page.locator("#authSwitch").click();
  assert.equal(await page.locator("#registerProfileType option").count(),29);
  await page.locator("#registerProfileType").selectOption("2");
  await page.locator('#authForm [name="first"]').fill("Catalog");await page.locator('#authForm [name="last"]').fill("Smoke");
  await page.locator('#authForm [name="email"]').fill(email);await page.locator('#authForm [name="password"]').fill(password);
  await page.locator('#authForm button[type="submit"]').click();await page.locator("#authScreen").waitFor({state:"hidden"});
  let me=await api("/me");assert.equal(me.profile.professional.typeId,2);assert.equal(me.profile.professional.fields.first_name,"Catalog");
  assert.equal(await page.locator("#profileType").inputValue(),"2");assert.equal(await page.locator("[data-profile-field]").count(),24);
  await page.locator('[data-profile-subtype="8"]').click();
  await page.locator('[data-profile-field="stage_name"] input').fill("Stage artist");
  await page.locator("#saveProfile").click();await page.waitForFunction(()=>!document.querySelector("#saveProfile").disabled===false);
  me=await api("/me");assert.equal(me.profile.professional.status,"complete");assert.deepEqual(me.profile.professional.subtypeIds,[8]);
  await page.locator("#profileType").selectOption("3");await page.locator("#saveProfileDraft").click();
  await page.waitForFunction(()=>document.querySelector("#saveProfileDraft").disabled);
  me=await api("/me");assert.equal(me.profile.professional.typeId,3);assert.equal(me.profile.professional.status,"draft");
  await page.locator('[data-profile-field="company_name"] input').fill("Studio QA");
  await page.locator("#saveProfile").click();await page.waitForFunction(()=>document.querySelector("#saveProfile").disabled);
  me=await api("/me");assert.equal(me.profile.professional.status,"complete");
  pass("registration profile selection, subtype selection, draft save and required-field completion in React");
  await page.goto(base+"/skills");await page.locator("#addSpecialty").click();
  assert.equal(await page.locator("[data-job-group]").count(),29);assert.equal(await page.locator("[data-job-group]:disabled").count(),0);
  for(const g of sourceGroups){await page.locator('[data-job-group="'+g.id+'"]').click();assert.equal(await page.locator("[data-role-tag]").count(),g.jobs.length)}
  await page.locator('[data-job-group="directing"]').click();await page.locator("[data-role-tag]").first().click();await page.locator("#skillNext").click();
  await page.locator(".catalog-section").first().waitFor();assert.equal(await page.locator(".catalog-section").count(),21);
  assert.equal(await page.locator('button[data-schema-value^="__LABEL__"]').count(),0);
  await page.locator(".catalog-section summary").first().click();await page.locator(".catalog-section").first().locator("[data-schema-value]").first().click();
  await page.locator("#skillNext").click();await page.locator("#skillTravel").waitFor();await page.locator("#skillNext").click();
  await page.locator('[data-skill-media="images"]').waitFor();await page.locator("#skillNext").click();await page.locator("#skillSheet").waitFor({state:"hidden"});
  const initialSpecialty=(await api("/specialties"))[0];assert.equal(initialSpecialty.status,"submitted");assert.equal(initialSpecialty.group,"directing");assert.ok(initialSpecialty.schemaAnswers["0"].length);
  pass("all 29 job groups enabled; source sections and labels render; specialty submits and persists");
  const png=Buffer.from(await page.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=32;c.getContext("2d").fillRect(0,0,32,32);return c.toDataURL("image/png").split(",")[1]}),"base64");
  const video=Buffer.from(await page.evaluate(async()=>{const c=document.createElement("canvas");c.width=c.height=32;const stream=c.captureStream(10),r=new MediaRecorder(stream,{mimeType:"video/webm"}),chunks=[];const result=new Promise(resolve=>{r.ondataavailable=e=>chunks.push(e.data);r.onstop=async()=>{resolve(btoa(String.fromCharCode(...new Uint8Array(await new Blob(chunks).arrayBuffer()))));stream.getTracks().forEach(t=>t.stop())}});r.start();c.getContext("2d").fillRect(0,0,32,32);await new Promise(resolve=>setTimeout(resolve,150));r.stop();return result}),"base64");
  const wave=Buffer.alloc(46);wave.write("RIFF",0);wave.writeUInt32LE(38,4);wave.write("WAVEfmt ",8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(8000,24);wave.writeUInt32LE(16000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write("data",36);wave.writeUInt32LE(2,40);
  const upload=async(kind,name,mimeType,buffer)=>api("/media?kind="+kind,{method:"POST",multipart:{file:{name,mimeType,buffer}}},201);
  const media={image:await upload("profile_images","profile.png","image/png",png),pdf:await upload("profile_documents","resume.pdf","application/pdf",Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF")),audio:await upload("profile_audio","audio.wav","audio/wav",wave),video:await upload("profile_videos","intro.webm","video/webm",video)};
  const sample=f=>f.type==="text"?"Catalog test":f.type==="number"?25:f.type==="date"?{y:1403,m:12,d:30}:f.type==="rich_text"?"<p>متن <b>حرفه‌ای</b></p>":f.type==="json"?{phone:"021000000",amount:100}:f.type==="list"?[f.key==="social_links"?"https://example.test/portfolio":"نمونه مهارت"]:f.type==="select"?(f.options?.items?.[0]?.value||""):f.type==="multiselect"?(f.options?.items||[]).slice(0,2).map(o=>o.value):f.type==="gallery"?[media.image]:f.type==="video_gallery"?[media.video]:f.type==="file"?[JSON.stringify(f.options.accepted).includes("pdf")?media.pdf:JSON.stringify(f.options.accepted).includes("audio")?media.audio:JSON.stringify(f.options.accepted).includes("video")?media.video:media.image]:"نمونه توضیحات";
  for(const t of sourceTypes){
   me=await api("/me");const p={typeId:t.id,subtypeIds:t.subtypes.length?[t.subtypes[0].id]:[],status:"complete",fields:Object.fromEntries(t.fields.map(f=>[f.key,sample(f)]))};
   await api("/me/profile",{method:"PUT",data:{version:me.version,profile:{...me.profile,professional:p}}});
   const stored=(await api("/me")).profile.professional;const expected={...p,fields:Object.fromEntries(Object.entries(p.fields).filter(([,v])=>v!==null&&v!==""&&(!Array.isArray(v)||v.length)&&(!(v&&typeof v==="object"&&!Array.isArray(v))||Object.keys(v).length)))};assert.deepEqual(stored,expected,t.slug);
  }
  pass("all 29 profile types and all 104 fields round-trip through the database, including PDF, audio, video and rich text");
  me=await api("/me");
  const update=async(p,want)=>api("/me/profile",{method:"PUT",data:{version:me.version,profile:{...me.profile,professional:p}}},want);
  await update({typeId:3,subtypeIds:[],status:"complete",fields:{}},422);
  await update({typeId:1,subtypeIds:[8],status:"draft",fields:{}},422);
  await update({typeId:2,subtypeIds:[],status:"draft",fields:{eye_color:["invalid"]}},422);
  await update({typeId:2,subtypeIds:[],status:"draft",fields:{photo_gallery:Array(51).fill(media.image)}},422);
  await update({typeId:2,subtypeIds:[],status:"draft",fields:{resume_pdf:[media.image]}},422);
  await update({typeId:4,subtypeIds:[],status:"draft",fields:{artistic_bio:"<img src=x onerror=alert(1)>"}},422);
  await api("/media?kind=profile_documents",{method:"POST",multipart:{file:{name:"fake.pdf",mimeType:"application/pdf",buffer:Buffer.from("<script>evil</script>")}}},422);
  const other=await browser.newContext(),second="catalog-other-"+Date.now()+"@example.test";
  fs.writeFileSync(path.join(out,"fixture.json"),JSON.stringify({email,second},null,2));
  assert.equal((await other.request.post(base+"/api/v1/auth/register",{headers,data:{email:second,password,first:"Catalog",last:"Other"}})).status(),201);
  const theirs=await(await other.request.get(base+"/api/v1/me")).json();
  assert.equal((await other.request.put(base+"/api/v1/me/profile",{headers,data:{version:theirs.version,profile:{...theirs.profile,professional:{typeId:2,subtypeIds:[],status:"draft",fields:{resume_pdf:[media.pdf]}}}}})).status(),422);
  await other.close();
  pass("required fields, subtype parent, options, gallery limits, rich-text injection, spoofed PDF and cross-account files are rejected");
  for(const g of sourceGroups){
   const answers=Object.fromEntries(g.schema.map((s,i)=>[String(i),[...new Set(s.items.filter(v=>!v.startsWith("__LABEL__:")))]]));
   await api("/specialties/"+initialSpecialty.id+"?submit=true",{method:"PUT",data:{...initialSpecialty,group:g.id,roles:[g.jobs[0]],schemaAnswers:answers}});
   const stored=(await api("/specialties"))[0];assert.equal(stored.group,g.id);assert.deepEqual(stored.schemaAnswers,Object.fromEntries(Object.entries(answers).filter(([,v])=>v.length)));
  }
  pass("every supplied specialty option persists across all 29 groups and 230 sections");
  // Check actual React rendering for every supplied profile type.
  await page.goto(base+"/profile");await page.locator("#profileType").waitFor();
  for(const t of sourceTypes){await page.locator("#profileType").selectOption(String(t.id));assert.equal(await page.locator("[data-profile-field]").count(),t.fields.length,t.slug)}
  await page.locator("#profileType").selectOption("15");assert.equal(await page.locator('[data-profile-field="accepts_paid_reviews"] select:disabled').count(),1);
  await page.locator("#profileType").selectOption("3");await page.locator('[data-profile-field="company_name"] input').fill("Contact studio");
  const contacts=page.locator('[data-profile-field="contact_info"]');await contacts.getByLabel("عنوان اطلاعات").fill("phone");await contacts.getByRole("button",{name:"افزودن",exact:true}).click();await contacts.getByLabel("phone",{exact:true}).fill("021123456");
  await page.locator("#saveProfile").click();await page.waitForFunction(()=>document.querySelector("#saveProfile").disabled);
  assert.equal((await api("/me")).profile.professional.fields.contact_info.phone,"021123456");
  pass("all 29 forms render, missing source options remain explicit, and contact information saves through the friendly object editor");
  await page.locator("#profileType").selectOption("14");await page.locator('[data-catalog-option="film_poster"]').click();
  let enter,release;const entered=new Promise(resolve=>enter=resolve),gate=new Promise(resolve=>release=resolve);
  await page.route("**/api/v1/media?kind=profile_images",async route=>{enter();await gate;await route.continue()},{times:1});
  await page.locator('[data-catalog-upload="portfolio_gallery"]').setInputFiles({name:"concurrent.png",mimeType:"image/png",buffer:png});await entered;
  await page.locator('[data-profile-field="studio_name"] input').fill("Edit during upload");
  const uploaded=page.waitForResponse(r=>r.url().includes("/media?kind=profile_images")&&r.ok());release();await uploaded;
  await page.locator("#saveProfile:enabled").waitFor();

  await page.locator("#saveProfile").click();await page.waitForFunction(()=>document.querySelector("#saveProfile").disabled);
  assert.equal((await api("/me")).profile.professional.fields.studio_name,"Edit during upload");
  pass("editing fields while files upload preserves both changes");
  for(const theme of ["light","dark"]){
   if(await page.locator("html").getAttribute("data-theme")!==theme){await page.locator("#themeBtn").click();await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)}
   for(const width of [1440,390]){
    await page.setViewportSize({width,height:950});await page.screenshot({path:path.join(out,"profile-"+theme+"-"+width+".png"),fullPage:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"profile mobile overflow");
   }
  }
  await page.reload();await page.locator("#profileType").waitFor();assert.equal(await page.locator("#profileType").inputValue(),"14");assert.equal(await page.locator('[data-catalog-option="film_poster"]').getAttribute("aria-checked"),"true");
  assert.deepEqual(errors,[]);
  pass("profile edits survive reload and render in light/dark themes on desktop/mobile");
  fs.writeFileSync(path.join(out,"verification.json"),JSON.stringify({url:base,verifiedAt:new Date().toISOString(),counts:{types:29,subtypes:445,fields:104,groups:29,jobs:308,sections:230,items:3061},passed,fixtures:[email,second]},null,2));
 }finally{await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
