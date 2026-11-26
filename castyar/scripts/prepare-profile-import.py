"""Read XLSX values as data only and prepare an auditable private import bundle.

No macros, formulas, hyperlinks or text in the operations column are executed.
The workbook and output contain personal data and must never be committed.
"""
import argparse,collections,datetime,hashlib,json,re,uuid,zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
def tag(name):return '{'+NS+'}'+name
def text(value):return str(value or '').strip()
def clean(value):return '' if text(value) in ['', '—', '-'] else text(value)
def normal(value):return re.sub(r'\s+',' ',clean(value).replace('ي','ی').replace('ك','ک').replace('\u200c',' ')).strip()
def phone(value):
 value=clean(value).translate(str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'))
 return '+98'+value[1:] if re.fullmatch(r'09[0-9]{9}',value) else None
def public_text(value):
 if not value:return ''
 value=re.sub(r'(?<![0-9])(?:\+98|0)9[0-9]{9}(?![0-9])','•••',value)
 return value if value.strip('• ') else 'کاربر کست‌یار'

def workbook(path):
 with zipfile.ZipFile(path) as archive:
  shared=[]
  if 'xl/sharedStrings.xml' in archive.namelist():
   shared=[''.join(t.text or '' for t in cell.iter(tag('t'))) for cell in ET.fromstring(archive.read('xl/sharedStrings.xml'))]
  links={v.attrib['Id']:v.attrib['Target'] for v in ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))}
  sheets=list(ET.fromstring(archive.read('xl/workbook.xml')).find(tag('sheets')))
  if len(sheets)!=1:raise ValueError('Review multiple worksheets before importing')
  target=links[sheets[0].attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']]
  member=target.lstrip('/') if target.startswith('/') else 'xl/'+target
  rows=[]
  for row in ET.fromstring(archive.read(member)).find(tag('sheetData')):
   cells={}
   for cell in row:
    if cell.find(tag('f')) is not None:raise ValueError('Formula found; explicit value review required')
    value=cell.findtext(tag('v'));kind=cell.attrib.get('t','n')
    if kind=='s':value=shared[int(value)]
    elif kind=='inlineStr':value=''.join(t.text or '' for t in cell.iter(tag('t')))
    cells[cell.attrib['r']]='' if value is None else value
   if any(v!='' for v in cells.values()):rows.append((int(row.attrib['r']),cells))
  return rows

def mapping(root):
 data=json.loads((root/'backend/internal/catalog/data/specialty-groups.json').read_text(encoding='utf-8'))['data']
 types=json.loads((root/'backend/internal/catalog/data/profile-types.json').read_text(encoding='utf-8'))
 return data,{v['slug']:v['id'] for v in types}

TYPE_GROUP={
 'بازیگر':'acting','کارگردان':'directing','نویسنده و فیلمنامه نویس':'writing','تهیه کننده':'production',
 'تصویر':'image','گوینده':'voice','عوامل موسیقی':'music','صدا':'sound','تئاتر':'theater',
 'طراح لباس':'costume','گریم':'makeup','گرافیست':'graphic','تدوین و پس تولید':'editing','دوبله':'voice',
 'نقدکننده فیلم':'critic','طراحی صحنه و لباس':'scene','اجرا و رویداد':'event','ترجمه':'translation',
}

def classify(kind,specialty,groups):
 # Use the supplied profile type first. Broad/unknown types are resolved only
 # from an exact catalog label or job; otherwise keep a general profile.
 group_id=TYPE_GROUP.get(normal(kind))
 parts=[normal(p) for p in re.split(r'[\n،,]+',clean(specialty)) if clean(p) and not re.fullmatch(r'و\s*[0-9۰-۹]+\s*تا\s*بیشتر',normal(p))]
 if not group_id:
  for group in groups:
   if normal(specialty)==normal(group['label']) or any(p==normal(job) for p in parts for job in group['jobs']):
    group_id=group['id'];break
 group=next((g for g in groups if g['id']==group_id),None)
 if not group:return None,[]
 jobs=[job for job in group['jobs'] if any(normal(job)==part for part in parts)]
 if not jobs:
  aliases={'acting':'بازیگر','directing':'کارگردان','writing':'فیلمنامه‌نویس','production':'تهیه‌کننده','voice':'گوینده','makeup':'گریمور','costume':'طراح لباس'}
  candidate=aliases.get(group['id'])
  if candidate and any(normal(candidate)==normal(job) for job in group['jobs']):jobs=[next(job for job in group['jobs'] if normal(candidate)==normal(job))]
 return group,jobs

def prepare(source,output,root):
 sheet=workbook(source);header=sheet[0][1]
 assert list(header.values())[:2]==['شناسه','موجودیت'],'Unexpected spreadsheet headers'
 groups,type_ids=mapping(root)
 source_sha=hashlib.sha256(source.read_bytes()).hexdigest();batch='profiles-'+source_sha[:16]
 records=[];accounts={};issues=[]
 for row_number,cells in sheet[1:]:
  values={re.sub(r'\d','',ref):value for ref,value in cells.items()}
  source_id=int(values['A']);raw_phone=values.get('F','');normalized_phone=phone(raw_phone)
  source_user=clean(values.get('D'))
  # A dash is never an identity. Different people with a missing CST ID must
  # not be merged merely because the same placeholder appears in their rows.
  owner_key='phone:'+normalized_phone if normalized_phone else 'source:'+source_user if source_user else 'row:'+str(source_id)
  account_id=hashlib.sha256(owner_key.encode()).hexdigest()
  if account_id not in accounts:accounts[account_id]={'id':account_id,'phone':normalized_phone,'identity':str(uuid.uuid5(uuid.NAMESPACE_URL,'castyar:real-profile-import:'+owner_key)),'recordIds':[]}
  accounts[account_id]['recordIds'].append(source_id)
  if not normalized_phone:issues.append({'sourceRow':row_number,'sourceProfileId':source_id,'issue':'missing-mobile' if not clean(raw_phone) else 'invalid-mobile','imported':True})
  status=clean(values['K']);assert status in ['تایید شده','رد شده','نیازمند اصلاح'],('Unknown status',row_number)
  blue=clean(values['L']);assert blue in ['بله','خیر'],('Unknown blue badge',row_number)
  registered=datetime.datetime.strptime(values['M'][:16],'%Y/%m/%d %H:%M').replace(tzinfo=datetime.timezone(datetime.timedelta(hours=3,minutes=30))).astimezone(datetime.timezone.utc).isoformat()
  name=clean(values['E']);first,_,last=name.partition(' ')
  kind=clean(values.get('G'));specialty=clean(values.get('H'));group,jobs=classify(kind,specialty,groups)
  organization=clean(values.get('C'));entity=clean(values.get('B'))
  display=clean(values.get('I')) or (organization if entity=='سازمان' else '') or name
  for key,value in [('first',first),('last',last),('city',clean(values.get('J')))]:assert len(value)<=200,(row_number,key,'exceeds database limit')
  record={'sourceProfileId':source_id,'sourceRow':row_number,'sourceUserId':values['D'],'accountId':account_id,'first':first,'last':last,'name':name,'entity':entity,'organization':public_text(organization),'profileType':public_text(kind),'specialtyText':public_text(specialty),'displayName':public_text(display),'city':public_text(clean(values.get('J'))),'originalStatus':status,'reviewStatus':{'تایید شده':'active','رد شده':'rejected','نیازمند اصلاح':'revision'}[status],'blueBadge':blue=='بله','registeredAt':registered,'groupId':group['id'] if group else None,'typeId':type_ids.get(group['profile_type_slug'],0) if group else 0,'jobs':jobs,'originalCells':cells}
  records.append(record)
 assert len({r['sourceProfileId'] for r in records})==len(records),'Duplicate source profile IDs'
 assert len(records)==2966,'This reviewed workbook contains 2966 records plus one header row'
 payload={'batchId':batch,'sourceSha256':source_sha,'sourceFilename':source.name,'workbookRows':len(sheet),'rowCount':len(records),'headers':header,'accounts':list(accounts.values()),'records':records}
 output.mkdir(parents=True,exist_ok=True)
 (output/'profiles-private.json').write_text(json.dumps(payload,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
 summary={'workbookRows':len(sheet),'headerRows':1,'profileRecords':len(records),'sourceAccounts':len(accounts),'validMobileAccounts':sum(bool(a['phone']) for a in accounts.values()),'statuses':dict(collections.Counter(r['reviewStatus'] for r in records)),'blueBadges':sum(r['blueBadge'] for r in records),'nativeSpecialties':sum(r['groupId'] is not None for r in records),'generalProfiles':sum(r['groupId'] is None for r in records),'issues':issues,'allSourceCellsPreserved':True,'sourceSha256':source_sha,'bundleSha256':hashlib.sha256((output/'profiles-private.json').read_bytes()).hexdigest()}
 (output/'preparation-report.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 print(json.dumps(summary,ensure_ascii=True,indent=2))

if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--source',type=Path,required=True);parser.add_argument('--output',type=Path,required=True)
 args=parser.parse_args();prepare(args.source,args.output,Path(__file__).resolve().parents[1])
