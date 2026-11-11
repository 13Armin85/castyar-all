#!/usr/bin/env python3
"""Install private SMS secrets and optionally activate a verified phone rollout.

Never takes a key on the command line and never prints credentials. Run as root
on the existing Castyar Ubuntu host. Default mode stages the feature disabled.
"""
import argparse, datetime as dt, json, os, re, secrets, shutil, subprocess
from pathlib import Path

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--key-file',type=Path)
    parser.add_argument('--template-id',type=int,default=284160)
    parser.add_argument('--enable',action='store_true')
    parser.add_argument('--acceptance-receipt',type=Path)
    parser.add_argument('--no-restart',action='store_true')
    args=parser.parse_args()
    if os.geteuid()!=0:raise SystemExit('Run as root on the Castyar Ubuntu host.')
    if args.template_id<1:raise SystemExit('A positive approved template ID is required.')
    os.umask(0o077)
    root=Path('/opt/castyar-all');private=Path('/opt/castyar-secrets/identity-phone')
    if not (root/'identity-service/compose.yaml').is_file():raise SystemExit('Castyar installation not found.')
    key=None
    if args.key_file:
        key=args.key_file.read_bytes().strip()
        if len(key)<32 or len(key)>4096 or b'\n' in key or b'\r' in key:raise SystemExit('Invalid raw SMS.ir key file; no key was printed.')
    if args.enable:
        if not args.acceptance_receipt:raise SystemExit('Activation requires a recent real SMS acceptance receipt.')
        receipt=json.loads(args.acceptance_receipt.read_text())
        age=dt.datetime.now(dt.timezone.utc)-dt.datetime.fromisoformat(receipt['verified_at'].replace('Z','+00:00'))
        if receipt.get('application')!='castyar' or not all(receipt.get(k) is True for k in ['live_sms_verified','otp_replay_rejected','session_revoked']) or not dt.timedelta(0)<=age<=dt.timedelta(days=1):raise SystemExit('Real SMS acceptance receipt is invalid or too old.')
        if key is None and not (private/'smsir-api-key').is_file():raise SystemExit('SMS.ir is not configured.')
    private.mkdir(parents=True,exist_ok=True,mode=0o700);os.chown(private,10001,10001);private.chmod(0o700)
    def install(name,value):
        destination=private/name;tmp=private/(name+'.'+secrets.token_hex(8)+'.tmp')
        with tmp.open('xb') as out:out.write(value+b'\n')
        os.chown(tmp,10001,10001);tmp.chmod(0o400);os.replace(tmp,destination)
    if not (private/'otp-hmac').exists():install('otp-hmac',secrets.token_hex(32).encode())
    if key is not None:install('smsir-api-key',key)
    override=root/'identity-service/compose.override.yaml'
    text=override.read_text() if override.exists() else 'services:\n  identity-api:\n'
    mount='      - /opt/castyar-secrets/identity-phone:/run/phone-auth:ro'
    if mount not in text:
        block=re.search(r'^  identity-api:\n(.*?)(?=^  [^ ]|\Z)',text,re.M|re.S)
        if not block or re.search(r'^    volumes:',block.group(1),re.M):raise SystemExit('Review the identity-api override volume block before adding the secret mount.')
        if override.exists():shutil.copy2(override,private/'compose.override.before-phone.yaml')
        text=text[:block.start()]+text[block.start():].replace('  identity-api:\n','  identity-api:\n    volumes:\n'+mount+'\n',1)
        override.write_text(text);override.chmod(0o600)
    def setenv(path,values):
        lines=path.read_text().splitlines()
        lines=[line for line in lines if line.split('=',1)[0].strip() not in values]
        path.write_text('\n'.join(lines)+'\n'+''.join(k+'='+v+'\n' for k,v in values.items()));path.chmod(0o600)
    enabled=(private/'smsir-api-key').is_file()
    values={'IDENTITY_OTP_SECRET_FILE':'/run/phone-auth/otp-hmac','SMSIR_API_KEY_FILE':'/run/phone-auth/smsir-api-key' if enabled else '', 'SMSIR_TEMPLATE_ID':str(args.template_id),'SMSIR_PARAMETER':'CODE'}
    if args.enable:values['IDENTITY_PHONE_ONLY']='true'
    setenv(root/'identity-service/.env',values)
    if args.enable:setenv(root/'castyar/backend/.env',{'AUTH_PHONE_ONLY':'true'})
    for project in ['identity-service','castyar']:subprocess.run(['docker','compose','--project-directory',str(root/project),'config','--quiet'],check=True)
    if not args.no_restart:
        subprocess.run(['docker','compose','--project-directory',str(root/'identity-service'),'up','-d','--no-build','--no-deps','--wait','--wait-timeout','120','identity-api'],check=True)
        if args.enable:subprocess.run(['docker','compose','--project-directory',str(root/'castyar'),'up','-d','--no-build','--no-deps','--wait','--wait-timeout','120','api'],check=True)
    print('SMS_CONFIGURED='+str(enabled).lower())
    print('Phone-only activation requested='+str(args.enable).lower())
    print('No SMS or session credential was printed. Existing application data is retained.')

if __name__=='__main__':main()
