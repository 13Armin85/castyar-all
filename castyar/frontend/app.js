/* ===== کست‌یار — پنل کاربری ===== */
(function(){
const API = window.CastyarAPI;
const $ = (s,el=document)=>el.querySelector(s);
const $$ = (s,el=document)=>[...el.querySelectorAll(s)];
const fa = n => String(n).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);
const ic = n => `<i data-lucide="${n}"></i>`;
const esc = s => String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const icons = () => window.lucide && lucide.createIcons();
const view = $('#view');

const DEFAULT_AVATAR = 'data:image/svg+xml,' + encodeURIComponent(
 `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E6E8EC"/><stop offset="1" stop-color="#D3D7DD"/></linearGradient></defs><rect width="120" height="120" fill="url(#g)"/><circle cx="60" cy="47" r="21" fill="#A1A7B0"/><path d="M20 112c4-24 20-36 40-36s36 12 40 36z" fill="#A1A7B0"/></svg>`);

const MAX_FILE = 2*1024*1024;
const OK_TYPES = ['image/jpeg','image/png'];
const LIMIT = 20;
const FREE_GALLERY_LIMIT = 5;
const limitOf = key => (key==='gallery' && $('#viewAs').value==='free') ? FREE_GALLERY_LIMIT : LIMIT;
const LANGS = ['فارسی','کردی','لری','مازندرانی','گیلانی','آذری','مشهدی','عربی','جنوبی','سایر'];

const state = {
  avatar: DEFAULT_AVATAR,
  langs: new Set(['فارسی']),
  otherLang: '',
  appearance: {height:'', weight:'', hair:'', eyes:''},
  personalSkills: new Set(),
  specialAppearanceStatus: 'no',
  specialAppearance: '',
  biography: '',
  profileSaved: {specialAppearance:false, biography:false, otherLang:false},
  awards: [],   // {id,url,done}
  gallery: [],
  acc: {first:'', last:'', gender:'', birth:null, province:'', city:'', email:'', instagram:'', imdb:''},
  nid: '', nidOk: false,
};
let uid = 0;
let version = 0, saveQueue = Promise.resolve(), loaded = false, conflicted = false;
let lastProfile=null, serverAvatarURL="", pendingAvatar=null, profileDirty=false, profileSaving=false, accountDirty=false, accountSaving=false;
const mediaURLs=profile=>[...(profile?.gallery||[]).map(x=>x.url),...(profile?.awards||[]).map(x=>x.url)].filter(Boolean);

function snapshotProfile(){
  return API.serialize({langs:state.langs,
    otherLang:state.otherLang,appearance:state.appearance,personalSkills:state.personalSkills,
    specialAppearanceStatus:state.specialAppearanceStatus,specialAppearance:state.specialAppearance,
    biography:state.biography,profileSaved:state.profileSaved,awards:state.awards.filter(x=>x.done),
    gallery:state.gallery.filter(x=>x.done),nid:/^\d{10}$/.test(toEn(state.nid))?toEn(state.nid):''});
}
function markAccountDirty(){accountDirty=true;syncAccountSave();}
function syncAccountSave(){
  const button=$('#saveAccount');if(!button) return;
  button.disabled=accountSaving||!accountDirty;
  button.innerHTML=accountSaving?'<span class="spin"></span>در حال ذخیره…':ic('save')+'ذخیره تغییرات';
  $('#accountPage').inert=accountSaving;
  $('#accountSaveHint').textContent=accountSaving?'در حال ذخیره اطلاعات حساب…':accountDirty?'تغییرات هنوز ذخیره نشده‌اند.':'اطلاعات ذخیره شده است.';
  $('#savedTag')?.classList.toggle('on',!accountDirty&&!accountSaving);icons();
}
async function saveAccountChanges(){
  if(!loaded||accountSaving||!accountDirty) return;
  for(const key of ['first','last']){
    if(!state.acc[key].trim()){$('#acc-'+key).focus();toast('نام و نام خانوادگی نمی‌تواند خالی باشد','circle-alert','err');return;}
  }
  for(const input of $$('#accountPage input[data-acc]')){if(!input.reportValidity()) return;}
  const nid=toEn(state.nid).trim();
  if(nid&&!/^\d{10}$/.test(nid)){
    $('#nidErr').textContent='کد ملی باید دقیقاً ۱۰ رقم باشد.';$('#nidField').classList.add('invalid');$('#nidInput').focus();return;
  }
  const account=API.serialize(state.acc);
  for(const key of Object.keys(account)){if(typeof account[key]==='string') account[key]=account[key].trim();}
  accountSaving=true;syncAccountSave();
  const task=saveQueue.then(async()=>{
    if(conflicted) throw new Error('اطلاعات در پنجره دیگری تغییر کرده؛ صفحه را تازه‌سازی کنید.');
    const result=await API.request('/me/account',{method:'PUT',body:{account,nid,version}});
    version=result.version;if(lastProfile) lastProfile.nid=nid;
    state.acc=account;state.nid=fa(nid);accountDirty=false;
    $$('#accountPage [data-acc]').forEach(input=>{input.value=account[input.dataset.acc];});
    if($('#nidInput')) $('#nidInput').value=state.nid;
    syncVerified();showSaved('اطلاعات حساب کاربری ذخیره شد');
  });
  saveQueue=task.catch(()=>{});
  try{await task;}
  catch(error){if(error.status===409) conflicted=true;toast('ذخیره نشد: '+error.message,'circle-alert','err');}
  finally{accountSaving=false;syncAccountSave();}
}
function markProfileDirty(){profileDirty=true;syncProfileSave();}
function syncProfileSave(){
  const button=$('#saveProfile');if(!button) return;
  button.disabled=profileSaving||!profileDirty;
  button.innerHTML=profileSaving?'<span class="spin"></span>در حال ذخیره…':ic('save')+'ذخیره تغییرات';
  $('#profilePage').inert=profileSaving;
  $('#profileSaveHint').textContent=profileSaving?'در حال ذخیره اطلاعات و تصاویر…':profileDirty?'تغییرات هنوز ذخیره نشده‌اند.':'اطلاعات ذخیره شده است.';
  $('#savedTag')?.classList.toggle('on',!profileDirty&&!profileSaving);icons();
}
async function savePublicProfile(){
  if(profileSaving||!profileDirty) return;
  if($('#otherInput')&&state.langs.has('سایر')&&!state.otherLang.trim()){ $('#otherField')?.classList.add('invalid');$('#otherInput')?.focus();return; }
  profileSaving=true;syncProfileSave();let profileCommitted=false;
  const task=saveQueue.then(async()=>{
    if(conflicted) throw new Error('اطلاعات در پنجره دیگری تغییر کرده؛ صفحه را تازه‌سازی کنید.');
    for(const kind of ['gallery','awards']) for(const item of state[kind]){
      if(!item.file) continue;
      const media=await API.upload(item.file,kind),preview=item.url;
      Object.assign(item,media);delete item.file;URL.revokeObjectURL(preview);
    }
    state.profileSaved.biography=true;
    if(state.langs.has('سایر')) state.profileSaved.otherLang=true;
    const profile=snapshotProfile();
    const result=await API.request('/me/profile',{method:'PUT',body:{profile,version}});
    version=result.version;profileCommitted=true;
    const keep=new Set(mediaURLs(profile)),removed=mediaURLs(lastProfile).filter(url=>!keep.has(url));lastProfile=profile;
    await Promise.all(removed.map(url=>API.request(url.replace('/api/v1',''),{method:'DELETE'}).catch(error=>{if(error.status!==409&&error.status!==404) console.warn('Media cleanup:',error.message);})));
    if(pendingAvatar){
      if(pendingAvatar.file){
        const media=await API.upload(pendingAvatar.file,'avatar',serverAvatarURL);
        URL.revokeObjectURL(pendingAvatar.url);serverAvatarURL=media.url;
      }else if(serverAvatarURL){await API.request(serverAvatarURL.replace('/api/v1',''),{method:'DELETE'});serverAvatarURL='';}
      pendingAvatar=null;state.avatar=serverAvatarURL||DEFAULT_AVATAR;
    }
    profileDirty=false;syncAvatar(true);showSaved('پروفایل عمومی ذخیره شد');
  });
  saveQueue=task.catch(()=>{});
  try{await task;}
  catch(error){
    if(error.status===409&&!profileCommitted) conflicted=true;
    const message=profileCommitted?'اطلاعات پروفایل ذخیره شد؛ ذخیره آواتار انجام نشد: ':'ذخیره نشد: ';
    toast(message+error.message,'circle-alert','err');
  }finally{
    profileSaving=false;
    $$('[data-up]').forEach(section=>renderThumbs(section,section.dataset.up));
    syncProfileSave();
  }
}
window.addEventListener('beforeunload',event=>{if(profileDirty||profileSaving||accountDirty||accountSaving){event.preventDefault();event.returnValue='';}});
document.addEventListener('click',event=>{if((profileSaving||accountSaving)&&event.target.closest('a[href^="#"]')){event.preventDefault();toast('ذخیره اطلاعات هنوز تمام نشده است.');}},true);

/* ---------- small toasts (errors / info) ---------- */
function toast(msg, icon='info', cls=''){
  const t=document.createElement('div'); t.className='toast '+cls; t.innerHTML=ic(icon)+'<span></span>';
  $('span',t).textContent=msg;
  $('#toasts').appendChild(t); icons();
  setTimeout(()=>{t.classList.add('out'); setTimeout(()=>t.remove(),300)},3200);
}

/* ---------- save toast (2s progress then slide down) ---------- */
let saveTimer;
function showSaved(detail='تغییرات پروفایل عمومی ثبت شد'){
  const el=$('#saveToast');
  $('.st-text small',el).textContent=detail;
  clearTimeout(saveTimer);
  el.classList.remove('hide','run','show');
  void el.offsetWidth;            // restart animations
  el.classList.add('show','run');
  icons();
  const tag=$('#savedTag');
  if(tag){ tag.classList.remove('on'); void tag.offsetWidth; tag.classList.add('on'); }
  saveTimer=setTimeout(()=>{ el.classList.add('hide'); el.classList.remove('show','run'); },2000);
}

/* ---------- avatar sync ---------- */
function syncAvatar(pop){
  $$('[data-avatar]').forEach(i=>i.src=state.avatar);
  const big=$('#avBig'); if(big){ big.src=state.avatar; if(pop){ big.classList.remove('pop'); void big.offsetWidth; big.classList.add('pop'); } }
  const del=$('#avDel'); if(del) del.disabled = state.avatar===DEFAULT_AVATAR;
}

/* ---------- notifications ---------- */
let notifs=[];
function renderNotifs(){
  $('#notifList').innerHTML = notifs.map((n,i)=>`<button class="n-item ${n.u?'unread':''}" data-n="${i}" style="--tone:var(--${n.tone});--tone-soft:var(--${n.tone}-soft)">
    <span class="n-ico">${ic(n.i)}</span><span><b>${esc(n.t)}</b><small>${esc(n.s)}</small></span></button>`).join('') || '<p class="auth-loading">اعلانی ندارید.</p>';
  const c=notifs.filter(n=>n.u).length;
  $('#notifBadge').textContent = c?fa(c):'';
  icons();
}
$('#notifList').addEventListener('click',async e=>{ const b=e.target.closest('[data-n]'); if(!b) return; try{await API.request('/notifications/read',{method:'POST',body:{id:notifs[b.dataset.n].id}});notifs[b.dataset.n].u=false;renderNotifs();}catch(error){toast(error.message,'circle-alert','err');} });
$('#readAll').onclick=async()=>{try{await API.request('/notifications/read',{method:'POST',body:{id:0}});notifs.forEach(n=>n.u=false);renderNotifs();}catch(error){toast(error.message,'circle-alert','err');}};

/* ---------- dropdowns ---------- */
function closeDD(except){ $$('.dd.open').forEach(d=>{ if(d!==except){ d.classList.remove('open'); $('button[aria-expanded]',d).setAttribute('aria-expanded','false'); } }); }
$$('.dd').forEach(dd=>{
  const btn=$('button[aria-haspopup]',dd);
  btn.addEventListener('click',e=>{
    e.stopPropagation();
    const open=!dd.classList.contains('open'); closeDD(dd);
    dd.classList.toggle('open',open); btn.setAttribute('aria-expanded',open);
    if(open && dd.id==='notifDD'){ btn.classList.remove('ring'); void btn.offsetWidth; btn.classList.add('ring'); }
  });
  $('.dd-panel',dd).addEventListener('click',e=>{
    if(e.target.closest('a,[data-logout]')) closeDD();
    if(e.target.closest('[data-logout]')){sideOpen(false);openModal($('#logoutWrap'),true);}
    e.stopPropagation();
  });
});
document.addEventListener('click',()=>closeDD());

/* ---------- sidebar collapse (desktop) ---------- */
const setCollapsed = c => {
  $('#app').classList.toggle('side-collapsed',c);
  const b=$('#sideCollapse'), t=c?'باز کردن منو':'جمع کردن منو';
  b.setAttribute('aria-label',t); b.title=t; b.setAttribute('aria-expanded',String(!c));
};
$('#sideCollapse').addEventListener('click',()=>setCollapsed(!$('#app').classList.contains('side-collapsed')));

/* ---------- sidebar (mobile) ---------- */
const sideOpen = o => { $('#sidebar').classList.toggle('open',o); $('#sideScrim').classList.toggle('open',o); };
$('#menuBtn').onclick=()=>sideOpen(true);
$('#sideScrim').onclick=()=>sideOpen(false);
$('.nav').addEventListener('click',e=>{if(e.target.closest('a')) sideOpen(false);});

/* ---------- logout ---------- */
const openModal = (w,o) => { w.classList.toggle('open',o); w.setAttribute('aria-hidden',!o); document.body.classList.toggle('locked', !!document.querySelector('.modal-wrap.open')); };
document.addEventListener('click',e=>{
  if(e.target.closest('[data-logout]')){ sideOpen(false); openModal($('#logoutWrap'),true); }
  if(e.target.closest('[data-close-logout]')) openModal($('#logoutWrap'),false);
});
$('#logoutYes').onclick=async()=>{
  try{await saveQueue;await API.request('/auth/logout',{method:'POST'});profileDirty=false;accountDirty=false;location.reload();}
  catch(error){toast(error.message,'circle-alert','err');}
};

/* ---------- view as (plan) ---------- */
const PLANS={free:'پلن رایگان',silver:'پلن نقره‌ای',gold:'پلن طلایی'};
function applyPlan(){
  const v=$('#viewAs').value, t=$('#planTag');
  t.className='plan-tag plan-'+v; t.textContent=PLANS[v];
  const free=v==='free';
  const pj=$('.nav a[data-nav="projects"]'); pj.hidden=free;
}
$('#viewAs').onchange=()=>{
  applyPlan();
  const k=(location.hash.replace(/^#\/?/,'').split('/')[0]);
  if(k==='profile'||k==='projects'||k==='skills') route();
};

/* ---------- theme ---------- */
function applyTheme(theme){
  document.documentElement.dataset.theme=theme;
  $('#themeBtn').setAttribute('aria-checked',String(theme==='dark'));
}
$('#themeBtn').onclick=async()=>{
  const button=$('#themeBtn'),next=document.documentElement.dataset.theme==='dark'?'light':'dark';
  button.disabled=true;button.setAttribute('aria-busy','true');
  try{const preferences=await API.request('/me/preferences',{method:'PUT',body:{theme:next}});applyTheme(preferences.theme);}
  catch(error){toast(error.message,'circle-alert','err');}
  finally{button.disabled=false;button.removeAttribute('aria-busy');}
};

/* ---------- routes ---------- */
const ROUTES={
  dashboard:{title:'داشبورد', icon:'layout-grid'},
  account:{title:'حساب کاربری', icon:'user-round-cog'},
  plans:{title:'پلن‌های عضویت', icon:'crown'},
  profile:{title:'پروفایل عمومی', icon:'id-card'},
  skills:{title:'تخصص‌ها', icon:'sparkles'},
  jobs:{title:'فرصت‌های شغلی', icon:'briefcase-business'},
  'my-jobs':{title:'فرصت‌های من', icon:'bookmark-check'},
  projects:{title:'پروژه و فراخوان', icon:'clapperboard'},
  groups:{title:'گروه‌های هنری', icon:'users-round'},
  history:{title:'تاریخچه حساب', icon:'history'},
};
function route(){
  if(!loaded) return;
  skills.syncNav();
  ROUTES.skills.title=skills.title();
  const key=(location.hash.replace(/^#\/?/,'').split('/')[0])||'dashboard';
  const blocked = key==='projects' && $('#viewAs').value==='free';
  const r=(!blocked&&ROUTES[key])||ROUTES.dashboard; const k=(!blocked&&ROUTES[key])?key:'dashboard';
  $$('.nav a').forEach(a=>a.classList.toggle('active',a.dataset.nav===k));
  $('#crumbs').innerHTML=`<a href="#/">پنل کاربری</a>${ic('chevron-right')}<b>${r.title}</b>`;
  document.title=`${r.title} | کست‌یار`;
  view.innerHTML = k==='profile' ? profilePage() : k==='account' ? accountPage() : k==='skills' ? skills.page() : wipPage(r);
  view.firstElementChild.classList.add('page');
  if(k==='profile') bindProfile();
  if(k==='account') bindAccount();
  if(k==='skills') skills.bind();
  syncAvatar(); icons(); sideOpen(false); window.scrollTo({top:0});
}
window.addEventListener('hashchange',route);

function wipPage(r){
  return `<div>
    <div class="page-head"><div><div class="eyebrow">${ic(r.icon)}پنل کاربری</div><h1>${r.title}</h1></div></div>
    <section class="card wip rise">
      <span class="tape" aria-hidden="true"></span>
      <div class="wip-ico">${ic('hammer')}</div>
      <h2>در دست توسعه</h2>
      <p>این بخش به‌زودی در دسترس قرار می‌گیرد. تا آن زمان می‌توانید پروفایل عمومی خود را تکمیل کنید.</p>
      <a href="#/profile" class="btn btn-accent">${ic('id-card')}رفتن به پروفایل عمومی</a>
    </section></div>`;
}

/* ---------- account page ---------- */
const toEn = v => String(v).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const PROVINCES = {
  'آذربایجان شرقی':['تبریز','مراغه','مرند','میانه','اهر','بناب'],
  'آذربایجان غربی':['ارومیه','خوی','مهاباد','میاندوآب','بوکان','سلماس'],
  'اردبیل':['اردبیل','پارس‌آباد','مشگین‌شهر','خلخال','گرمی'],
  'اصفهان':['اصفهان','کاشان','نجف‌آباد','خمینی‌شهر','شاهین‌شهر','گلپایگان'],
  'البرز':['کرج','فردیس','نظرآباد','هشتگرد','اشتهارد'],
  'ایلام':['ایلام','دهلران','آبدانان','مهران','ایوان'],
  'بوشهر':['بوشهر','برازجان','گناوه','کنگان','دیلم'],
  'تهران':['تهران','شهریار','اسلامشهر','ری','ورامین','دماوند','پردیس'],
  'چهارمحال و بختیاری':['شهرکرد','بروجن','فارسان','لردگان'],
  'خراسان جنوبی':['بیرجند','قائن','فردوس','طبس'],
  'خراسان رضوی':['مشهد','نیشابور','سبزوار','تربت حیدریه','قوچان','کاشمر'],
  'خراسان شمالی':['بجنورد','شیروان','اسفراین','جاجرم'],
  'خوزستان':['اهواز','آبادان','دزفول','خرمشهر','اندیمشک','شوشتر'],
  'زنجان':['زنجان','ابهر','خرمدره','قیدار'],
  'سمنان':['سمنان','شاهرود','دامغان','گرمسار'],
  'سیستان و بلوچستان':['زاهدان','زابل','چابهار','ایرانشهر','سراوان'],
  'فارس':['شیراز','مرودشت','جهرم','کازرون','فسا','لار'],
  'قزوین':['قزوین','تاکستان','آبیک','بوئین‌زهرا'],
  'قم':['قم','جعفریه','کهک'],
  'کردستان':['سنندج','سقز','مریوان','بانه','بیجار'],
  'کرمان':['کرمان','رفسنجان','سیرجان','جیرفت','بم','زرند'],
  'کرمانشاه':['کرمانشاه','اسلام‌آباد غرب','کنگاور','هرسین','سنقر'],
  'کهگیلویه و بویراحمد':['یاسوج','دهدشت','گچساران','دوگنبدان'],
  'گلستان':['گرگان','گنبد کاووس','علی‌آباد','بندر ترکمن','آق‌قلا'],
  'گیلان':['رشت','بندر انزلی','لاهیجان','لنگرود','آستارا','رودسر'],
  'لرستان':['خرم‌آباد','بروجرد','دورود','الیگودرز','کوهدشت'],
  'مازندران':['ساری','بابل','آمل','قائم‌شهر','بابلسر','نوشهر','چالوس'],
  'مرکزی':['اراک','ساوه','خمین','محلات','دلیجان'],
  'هرمزگان':['بندرعباس','قشم','کیش','میناب','بندر لنگه'],
  'همدان':['همدان','ملایر','نهاوند','تویسرکان','اسدآباد'],
  'یزد':['یزد','میبد','اردکان','بافق','مهریز'],
};

/* ---- Jalali calendar math (jalaali algorithm) ---- */
const J = (()=>{
  const div=(a,b)=>~~(a/b), mod=(a,b)=>a-~~(a/b)*b;
  const breaks=[-61,9,38,199,426,686,756,818,1111,1181,1210,1635,2060,2097,2192,2262,2324,2394,2456,3178];
  function jalCal(jy){
    let gy=jy+621, leapJ=-14, jp=breaks[0], jm, jump, n, i;
    for(i=1;i<breaks.length;i++){ jm=breaks[i]; jump=jm-jp; if(jy<jm) break; leapJ+=div(jump,33)*8+div(mod(jump,33),4); jp=jm; }
    n=jy-jp; leapJ+=div(n,33)*8+div(mod(n,33)+3,4);
    if(mod(jump,33)===4 && jump-n===4) leapJ+=1;
    const leapG=div(gy,4)-div((div(gy,100)+1)*3,4)-150, march=20+leapJ-leapG;
    if(jump-n<6) n=n-jump+div(jump+4,33)*33;
    let leap=mod(mod(n+1,33)-1,4); if(leap===-1) leap=4;
    return {leap,gy,march};
  }
  function g2d(gy,gm,gd){ let d=div((gy+div(gm-8,6)+100100)*1461,4)+div(153*mod(gm+9,12)+2,5)+gd-34840408; return d-div(div(gy+100100+div(gm-8,6),100)*3,4)+752; }
  const j2d=(jy,jm,jd)=>{ const r=jalCal(jy); return g2d(r.gy,3,r.march)+(jm-1)*31-div(jm,7)*(jm-7)+jd-1; };
  const monthLen=(jy,jm)=> jm<=6?31: jm<=11?30: (jalCal(jy).leap===0?30:29);
  const firstDow=(jy,jm)=> (j2d(jy,jm,1)+2)%7;   // 0 = Saturday
  function today(){
    const d=new Date(), gy=d.getFullYear(), jdn=g2d(gy,d.getMonth()+1,d.getDate());
    let jy=gy-621; let start=j2d(jy,1,1); if(jdn<start){ jy--; start=j2d(jy,1,1); }
    let k=jdn-start, jm, jd;
    if(k<186){ jm=1+div(k,31); jd=mod(k,31)+1; } else { k-=186; jm=7+div(k,30); jd=mod(k,30)+1; }
    return {y:jy,m:jm,d:jd};
  }
  return {monthLen,firstDow,today};
})();
const J_MONTHS=['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const fmtJ = d => d ? `${fa(d.y)}/${fa(String(d.m).padStart(2,'0'))}/${fa(String(d.d).padStart(2,'0'))}` : '';
const longJ = d => d ? `${fa(d.d)} ${J_MONTHS[d.m-1]} ${fa(d.y)}` : '';

function syncVerified(){
  $('#idBadge').hidden = !state.nidOk;
  $('.sp-name').textContent = (state.acc.first+' '+state.acc.last).trim() || 'کاربر کست‌یار';
  $('[data-user-name]').textContent=$('.sp-name').textContent;
}
const cityOpts = p => (PROVINCES[p]||[]).map(c=>`<option ${c===state.acc.city?'selected':''}>${c}</option>`).join('');

function accountPage(){
  const a=state.acc;
  const f=(id,label,val,extra='')=>`<div class="field"><label for="${id}">${label}</label><input class="input" id="${id}" data-acc="${id.replace('acc-','')}" value="${esc(val)}" ${extra}></div>`;
  return `<div id="accountPage">
  <div class="page-head"><div><h1>حساب کاربری</h1></div><span class="saved-tag" id="savedTag" role="status" aria-live="polite">${ic('check')}ذخیره شد</span></div>
  <div class="card panel-box rise">

  <section class="p-section" style="--i:0">
    <div class="sec-head"><span class="s-ico">${ic('user-round')}</span><div><h2>اطلاعات شخصی</h2></div></div>
    <div class="form acc-form">
      <div class="acc-row">
      ${f('acc-first','نام <em>*</em>',a.first,'autocomplete="given-name"')}
      ${f('acc-last','نام خانوادگی <em>*</em>',a.last,'autocomplete="family-name"')}
      <div class="field"><label>جنسیت</label>
        <div class="g-toggle ${a.gender==='female'?'is-female':''}" role="radiogroup" id="genderSeg">
          <span class="g-thumb" aria-hidden="true"></span>
          <button type="button" role="radio" aria-checked="${a.gender==='male'}" data-g="male" class="${a.gender==='male'?'on':''}">مرد</button>
          <button type="button" role="radio" aria-checked="${a.gender==='female'}" data-g="female" class="${a.gender==='female'?'on':''}">زن</button>
        </div>
      </div>
      </div>
      <div class="acc-row">
      <div class="field"><label for="birthBtn">تاریخ تولد</label>
        <button type="button" class="input date-input" id="birthBtn" aria-haspopup="dialog">
          <span id="birthText" class="${a.birth?'':'ph'}">${a.birth?longJ(a.birth):'انتخاب تاریخ تولد'}</span>${ic('calendar-days')}
        </button>
      </div>
      <div class="field"><label for="acc-province">استان</label>
        <span class="sel-wrap"><select class="select" id="acc-province">
          <option value="" ${a.province?'':'selected'} disabled>انتخاب استان</option>
          ${Object.keys(PROVINCES).map(p=>`<option ${p===a.province?'selected':''}>${p}</option>`).join('')}
        </select>${ic('chevron-down')}</span>
      </div>
      <div class="field"><label for="acc-city">شهر</label>
        <span class="sel-wrap"><select class="select" id="acc-city" ${a.province?'':'disabled'}>
          <option value="" ${a.city?'':'selected'} disabled>${a.province?'انتخاب شهر':'ابتدا استان را انتخاب کنید'}</option>
          ${cityOpts(a.province)}
        </select>${ic('chevron-down')}</span>
      </div>
      </div>
    </div>
  </section>

  <section class="p-section" style="--i:1">
    <div class="sec-head"><span class="s-ico">${ic('phone')}</span><div><h2>اطلاعات تماس</h2></div></div>
    <div class="form acc-form acc-contact">
      <div class="field"><label for="acc-mobile">شماره موبایل</label>
        <div class="locked-input"><input class="input" id="acc-mobile" dir="ltr" value="" placeholder="ثبت نشده" readonly aria-readonly="true" tabindex="-1">${ic('lock')}</div>
        <span class="hint">در این مرحله ورود با ایمیل انجام می‌شود.</span>
      </div>
      ${f('acc-email','ایمیل',a.email,'dir="ltr" type="email" placeholder="name@example.com" autocomplete="email"')}
    </div>
  </section>

  <section class="p-section" style="--i:2">
    <div class="sec-head"><span class="s-ico">${ic('fingerprint')}</span><div><h2>احراز هویت</h2></div>
      <span class="id-state ${state.nidOk?'ok':''}" id="idState">${state.nidOk?ic('badge-check')+'هویت تایید شده':ic('shield-question')+'تایید نشده'}</span></div>
    <div class="nid-field ${state.nidOk?'verified':''}" id="nidField">
      <label for="nidInput">کد ملی <em>*</em></label>
      <div class="other-row">
        <div class="nid-wrap"><input class="input" id="nidInput" dir="ltr" inputmode="numeric" maxlength="10" placeholder="۰۰۱۲۳۴۵۶۷۸" value="${esc(state.nid)}" ${state.nidOk?'readonly disabled':''} autocomplete="off">${ic('lock')}</div>
        <button type="button" class="btn btn-accent" id="nidBtn" ${state.nidOk?'disabled':''}>${state.nidOk?ic('check')+'تایید شد':ic('search-check')+'استعلام'}</button>
      </div>
      <span class="field-err">${ic('circle-alert')}<span id="nidErr">کد ملی باید ۱۰ رقم باشد.</span></span>
      <span class="hint nid-hint">${state.nidOk?'کد ملی شما استعلام و تایید شد و دیگر قابل ویرایش نیست.':'کد ملی ۱۰ رقمی خود را بدون خط تیره وارد کنید.'}</span>
    </div>
  </section>

  <section class="p-section" style="--i:3">
    <div class="sec-head"><span class="s-ico">${ic('link')}</span><div><h2>لینک‌ها</h2></div></div>
    <div class="form acc-form acc-links">
      <div class="field"><label for="acc-instagram">آیدی اینستاگرام</label>
        <div class="pre-input"><span class="pre ig">@</span><input class="input" id="acc-instagram" data-acc="instagram" dir="ltr" maxlength="30" placeholder="username" value="${esc(a.instagram)}" autocomplete="off"></div>
        <span class="hint">فقط آیدی، بدون @ و بدون لینک.</span>
      </div>
      <div class="field"><label for="acc-imdb">IMDb</label>
        <div class="pre-input"><span class="pre imdb">IMDb</span><input class="input" id="acc-imdb" data-acc="imdb" dir="ltr" placeholder="imdb.com/name/nm0000000" value="${esc(a.imdb)}"></div>
      </div>
    </div>
  </section>
  </div>
  <div class="profile-save-bar"><p id="accountSaveHint" role="status" aria-live="polite"></p><button type="button" class="btn btn-accent" id="saveAccount" data-testid="save-account">${ic('save')}ذخیره تغییرات</button></div>
  </div>`;
}
function bindAccount(){
  $('#saveAccount').onclick=saveAccountChanges;syncAccountSave();
  const upd=markAccountDirty;
  const editField=event=>{
    const input=event.target.closest('[data-acc]');if(!input) return;
    const key=input.dataset.acc;if(state.acc[key]===input.value) return;
    state.acc[key]=input.value;syncVerified();upd();
  };
  $('#accountPage').addEventListener('input',editField);
  $('#accountPage').addEventListener('change',editField);
  // instagram: id only
  const ig=$('#acc-instagram');
  const cleanIg = raw => {
    let v=String(raw).trim();
    const m=v.match(/instagram\.com\/([^/?#\s]+)/i); if(m) v=m[1];
    return v.replace(/^@+/,'').replace(/[^A-Za-z0-9._]/g,'').slice(0,30);
  };
  ig.addEventListener('paste',e=>{ e.preventDefault(); ig.value=cleanIg((e.clipboardData||window.clipboardData).getData('text')); ig.dispatchEvent(new Event('change')); });
  ig.addEventListener('input',()=>{ if(/instagram\.com\//i.test(ig.value)) { ig.value=cleanIg(ig.value); return; } const v=ig.value.replace(/^@+/,'').replace(/[^A-Za-z0-9._]/g,'').slice(0,30); if(ig.value!==v) ig.value=v; });
  $$('#genderSeg button').forEach(b=>b.onclick=()=>{
    if(state.acc.gender===b.dataset.g) return;
    state.acc.gender=b.dataset.g; $$('#genderSeg button').forEach(x=>{x.classList.toggle('on',x===b); x.setAttribute('aria-checked',x===b);}); $('#genderSeg').classList.toggle('is-female',b.dataset.g==='female'); upd();
  });
  $('#acc-mobile').addEventListener('focus',e=>e.target.blur());

  // province -> city
  const pv=$('#acc-province'), ct=$('#acc-city');
  pv.onchange=()=>{
    state.acc.province=pv.value; state.acc.city=(PROVINCES[pv.value]||[])[0]||'';
    ct.disabled=false;
    ct.innerHTML=`<option value="" disabled>انتخاب شهر</option>${cityOpts(pv.value)}`;
    ct.classList.remove('pulse'); void ct.offsetWidth; ct.classList.add('pulse');
    upd();
  };
  ct.onchange=()=>{ state.acc.city=ct.value; upd(); };

  // birth date
  $('#birthBtn').onclick=openCal;

  // national id
  const inp=$('#nidInput'), btn=$('#nidBtn'), fld=$('#nidField');
  inp.addEventListener('input',()=>{
    if(state.nidOk) return;
    const v=toEn(inp.value).replace(/\D/g,'').slice(0,10);
    inp.value=fa(v); state.nid=fa(v); fld.classList.remove('invalid');upd();
  });
  const check=async()=>{
    if(state.nidOk) return;
    const v=toEn(inp.value);
    if(!/^\d{10}$/.test(v)){ $('#nidErr').textContent='کد ملی باید دقیقاً ۱۰ رقم باشد.'; fld.classList.add('invalid'); inp.focus(); return; }
    if(accountDirty){toast('ابتدا تغییرات حساب کاربری را ذخیره کنید.','circle-alert','err');return;}
    btn.disabled=true; inp.readOnly=true;
    btn.innerHTML=`<span class="spin"></span>در حال استعلام…`;
    try{await API.request('/me/identity',{method:'POST',body:{nid:v}});}
    catch(error){toast(error.message,'circle-alert','err');}
    finally{btn.disabled=false;inp.readOnly=false;btn.innerHTML=ic('search-check')+'استعلام';icons();}
  };
  btn.onclick=check;
  inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); check(); } });
}

/* ---------- Jalali date picker modal ---------- */
const cal={y:1372,m:4,sel:null};
function openCal(){
  const t=J.today();
  cal.sel = state.acc.birth ? {...state.acc.birth} : null;
  cal.y = cal.sel ? cal.sel.y : t.y-25; cal.m = cal.sel ? cal.sel.m : t.m;
  const ys=$('#calYear'); ys.innerHTML='';
  for(let y=t.y; y>=t.y-90; y--) ys.insertAdjacentHTML('beforeend',`<option value="${y}">${fa(y)}</option>`);
  $('#calMonth').innerHTML=J_MONTHS.map((n,i)=>`<option value="${i+1}">${n}</option>`).join('');
  renderCal(); openModal($('#calWrap'),true);
}
function renderCal(){
  const t=J.today();
  $('#calYear').value=cal.y; $('#calMonth').value=cal.m;
  const len=J.monthLen(cal.y,cal.m), off=J.firstDow(cal.y,cal.m);
  let h='';
  for(let i=0;i<off;i++) h+='<span class="cd-empty"></span>';
  for(let d=1; d<=len; d++){
    const isSel=cal.sel && cal.sel.y===cal.y && cal.sel.m===cal.m && cal.sel.d===d;
    const isToday=t.y===cal.y && t.m===cal.m && t.d===d;
    const future = cal.y>t.y || (cal.y===t.y && (cal.m>t.m || (cal.m===t.m && d>t.d)));
    const fri = (off+d-1)%7===6;
    h+=`<button type="button" class="cd ${isSel?'sel':''} ${isToday?'today':''} ${fri?'fri':''}" data-d="${d}" ${future?'disabled':''}>${fa(d)}</button>`;
  }
  $('#calDays').innerHTML=h;
  $('#calPicked').textContent = cal.sel ? longJ(cal.sel) : 'روزی انتخاب نشده';
  $('#calDone').disabled = !cal.sel;
  const minY=t.y-90;
  $('#calPrev').disabled = cal.y===minY && cal.m===1;
  $('#calNext').disabled = cal.y===t.y && cal.m===t.m;
}
$('#calDays').addEventListener('click',e=>{ const b=e.target.closest('[data-d]'); if(!b) return; cal.sel={y:cal.y,m:cal.m,d:+b.dataset.d}; renderCal(); });
$('#calPrev').onclick=()=>{ if(--cal.m<1){cal.m=12;cal.y--;} renderCal(); };
$('#calNext').onclick=()=>{ if(++cal.m>12){cal.m=1;cal.y++;} renderCal(); };
$('#calYear').onchange=e=>{ cal.y=+e.target.value; const t=J.today(); if(cal.y===t.y && cal.m>t.m) cal.m=t.m; renderCal(); };
$('#calMonth').onchange=e=>{ cal.m=+e.target.value; renderCal(); };
$$('[data-close-cal]').forEach(b=>b.onclick=()=>openModal($('#calWrap'),false));
$('#calDone').onclick=()=>{
  if(!cal.sel) return;
  state.acc.birth={...cal.sel}; openModal($('#calWrap'),false);
  const tx=$('#birthText'); if(tx){ tx.textContent=longJ(state.acc.birth); tx.classList.remove('ph'); }
  markAccountDirty();
};

/* ---------- profile page ---------- */
function profilePage(){
  const template=document.createElement('template');
  template.innerHTML=profileSections();
  $$('.p-section',template.content).forEach((section,index)=>{if([1,2,4].includes(index)) section.remove();});
  $$('.profile-form-actions',template.content).forEach(el=>el.hidden=true);
  const otherSave=$('#otherSave',template.content);if(otherSave) otherSave.hidden=true;
  $('#profilePage',template.content).insertAdjacentHTML('beforeend','<div class="profile-save-bar"><p id="profileSaveHint" role="status" aria-live="polite"></p><button type="button" class="btn btn-accent" id="saveProfile" data-testid="save-public-profile">'+ic('save')+'ذخیره تغییرات</button></div>');
  return template.innerHTML;
}
function profileSections(){
  const a=state.appearance;
  const selectField=(key,label,options)=>`<div class="field"><label for="appearance-${key}">${label}</label>
    <span class="sel-wrap"><select class="select" id="appearance-${key}" data-appearance="${key}" data-testid="select-appearance-${key}">
      <option value="">انتخاب کنید</option>
      ${options.map(o=>{const [value,text]=Array.isArray(o)?o:[o,o];return `<option value="${esc(value)}" ${a[key]===String(value)?'selected':''}>${esc(text)}</option>`;}).join('')}
    </select>${ic('chevron-down')}</span></div>`;
  return `<div id="profilePage">
  <div class="page-head"><div><h1>پروفایل عمومی</h1></div><span class="saved-tag" id="savedTag" role="status" aria-live="polite">${ic('check')}ذخیره شد</span></div>

  <div class="card panel-box rise">
  <section class="p-section" style="--i:0">
    <div class="sec-head"><span class="s-ico">${ic('circle-user-round')}</span><div><h2>تصویر پروفایل</h2></div></div>
    <div class="av-row">
      <img id="avBig" class="av-big" alt="تصویر پروفایل فعلی">
      <div class="av-info">
        <div class="btns">
          <button class="btn btn-accent" id="avUp">${ic('upload')}بارگذاری تصویر</button>
          <button class="btn btn-danger-ghost btn-icon" id="avDel" aria-label="حذف تصویر" title="حذف تصویر">${ic('trash-2')}</button>
        </div>
        <span class="fmt-note">${ic('info')}فرمت JPG یا PNG، حداکثر ۲ مگابایت. تصویر به‌صورت مربع برش داده می‌شود؛ برای ثبت نهایی «ذخیره تغییرات» را بزنید.</span>
      </div>
    </div>
  </section>

  <section class="p-section" style="--i:1">
    <div class="sec-head"><span class="s-ico">${ic('ruler')}</span><div><h2>ویژگی‌های ظاهری</h2></div></div>
    <div class="appearance-grid">
      ${selectField('height','قد (متر)',['زیر ۱ متر','۱ تا ۱٫۳ متر','۱٫۳ تا ۱٫۶ متر','۱٫۶ تا ۱٫۸ متر','۱٫۸ تا ۲ متر','بالاتر از ۲ متر'])}
      ${selectField('weight','تناسب وزن و قد',['لاغر','متوسط','نیمه چاق','کاملاً چاق','درشت اندام'])}
      ${selectField('hair','رنگ مو',['مشکی','قهوه‌ای تیره','قهوه‌ای روشن','بلوند','قرمز','خاکستری','سفید','بدون مو','سایر'])}
      ${selectField('eyes','رنگ چشم',['مشکی','قهوه‌ای','عسلی','سبز','آبی','خاکستری','سایر'])}
    <div class="field">
      <label for="specialAppearanceStatus">مشخصات ظاهری خاص دارید؟</label>
      <span class="sel-wrap"><select class="select" id="specialAppearanceStatus" data-testid="select-special-appearance-status">
        <option value="" ${state.specialAppearanceStatus===''?'selected':''}>انتخاب کنید</option>
        <option value="no" ${state.specialAppearanceStatus==='no'?'selected':''}>خیر</option>
        <option value="yes" ${state.specialAppearanceStatus==='yes'?'selected':''}>بله</option>
      </select>${ic('chevron-down')}</span>
    </div>
    <form class="profile-text-form full" id="specialAppearanceForm" novalidate ${state.specialAppearanceStatus==='yes'?'':'hidden'}>
      <div class="field">
        <label for="specialAppearance">اگر مشخصات ظاهری خاص دارید ذکر کنید.</label>
        <textarea class="textarea" id="specialAppearance" data-testid="input-special-appearance" rows="3" placeholder="مشخصات ظاهری خاص خود را بنویسید…" aria-describedby="specialAppearanceError" ${state.specialAppearanceStatus==='yes'?'required aria-required="true"':'disabled'}>${esc(state.specialAppearance)}</textarea>
        <span class="field-err" id="specialAppearanceError" role="alert">${ic('circle-alert')}مشخصات ظاهری خاص خود را بنویسید.</span>
      </div>
      <div class="profile-form-actions"><button type="submit" class="btn btn-accent" data-testid="save-special-appearance" aria-label="ثبت مشخصات ظاهری خاص">${ic('check')}<span data-save-label>${state.profileSaved.specialAppearance?'ثبت شد':'ثبت'}</span></button></div>
    </form>
    </div>
  </section>

  <section class="p-section" style="--i:3">
    <div class="sec-head"><span class="s-ico">${ic('activity')}</span><div><h2>مهارت‌های فردی</h2></div></div>
    <div class="lang-chips" role="group" aria-label="مهارت‌های فردی">
      ${['شنا','سوارکاری','موتورسواری','رانندگی','بدلکاری','اسکیت','رقص','آکروباتیک'].map((s,i)=>`<button type="button" class="lang-chip personal-skill-chip" role="checkbox" aria-checked="${state.personalSkills.has(s)}" data-personal-skill="${s}" data-testid="toggle-personal-skill-${i}">${s}</button>`).join('')}
    </div>
  </section>

  <section class="p-section" style="--i:4">
    <div class="sec-head"><span class="s-ico">${ic('notebook-pen')}</span><div><h2>بیوگرافی</h2></div></div>
    <form class="profile-text-form" id="biographyForm">
      <div class="field">
        <label for="biography">درباره خودتان بنویسید.</label>
        <textarea class="textarea" id="biography" data-testid="input-biography" rows="5" placeholder="خودتان، مسیر هنری و تجربه‌هایتان را معرفی کنید…">${esc(state.biography)}</textarea>
      </div>
      <div class="profile-form-actions"><button type="submit" class="btn btn-accent" data-testid="save-biography" aria-label="ثبت بیوگرافی">${ic('check')}<span data-save-label>${state.profileSaved.biography?'ثبت شد':'ثبت'}</span></button></div>
    </form>
  </section>

  <section class="p-section" style="--i:5">
    <div class="sec-head"><span class="s-ico">${ic('languages')}</span><div><h2>زبان و گویش</h2></div></div>
    <div class="lang-chips" role="group" aria-label="زبان و گویش">
      ${LANGS.map(l=>`<button type="button" class="lang-chip" role="checkbox" aria-checked="${state.langs.has(l)}" data-lang="${l}">${l}</button>`).join('')}
    </div>
    <div class="other-wrap ${state.langs.has('سایر')?'open':''}" id="otherWrap"><div>
      <div class="other-field" id="otherField">
        <label for="otherInput">زبان یا گویش دیگر <em>*</em></label>
        <div class="other-row">
          <input class="input" id="otherInput" placeholder="مثلاً بلوچی، عربی خوزستانی…" value="${esc(state.otherLang)}" autocomplete="off">
          <button type="button" class="btn btn-accent" id="otherSave"><span data-save-label>${state.profileSaved.otherLang?'ثبت شد':'ثبت'}</span></button>
        </div>
        <span class="field-err">${ic('circle-alert')}پر کردن این فیلد الزامی است؛ یا «سایر» را از انتخاب‌ها حذف کنید.</span>
      </div>
    </div></div>
  </section>

  ${uploadSection('awards','افتخارات و جوایز','trophy','تصویر لوح، تندیس یا گواهی جوایز خود را بارگذاری کنید.',true)}
  ${uploadSection('gallery','گالری عمومی','images','عکس‌های پرتره، پشت صحنه و آثار خود را به گالری اضافه کنید.',false)}
  </div>
  </div>`;
}
function uploadSection(key,title,icon,desc,warn){
  return `<section class="p-section" style="--i:${key==='awards'?6:7}" data-up="${key}">
    <div class="sec-head"><span class="s-ico">${ic(icon)}</span><div><h2>${title}</h2></div><span class="count" data-count></span></div>
    ${warn?`<div class="warn">${ic('shield-alert')}<span>تصاویر افتخارات و جوایز پس از بررسی و تأیید ادمین در پروفایل عمومی شما منتشر می‌شوند.</span></div>`:''}
    <label class="dropzone" data-drop>
      <span class="btn btn-file">${ic('plus')}انتخاب فایل</span>
      <small>JPG یا PNG · حداکثر ۲ مگابایت برای هر تصویر · تا ${fa(limitOf(key))} مورد</small>
      <input type="file" accept="image/jpeg,image/png" multiple hidden>
    </label>
    <div class="up-errors" data-errors></div>
    <div class="thumbs" data-thumbs></div>
  </section>`;
}

function bindProfile({quiet=false}={}){
  const notify=()=>{if(!quiet) markProfileDirty();};
  if(!quiet&&$('#saveProfile')){ $('#saveProfile').onclick=savePublicProfile;syncProfileSave(); }
  /* avatar */
  if($('#avUp')) $('#avUp').onclick=()=>$('#avatarInput').click();
  if($('#avDel')) $('#avDel').onclick=()=>{
    if(pendingAvatar?.url) URL.revokeObjectURL(pendingAvatar.url);
    pendingAvatar={file:null};state.avatar=DEFAULT_AVATAR;markProfileDirty();syncAvatar(true);
  };

  /* appearance and personal skills */
  $$('[data-appearance]').forEach(el=>el.onchange=()=>{
    state.appearance[el.dataset.appearance]=el.value;
    notify('ویژگی‌های ظاهری به‌روزرسانی شد');
  });
  if($('#specialAppearanceStatus')) $('#specialAppearanceStatus').onchange=e=>{
    const show=e.target.value==='yes';
    state.specialAppearanceStatus=e.target.value;
    $('#specialAppearanceForm').hidden=!show;
    $('#specialAppearance').disabled=!show;
    $('#specialAppearance').required=show;
    $('#specialAppearance').setAttribute('aria-required',String(show));
    if(!show){$('#specialAppearanceForm').classList.remove('invalid');$('#specialAppearance').removeAttribute('aria-invalid');}
    notify('وضعیت مشخصات ظاهری خاص به‌روزرسانی شد');
  };
  $$('.personal-skill-chip').forEach(b=>b.onclick=()=>{
    const skill=b.dataset.personalSkill, on=!state.personalSkills.has(skill);
    on?state.personalSkills.add(skill):state.personalSkills.delete(skill);
    b.setAttribute('aria-checked',String(on));
    notify('مهارت‌های فردی به‌روزرسانی شد');
  });
  const setSaveState=(key,button,on)=>{
    state.profileSaved[key]=on;
    $('[data-save-label]',button).textContent=on?'ثبت شد':'ثبت';
    button.classList.toggle('is-saved',on);
  };
  ['specialAppearance','biography'].forEach(key=>{
    const form=$('#'+key+'Form');
    if(!form) return;
    const input=$('#'+key), button=$('button[type="submit"]',form);
    setSaveState(key,button,state.profileSaved[key]);
    input.oninput=()=>{
      setSaveState(key,button,false);
      if(!quiet){state[key]=input.value;markProfileDirty();}
      form.classList.remove('invalid');
      input.removeAttribute('aria-invalid');
    };
    form.onsubmit=e=>{
      e.preventDefault();
      if(input.disabled) return;
      const value=input.value.trim();
      if(input.required && !value){
        form.classList.add('invalid');
        input.setAttribute('aria-invalid','true');
        input.focus();
        return;
      }
      state[key]=value;
      input.value=value;
      setSaveState(key,button,true);
      notify(key==='biography'?'بیوگرافی ثبت شد':'مشخصات ظاهری خاص ثبت شد');
    };
  });

  /* languages */
  $$('.lang-chip[data-lang]').forEach(b=>b.onclick=()=>{
    const l=b.dataset.lang, on=!state.langs.has(l);
    on?state.langs.add(l):state.langs.delete(l);
    b.setAttribute('aria-checked',on);
    if(l==='سایر'){
      $('#otherWrap').classList.toggle('open',on);
      if(on){ setTimeout(()=>$('#otherInput').focus(),250); if(!state.otherLang.trim()) return; }
      else { $('#otherField').classList.remove('invalid'); }
    }
    notify('زبان و گویش به‌روزرسانی شد');
  });
  const oi=$('#otherInput');
  if(oi){
  setSaveState('otherLang',$('#otherSave'),state.profileSaved.otherLang);
  oi.addEventListener('input',()=>{
    setSaveState('otherLang',$('#otherSave'),false);
    if(!quiet){state.otherLang=oi.value;markProfileDirty();}
    if(oi.value.trim()) $('#otherField').classList.remove('invalid');
  });
  const submitOther=()=>{
    const v=oi.value.trim();
    if(!v){ $('#otherField').classList.add('invalid'); oi.focus(); return; }
    state.otherLang=v; oi.value=v;
    setSaveState('otherLang',$('#otherSave'),true);
    notify('زبان «'+v+'» ثبت شد');
  };
  $('#otherSave').onclick=submitOther;
  oi.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); submitOther(); } });
  oi.addEventListener('blur',()=>{ if(state.langs.has('سایر') && !oi.value.trim()) $('#otherField').classList.add('invalid'); });
  }

  /* uploads */
  $$('[data-up]').forEach(sec=>{
    const key=sec.dataset.up, list=state[key];
    const drop=$('[data-drop]',sec), input=$('input',drop);
    renderThumbs(sec,key);
    input.onchange=()=>{ addFiles(sec,key,[...input.files]); input.value=''; };
    ['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault(); drop.classList.add('drag');}));
    ['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault(); drop.classList.remove('drag');}));
    drop.addEventListener('drop',e=>addFiles(sec,key,[...e.dataTransfer.files]));
    $('[data-thumbs]',sec).addEventListener('click',e=>{
      const d=e.target.closest('[data-del]'); if(!d) return;
      const t=d.closest('.thumb'), id=+t.dataset.id;
      const idx=list.findIndex(x=>x.id===id); if(idx<0) return;
      const removed=list[idx];if(removed.file) URL.revokeObjectURL(removed.url);
      list.splice(idx,1); t.classList.add('removing');
      setTimeout(()=>{ t.remove(); updateCount(sec,key); },280);
      notify();
    });
  });
}

function thumbHtml(it,key){
  return `<div class="thumb ${it.done?'':'loading'}" data-id="${it.id}">
    <img src="${it.url}" alt="">
    <div class="t-load"><div class="t-ring"><svg viewBox="0 0 62 62"><circle class="bg" cx="31" cy="31" r="26"/><circle class="fg" cx="31" cy="31" r="26"/></svg><span>۰٪</span></div><small>در حال بارگذاری…</small><div class="t-bar"><i></i></div></div>
    <button class="t-del" data-del aria-label="حذف تصویر">${ic('trash-2')}</button>
    <span class="t-badge">${it.file?'ذخیره‌نشده':'در انتظار بررسی'}</span>
  </div>`;
}
function renderThumbs(sec,key){
  $('[data-thumbs]',sec).innerHTML=state[key].map(it=>thumbHtml(it,key)).join('');
  updateCount(sec,key); icons();
}
function updateCount(sec,key){
  const n=state[key].length, c=$('[data-count]',sec);
  const L=limitOf(key);
  c.innerHTML=`<b>${fa(n)}</b> از ${fa(L)}`; c.classList.toggle('full',n>=L);
  $('[data-drop]',sec).classList.toggle('disabled',n>=L);
}
function addFiles(sec,key,files){
  const list=state[key], errs=[];
  const L=limitOf(key); let room=L-list.length; const accepted=[];
  files.forEach(f=>{
    if(!(f.type?OK_TYPES.includes(f.type):/\.(jpe?g|png)$/i.test(f.name))) return errs.push(`«${esc(f.name)}» فرمت مجاز ندارد؛ فقط JPG و PNG پذیرفته می‌شود.`);
    if(f.size>MAX_FILE) return errs.push(`حجم «${esc(f.name)}» بیشتر از ۲ مگابایت است.`);
    if(room<=0) return errs.push(`سقف ${fa(L)} تصویر پر شده است؛ «${esc(f.name)}» اضافه نشد.`);
    room--; accepted.push(f);
  });
  showErrors(sec,errs);
  const grid=$('[data-thumbs]',sec);
  accepted.forEach(f=>{
    const it={id:--uid,url:URL.createObjectURL(f),done:true,file:f};
    list.push(it);
    grid.insertAdjacentHTML('beforeend',thumbHtml(it,key));
    markProfileDirty();
  });
  updateCount(sec,key); icons();
}
function showErrors(sec,errs){
  const box=$('[data-errors]',sec);
  box.innerHTML=errs.map(e=>`<div class="up-err">${ic('circle-alert')}<span>${e}</span></div>`).join('');
  icons();
  clearTimeout(box._t); if(errs.length) box._t=setTimeout(()=>box.innerHTML='',6000);
}

/* ---------- avatar cropper ---------- */
const cropWrap=$('#cropWrap'), stage=$('#cropStage'), cv=$('#cropCanvas'), box=$('#cropBox');
let src=null, scale=1, crop={x:0,y:0,s:100}, dispW=0, dispH=0;

$('#avatarInput').onchange=e=>{
  const f=e.target.files[0]; e.target.value=''; if(!f) return;
  if(!(f.type?OK_TYPES.includes(f.type):/\.(jpe?g|png)$/i.test(f.name))) return toast('فقط فایل JPG یا PNG مجاز است','circle-alert','err');
  if(f.size>MAX_FILE) return toast('حجم تصویر نباید بیشتر از ۲ مگابایت باشد','circle-alert','err');
  const url=URL.createObjectURL(f), img=new Image();
  img.onload=()=>{
    const m=Math.min(1,2000/Math.max(img.width,img.height));
    src=document.createElement('canvas'); src.width=Math.round(img.width*m); src.height=Math.round(img.height*m);
    src.getContext('2d').drawImage(img,0,0,src.width,src.height);
    URL.revokeObjectURL(url);
    openModal(cropWrap,true);
    requestAnimationFrame(()=>layoutCrop(true));
  };
  img.onerror=()=>toast('خواندن تصویر ممکن نشد','circle-alert','err');
  img.src=url;
};
function layoutCrop(reset){
  const maxW=Math.min(560, stage.parentElement.clientWidth-44), maxH=Math.min(420, window.innerHeight*0.5);
  scale=Math.min(maxW/src.width, maxH/src.height);
  dispW=Math.round(src.width*scale); dispH=Math.round(src.height*scale);
  cv.width=dispW; cv.height=dispH; stage.style.width=dispW+'px'; stage.style.height=dispH+'px';
  cv.getContext('2d').drawImage(src,0,0,dispW,dispH);
  if(reset){ const s=Math.round(Math.min(dispW,dispH)*0.8); crop={x:(dispW-s)/2,y:(dispH-s)/2,s}; }
  drawBox();
}
function clampCrop(){
  crop.s=Math.max(50,Math.min(crop.s,dispW,dispH));
  crop.x=Math.max(0,Math.min(crop.x,dispW-crop.s));
  crop.y=Math.max(0,Math.min(crop.y,dispH-crop.s));
}
let prevRaf;
function drawBox(){
  clampCrop();
  Object.assign(box.style,{left:crop.x+'px',top:crop.y+'px',width:crop.s+'px',height:crop.s+'px'});
  cancelAnimationFrame(prevRaf); prevRaf=requestAnimationFrame(()=>{ $('#cropPrev').src=cropOut(120); });
}
function cropOut(size){
  const o=document.createElement('canvas'); o.width=o.height=size;
  const k=1/scale; o.getContext('2d').drawImage(src,crop.x*k,crop.y*k,crop.s*k,crop.s*k,0,0,size,size);
  return o.toDataURL('image/jpeg',.9);
}
let drag=null;
box.addEventListener('pointerdown',e=>{
  e.preventDefault(); box.setPointerCapture(e.pointerId);
  drag={h:e.target.dataset.h||null, sx:e.clientX, sy:e.clientY, c:{...crop}};
});
box.addEventListener('pointermove',e=>{
  if(!drag) return;
  const dx=e.clientX-drag.sx, dy=e.clientY-drag.sy, c=drag.c;
  if(!drag.h){ crop.x=c.x+dx; crop.y=c.y+dy; return drawBox(); }
  // resize keeping square, anchored at the opposite corner
  const h=drag.h, sgnX=h.includes('e')?1:-1, sgnY=h.includes('s')?1:-1;
  let d=Math.max(dx*sgnX, dy*sgnY);
  let s=c.s+d;
  const ax = sgnX>0 ? c.x : c.x+c.s, ay = sgnY>0 ? c.y : c.y+c.s;   // anchor
  const maxS=Math.min(sgnX>0?dispW-ax:ax, sgnY>0?dispH-ay:ay);
  s=Math.max(50,Math.min(s,maxS));
  crop={s, x: sgnX>0?ax:ax-s, y: sgnY>0?ay:ay-s};
  drawBox();
});
['pointerup','pointercancel'].forEach(ev=>box.addEventListener(ev,()=>drag=null));
box.addEventListener('keydown',e=>{
  const st=e.shiftKey?10:2, m={ArrowLeft:[-st,0],ArrowRight:[st,0],ArrowUp:[0,-st],ArrowDown:[0,st]}[e.key];
  if(m){ e.preventDefault(); crop.x+=m[0]; crop.y+=m[1]; drawBox(); }
  if(e.key==='+'||e.key==='='){ crop.s+=8; crop.x-=4; crop.y-=4; drawBox(); }
  if(e.key==='-'){ crop.s-=8; crop.x+=4; crop.y+=4; drawBox(); }
});
$('#cropRotate').onclick=()=>{
  const r=document.createElement('canvas'); r.width=src.height; r.height=src.width;
  const x=r.getContext('2d'); x.translate(r.width,0); x.rotate(Math.PI/2); x.drawImage(src,0,0);
  src=r; layoutCrop(true);
};
$('#cropOther').onclick=()=>$('#avatarInput').click();
$('#cropDone').onclick=async()=>{
  const button=$('#cropDone');button.disabled=true;
  try{
    const blob=await (await fetch(cropOut(480))).blob();
    if(pendingAvatar?.url) URL.revokeObjectURL(pendingAvatar.url);
    const file=new File([blob],'avatar.jpg',{type:'image/jpeg'}),url=URL.createObjectURL(file);
    pendingAvatar={file,url};state.avatar=url;markProfileDirty();openModal(cropWrap,false);syncAvatar(true);
  }catch(error){toast(error.message,'circle-alert','err');}finally{button.disabled=false;}
};
$$('[data-close-crop]').forEach(b=>b.onclick=()=>openModal(cropWrap,false));
window.addEventListener('resize',()=>{ if(cropWrap.classList.contains('open') && src){ const r=crop.s/Math.min(dispW,dispH); layoutCrop(true); } });
document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ openModal(cropWrap,false); openModal($('#logoutWrap'),false); openModal($('#calWrap'),false); closeDD(); sideOpen(false); } });

/* ---------- boot ---------- */
const skills=window.CastyarSkills({$, $$, fa, ic, esc, icons, state, view, toast, openModal, profileSections, bindProfile, route, DEFAULT_AVATAR, MAX_FILE, OK_TYPES});
document.body.insertAdjacentHTML('beforeend','<section class="auth-screen" id="authScreen"><div class="auth-card card"><p class="auth-loading">در حال اتصال به کست‌یار…</p></div></section>');
$('#app').inert=true;
function showAuth(register=false,message=''){
  loaded=false;$('#app').inert=true;$('#authScreen').hidden=false;
  $('#authScreen').innerHTML=`<div class="auth-card card"><h1>${register?'ساخت حساب کست‌یار':'ورود به کست‌یار'}</h1><p>برای تکمیل پروفایل هنری خود وارد شوید.</p>
    <form id="authForm">${register?'<label>نام<input class="input" name="first" required maxlength="80" autocomplete="given-name"></label><label>نام خانوادگی<input class="input" name="last" required maxlength="80" autocomplete="family-name"></label>':''}
    <label>ایمیل<input class="input" type="email" name="email" dir="ltr" required autocomplete="username" maxlength="254"></label>
    <label>رمز عبور<input class="input" type="password" name="password" dir="ltr" required minlength="10" maxlength="72" autocomplete="${register?'new-password':'current-password'}"></label>
    <span class="auth-error" id="authError" role="alert"></span><button class="btn btn-accent" type="submit">${register?'ساخت حساب':'ورود'}</button></form>
    <button class="auth-switch" id="authSwitch">${register?'حساب دارم؛ ورود':'حساب ندارم؛ ثبت‌نام'}</button></div>`;
  $('#authError').textContent=message;
  $('#authSwitch').onclick=()=>showAuth(!register);
  $('#authForm').onsubmit=async e=>{
    e.preventDefault();const button=$('button[type="submit"]',e.target);button.disabled=true;$('#authError').textContent='';
    try{await API.request('/auth/'+(register?'register':'login'),{method:'POST',body:Object.fromEntries(new FormData(e.target))});await boot();}
    catch(error){$('#authError').textContent=error.message;button.disabled=false;}
  };
}
async function boot(){
  try{
    const me=await API.request('/me');
    const [records,notifications]=await Promise.all([API.request('/specialties'),API.request('/notifications')]);
    Object.assign(state,me.profile);state.acc=me.account;state.langs=new Set(me.profile.langs||[]);state.personalSkills=new Set(me.profile.personalSkills||[]);
    state.avatar=me.profile.avatar||DEFAULT_AVATAR;state.nidOk=false;state.awards=me.profile.awards||[];state.gallery=me.profile.gallery||[];
    applyTheme(me.preferences?.theme||'light');serverAvatarURL=me.profile.avatar||'';pendingAvatar=null;profileDirty=false;accountDirty=false;accountSaving=false;
    version=me.version;lastProfile=API.serialize(me.profile);conflicted=false;$('#viewAs').value=me.plan;notifs=notifications;skills.hydrate(records);$('[data-login-email]').textContent=me.loginEmail;
    loaded=true;$('#app').inert=false;$('#authScreen').hidden=true;syncVerified();renderNotifs();syncAvatar();applyPlan();route();icons();
  }catch(error){
    if(error.status===401){showAuth();return;}
    $('#authScreen').hidden=false;$('#authScreen').innerHTML='<div class="auth-card card"><h1>اتصال برقرار نشد</h1><p id="connectionError"></p><button class="btn btn-accent" id="retryConnection">تلاش دوباره</button></div>';
    $('#connectionError').textContent=error.message;$('#retryConnection').onclick=boot;
  }
}
window.addEventListener('castyar:unauthorized',()=>showAuth(false,'نشست شما منقضی شده؛ دوباره وارد شوید.'));
boot();icons();
setTimeout(()=>{ $('#intro').classList.add('done'); setTimeout(()=>$('#intro').remove(),1100); }, 1300);
})();
