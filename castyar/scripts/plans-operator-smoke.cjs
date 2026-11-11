// Local Docker only. Assigns plans only to the synthetic account created here.
const {request}=require('../.cache/qa/node_modules/playwright');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
(async()=>{
 const base='http://127.0.0.1:13100';
 const ctx=await request.newContext({baseURL:base,extraHTTPHeaders:{Origin:base,'X-Requested-With':'Castyar'}});
 try{
  const created=await ctx.post('/api/v1/auth/register',{data:{email:`plan-operator-${Date.now()}@example.test`,password:'Plan-operator-test-2026'}});
  assert.equal(created.status(),201,await created.text());
  let me=await (await ctx.get('/api/v1/me')).json();
  assert.match(me.userId,/^[a-f0-9-]{36}$/);assert.equal(me.entitlements.id,'free');
  const docker=args=>execFileSync('docker',['compose','-f','castyar/compose.yaml',...args],{encoding:'utf8'}).trim();
  const sql=`SELECT id FROM profiles WHERE identity_user_id='${me.userId}'`;
  const id=docker(['exec','-T','postgres','sh','-c','psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "$1"','sh',sql]);
  assert.match(id,/^\d+$/);
  let version=me.version;
  for(const plan of ['silver','gold','free']){
   docker(['exec','-T','api','app','plan','set',id,plan]);
   me=await (await ctx.get('/api/v1/me')).json();
   assert.equal(me.plan,plan);assert.equal(me.entitlements.id,plan);assert.equal(me.version,version+1);version=me.version;
  }
  const rejected=await ctx.put('/api/v1/me',{data:{version,plan:'gold'}});
  assert.equal(rejected.status(),400);
  console.log('PASS: operator assignments persist in PostgreSQL, increment profile version, update /me permissions, reject browser self-upgrade. Local synthetic account only.');
 }finally{await ctx.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1});
