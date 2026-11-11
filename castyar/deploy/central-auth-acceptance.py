#!/usr/bin/env python3
"""Private operator acceptance; prints statuses, never OTPs/tokens/cookies."""
import argparse,http.cookies,json,os,sys,urllib.request,urllib.error
from pathlib import Path
def main():
 p=argparse.ArgumentParser();p.add_argument('action',choices=['smoke','start','verify','checks','logout']);p.add_argument('--state',type=Path,required=True);p.add_argument('--base',default='https://185.26.32.132');p.add_argument('--phone');p.add_argument('--purpose',choices=['login','registration'],default='login');args=p.parse_args()
 os.umask(0o077);state=json.loads(args.state.read_text()) if args.state.exists() else {'cookies':{}}
 def call(method,path,body=None,want=200):
  headers={'Host':'185.26.32.132','Origin':'https://185.26.32.132','X-Requested-With':'Castyar','X-Castyar-CSRF':state.get('csrf',''),'Cookie':'; '.join(k+'='+v for k,v in state['cookies'].items())}
  if body is not None:headers['Content-Type']='application/json'
  req=urllib.request.Request(args.base+'/api/v1'+path,data=json.dumps(body).encode() if body is not None else None,method=method,headers=headers)
  try:response=urllib.request.urlopen(req,timeout=25)
  except urllib.error.HTTPError as e:response=e
  raw=response.read(262145);result=json.loads(raw) if len(raw)<262145 else {}
  for text in response.headers.get_all('Set-Cookie',[]):
   cookies=http.cookies.SimpleCookie();cookies.load(text)
   for name,value in cookies.items():
    if value.value:state['cookies'][name]=value.value
    else:state['cookies'].pop(name,None)
  if path=='/auth/config':state['csrf']=result.get('csrfToken','')
  args.state.write_text(json.dumps(state));args.state.chmod(0o600)
  print(method,path,'HTTP',response.status,flush=True)
  if response.status!=want:raise SystemExit('Acceptance stopped; expected HTTP '+str(want)+'. No secret response data printed.')
  return result
 if args.action in ['smoke','start']:
  config=call('GET','/auth/config');assert config.get('allowPassword') is False and config.get('provider')=='central'
  call('POST','/auth/login',{},403);call('POST','/auth/register',{},403)
  call('POST','/auth/phone/start',{'phone':'invalid','purpose':'login','first':'','last':''},422)
  call('GET','/auth/session',want=401)
 if args.action=='start':
  if not args.phone:raise SystemExit('Explicit owner phone is required')
  call('POST','/auth/phone/start',{'phone':args.phone,'purpose':args.purpose,'first':'Castyar' if args.purpose=='registration' else '', 'last':'Acceptance' if args.purpose=='registration' else ''})
  print('Latest SMS challenge requested. Supply only its received five-digit code through stdin.',flush=True)
 if args.action=='verify':
  code=sys.stdin.readline(128).strip()
  if len(code)!=5 or not code.isdecimal():raise SystemExit('Five-digit code required; no code printed.')
  call('POST','/auth/phone/verify',{'code':code})
 if args.action in ['verify','checks']:
  call('GET','/auth/session');call('GET','/me');call('POST','/auth/refresh',{});call('GET','/auth/session');call('POST','/auth/sessions/list',{'page_token':''});print('PASS: identity, profile, refresh and device inventory.',flush=True)
 if args.action=='logout':
  call('POST','/auth/logout',{});call('GET','/auth/session',want=401);print('PASS: local logout and access rejection.',flush=True)
if __name__=='__main__':main()
