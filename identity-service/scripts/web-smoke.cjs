// Run with IDENTITY_SERVICE_ID / IDENTITY_SERVICE_TOKEN in the process environment.
// Only a uniquely named synthetic identity is created. No credential is logged.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const zlib=require("node:zlib");
const base=process.env.IDENTITY_WEB_URL||"https://185.26.32.132/identity";
const token=process.env.IDENTITY_SERVICE_TOKEN,id=process.env.IDENTITY_SERVICE_ID;
if(!token||!id)throw Error("Consumer credentials required");
const headers={"Content-Type":"application/json","X-Service-Id":id,Authorization:"Bearer "+token};
const output=path.resolve(process.env.IDENTITY_QA_DIR||"../castyar/artifacts/identity-web");
fs.mkdirSync(output,{recursive:true});
const passed=[];
const pass=(message)=>{passed.push(message);console.log("PASS: "+message)};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function call(service,method,data,want=200,extra={}){
 await pause(120);
 const r=await fetch(base+"/api/rpc/"+service+"/"+method,{method:"POST",headers:{...headers,...extra},body:JSON.stringify(data)});
 const value=await r.json();assert.equal(r.status,want,method+": "+JSON.stringify(value));
 return value;
}
function png(){
 const crc=b=>{let n=0xffffffff;for(const byte of b){n^=byte;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0)}return (n^0xffffffff)>>>0};
 const chunk=(type,data)=>{const name=Buffer.from(type),size=Buffer.alloc(4),checksum=Buffer.alloc(4);size.writeUInt32BE(data.length);checksum.writeUInt32BE(crc(Buffer.concat([name,data])));return Buffer.concat([size,name,data,checksum])};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(32,0);ihdr.writeUInt32BE(32,4);ihdr[8]=8;ihdr[9]=6;
 return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",ihdr),chunk("IDAT",zlib.deflateSync(Buffer.alloc(32*(1+32*4)))),chunk("IEND",Buffer.alloc(0))]);
}
(async()=>{
 const ready=await fetch(base+"/api/readyz");assert.equal(ready.status,200);assert.equal((await ready.json()).status,"SERVING");
 const contract=await(await fetch(base+"/api/contract")).json();assert.equal(contract.methods.length,10);assert.ok(!contract.methods.some(m=>m.name==="ImportAvatar"));
 const page=await(await fetch(base)).text();assert.ok(!page.includes(token));
 const proto=await fetch(base+"/api/downloads/identity.proto");assert.equal(proto.status,200);assert.match(await proto.text(),/service AvatarService/);
 assert.equal((await fetch(base+"/api/downloads/client.zip")).status,401);
 assert.equal((await fetch(base+"/api/rpc/grpc.health.v1.Health/Check",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})).status,401);
 await call("grpc.health.v1.Health","Check",{},401,{Authorization:"Bearer "+crypto.randomBytes(32).toString("hex")});
 await call("grpc.health.v1.Health","Check",{},403,{Origin:"https://invalid.example"});
 await call("identity.v1.AvatarService","ImportAvatar",{},404);
 await call("identity.v1.IdentityService","GetUser",{id:"invalid-uuid"},400);
 assert.equal((await call("grpc.health.v1.Health","Check",{})).status,"SERVING");
 pass("trusted HTTPS, public contract, live gRPC health and protected requests/downloads");
 const archive=await fetch(base+"/api/downloads/client.zip",{headers});assert.equal(archive.status,200);const bytes=Buffer.from(await archive.arrayBuffer());assert.equal(bytes.subarray(0,2).toString(),"PK");
 fs.writeFileSync(path.join(output,"identity-grpc-client.zip"),bytes);
 pass("authenticated SDK download");
 const email="web-smoke-"+Date.now()+"@example.test",password="Web-smoke-password-2026";
 fs.writeFileSync(path.join(output,"fixture.json"),JSON.stringify({email},null,2));
 const session=await call("identity.v1.IdentityService","Register",{email,password,firstName:"Web",lastName:"Smoke"});
 const userID=session.user.id;
 const auth=await call("identity.v1.IdentityService","Authenticate",{email,password});
 assert.equal(auth.user.id,userID);
 assert.equal((await call("identity.v1.IdentityService","ValidateSession",{token:session.token})).id,userID);
 assert.equal((await call("identity.v1.IdentityService","GetUser",{id:userID})).email,email);
 assert.equal((await call("identity.v1.IdentityService","BatchGetUsers",{ids:[userID]})).users[0].id,userID);
 await call("identity.v1.IdentityService","Register",{email,password,firstName:"Web",lastName:"Smoke"},409);
 await call("identity.v1.IdentityService","Authenticate",{email,password:"wrong-password"},401);
 pass("registration, login, shared UUID, session validation and user reads");
 const image=png(),avatar=await call("identity.v1.AvatarService","SetAvatar",{sessionToken:session.token,name:"web-smoke.png",data:image.toString("base64"),expectedAvatarId:""});
 const photo=await call("identity.v1.AvatarService","GetAvatar",{userId:userID,avatarId:avatar.id});
 assert.deepEqual(Buffer.from(photo.data,"base64"),image);assert.equal(avatar.sha256,crypto.createHash("sha256").update(image).digest("hex"));
 await call("identity.v1.AvatarService","SetAvatar",{sessionToken:session.token,name:"invalid.txt",data:Buffer.from("not an image").toString("base64"),expectedAvatarId:avatar.id},400);
 await call("identity.v1.AvatarService","DeleteAvatar",{sessionToken:session.token,avatarId:avatar.id});
 await call("identity.v1.AvatarService","GetAvatar",{userId:userID,avatarId:avatar.id},404);
 for(const t of [session.token,auth.token])await call("identity.v1.IdentityService","RevokeSession",{token:t});
 await call("identity.v1.IdentityService","ValidateSession",{token:session.token},401);
 pass("avatar upload/read/delete, image validation and session revocation");
 if(process.env.PLAYWRIGHT_MODULE){
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({headless:true});
  try{
   const context=await browser.newContext({viewport:{width:1440,height:1050}}),page=await context.newPage(),errors=[];
   page.on("pageerror",e=>errors.push(e.message));
   await page.goto(base);await page.getByText("سرویس فعال است",{exact:true}).waitFor();
   await page.getByRole("button",{name:"تنظیم دسترسی",exact:true}).click();
   await page.locator("#service-id").fill(id);await page.locator("#service-token").fill(token);
   await page.getByRole("button",{name:"استفاده از این دسترسی"}).click();
   await page.getByRole("button",{name:"ارسال درخواست"}).click();
   await page.getByLabel("پاسخ JSON").waitFor();assert.match(await page.getByLabel("پاسخ JSON").innerText(),/SERVING/);
   assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
   await page.evaluate(()=>window.scrollTo(0,0));await pause(300);
   await page.screenshot({path:path.join(output,"portal-desktop.png"),fullPage:true});
   await page.setViewportSize({width:390,height:844});
   await page.screenshot({path:path.join(output,"portal-mobile.png"),fullPage:true});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),"mobile page overflow");
   await page.locator(".method-link").filter({hasText:"GetUser"}).filter({hasNotText:"BatchGetUsers"}).click();
   await page.getByLabel("بدنه درخواست JSON").fill(JSON.stringify({id:userID}));
   await page.getByRole("button",{name:"ارسال درخواست"}).click();
   await page.waitForFunction(()=>document.querySelector('[aria-label="پاسخ JSON"]')?.textContent.includes("web-smoke-"));
   await page.reload();await page.getByText("سرویس فعال است",{exact:true}).waitFor();
   assert.equal(await page.getByRole("button",{name:"تنظیم دسترسی",exact:true}).count(),1);
   assert.deepEqual(errors,[]);
   pass("React UI health/user requests, mobile layout and credentials cleared on reload");
  }finally{await browser.close()}
 }
 fs.writeFileSync(path.join(output,"verification.json"),JSON.stringify({url:base,verifiedAt:new Date().toISOString(),passed,fixtureEmail:email,SDK_SHA256:crypto.createHash("sha256").update(bytes).digest("hex")},null,2));
 console.log("Test account: "+email);
})().catch(e=>{console.error(e.message);process.exitCode=1});
