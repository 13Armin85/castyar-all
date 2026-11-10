#!/usr/bin/env python3
"""Apply the additive profile catalog after backups; remove only explicit QA users."""
from pathlib import Path
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import urllib.request
import http.cookiejar
import uuid

ROOT=Path("/opt/castyar-all")
APP=ROOT/"castyar"
TRANSFER=Path("/opt/castyar-transfer")
os.environ.update(COMPOSE_ANSI="never",COMPOSE_PROGRESS="plain")
def run(args,**kw):return subprocess.run(args,check=True,**kw)
def sql(container,query):
 return subprocess.check_output(["docker","exec","-i",container,"sh","-c",'exec psql -X -A -t -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],input=query,text=True).strip()
def info():
 return {"appProfiles":int(sql("castyar-postgres-1","SELECT count(*) FROM profiles;")),"identityUsers":int(sql("castyar-identity-identity-postgres-1","SELECT count(*) FROM users;")),"avatars":sql("castyar-identity-identity-postgres-1","SELECT user_id::text||'|'||sha256 FROM avatar ORDER BY user_id;").splitlines(),"identityUUIDs":sql("castyar-identity-identity-postgres-1","SELECT id::text FROM users ORDER BY id;").splitlines()}
def verify():
 with urllib.request.urlopen("http://127.0.0.1:13000/api/v1/profile-catalog",timeout=15) as r:c=json.load(r)
 counts={"types":len(c["profileTypes"]),"subtypes":sum(len(t["subtypes"]) for t in c["profileTypes"]),"fields":sum(len(t["fields"]) for t in c["profileTypes"]),"groups":len(c["groups"]),"jobs":sum(len(g["jobs"]) for g in c["groups"]),"sections":sum(len(g["schema"]) for g in c["groups"]),"items":sum(len(s["items"]) for g in c["groups"] for s in g["schema"])}
 assert counts==dict(types=29,subtypes=445,fields=104,groups=29,jobs=308,sections=230,items=3061),counts
 tables=["catalog_profile_types","catalog_profile_subtypes","catalog_profile_fields","catalog_specialty_groups","catalog_group_jobs","catalog_schema_sections","catalog_schema_items"]
 for name,count in zip(tables,counts.values()):assert int(sql("castyar-postgres-1",f"SELECT count(*) FROM {name};"))==count,(name,count)
 with urllib.request.urlopen("http://127.0.0.1:13000/readyz",timeout=15) as r:assert r.status==200
 return counts
def deploy(archive):
 assert ROOT.is_dir() and APP.is_dir()
 stamp=dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d-%H%M%S")
 backup=TRANSFER/("profile-catalog-"+stamp);backup.mkdir(mode=0o700)
 before=info();(backup/"before.json").write_text(json.dumps(before,indent=2))
 for container,name in [("castyar-postgres-1","application"),("castyar-identity-identity-postgres-1","identity")]:
  dest=backup/(name+".dump")
  with dest.open("wb") as f:run(["docker","exec",container,"sh","-c",'exec pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],stdout=f)
  dest.chmod(0o600)
 for name in ["backend","frontend"]:run(["docker","tag","castyar-"+name+":dev","castyar-"+name+":before-catalog-"+stamp])
 run(["docker","load","-i",str(archive)])
 for name in ["backend","frontend"]:run(["docker","tag","castyar-"+name+":catalog","castyar-"+name+":dev"])
 compose=["docker","compose"]
 try:
  run(compose+["run","--rm","--no-deps","--pull","never","init"],cwd=APP)
  run(compose+["up","-d","--no-build","--pull","never","--no-deps","--wait","--wait-timeout","180","api","frontend"],cwd=APP)
  counts=verify()
 except Exception:
  for name in ["backend","frontend"]:run(["docker","tag","castyar-"+name+":before-catalog-"+stamp,"castyar-"+name+":dev"])
  run(compose+["up","-d","--no-build","--pull","never","--no-deps","--wait","api","frontend"],cwd=APP)
  raise
 after=info();assert after==before,"Original identities or profiles changed unexpectedly"
 report={"deployedAt":stamp,"url":"http://185.26.32.132/profile","catalog":counts,"backup":str(backup),"originalDataPreserved":True,"identityGRPCUnchanged":True,"images":["castyar-backend:dev","castyar-frontend:dev"]}
 (backup/"deployment.json").write_text(json.dumps(report,indent=2)+"\n")
 print(json.dumps(report,indent=2),flush=True)
def cleanup(emails):
 for email in emails:
  assert re.fullmatch(r"catalog-(smoke|other)-\d+@example\.test",email),"Only explicitly named catalog fixtures can be removed"
  opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
  def api(path,method="GET",body=None):
   request=urllib.request.Request("http://127.0.0.1:13000/api/v1"+path,data=json.dumps(body).encode() if body is not None else None,method=method,headers={"X-Requested-With":"Castyar","Content-Type":"application/json"})
   with opener.open(request,timeout=30) as r:return json.load(r)
  api("/auth/login","POST",dict(email=email,password="Catalog-smoke-password-2026"))
  me=api("/me");assert me["loginEmail"]==email
  identity=str(uuid.UUID(me["userId"]));owner=f"(SELECT id FROM profiles WHERE identity_user_id='{identity}')"
  media=sql("castyar-postgres-1",f"BEGIN; DELETE FROM specialties WHERE profile_id={owner}; DELETE FROM profile_professional WHERE profile_id={owner}; DELETE FROM profile_media WHERE profile_id={owner}; SELECT id FROM media WHERE profile_id={owner}; COMMIT;").splitlines()
  for mid in media:
   if mid in ("BEGIN","COMMIT","") or mid.startswith("DELETE "):continue
   assert re.fullmatch(r"\d+",mid);api("/media/"+mid,"DELETE")
  api("/auth/logout","POST")
  sql("castyar-postgres-1",f"DELETE FROM profiles WHERE identity_user_id='{identity}';")
  sql("castyar-identity-identity-postgres-1",f"DELETE FROM users WHERE id='{identity}' AND email='{email}';")
  print("Removed named synthetic fixture: "+email,flush=True)
 verify();print(json.dumps(info(),indent=2),flush=True)
if __name__=="__main__":
 parser=argparse.ArgumentParser();parser.add_argument("--images",type=Path);parser.add_argument("--cleanup",nargs="+");parser.add_argument("--verify",action="store_true");a=parser.parse_args()
 if a.cleanup:cleanup(a.cleanup)
 elif a.verify:print(json.dumps(verify(),indent=2))
 else:
  assert a.images and a.images.resolve().is_relative_to(TRANSFER)
  deploy(a.images.resolve())
