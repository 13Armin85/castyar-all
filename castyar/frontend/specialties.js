/* Specialty presentation and form state; drafts and submissions persist through the Go API. */
window.CastyarSkills=function(api){
  const API=window.CastyarAPI;
  const {$,$$,fa,ic,esc,icons,state,view,toast,openModal,profileSections,bindProfile,route,DEFAULT_AVATAR,MAX_FILE,OK_TYPES}=api;
  const GROUPS=[
    {id:'acting',name:'بازیگری و اجرا',icon:'drama',roles:['بازیگر','مجری','بازیگر تئاتر','صداپیشه','هنرور']},
    {id:'directing',name:'کارگردانی',icon:'clapperboard',roles:['کارگردان','برنامه‌ریز','کارگردان تئاتر','دستیار کارگردان','منشی صحنه']},
    {id:'production',name:'تهیه و تولید',icon:'clipboard-list',roles:['تهیه‌کننده','مدیر تولید','مجری طرح','دستیار تولید']},
    {id:'writing',name:'نویسندگی',icon:'pen-line',roles:['فیلمنامه‌نویس','نمایشنامه‌نویس','نویسنده','بازنویس']},
    {id:'camera',name:'فیلمبرداری',icon:'camera',roles:['مدیر فیلمبرداری','فیلمبردار','دستیار فیلمبردار','نورپرداز','عکاس پشت صحنه']},
    {id:'editing',name:'تدوین',icon:'scissors',roles:['تدوینگر','دستیار تدوین','اصلاح رنگ']},
    {id:'sound',name:'صدابرداری',icon:'mic',roles:['صدابردار','دستیار صدابردار','صداگذار','طراح صدا']},
    {id:'vfx',name:'جلوه‌های ویژه',icon:'wand-sparkles',roles:['جلوه‌های ویژه بصری','جلوه‌های ویژه میدانی','کامپوزیتور','انیماتور']},
    {id:'costume',name:'طراحی لباس',icon:'shirt',roles:['طراح لباس','دستیار لباس','دوخت و اجرای لباس']},
    {id:'music',name:'موسیقی',icon:'music',roles:['آهنگساز','نوازنده','خواننده','تنظیم‌کننده']},
    {id:'makeup',name:'گریم و چهره‌پردازی',icon:'palette',roles:['طراح گریم','گریمور','دستیار گریم']},
    {id:'manager',name:'مدیر برنامه',icon:'contact-round',roles:['مدیر برنامه هنرمندان','دستیار مدیر برنامه']}
  ];
  const ABILITIES=['مونولوگ','کمدی','درام','اکشن','تبلیغاتی','جلوی دوربین'];
  const EXPERIENCES=['سینمایی','سریال','تئاتر','تبلیغاتی','مستند'];
  const STEPS=['گروه شغلی','ویژگی‌ها و مهارت‌ها','سابقه و همکاری','گالری تصاویر'];
  let entries=[], draft=null, sequence=0, busy=false, focusBefore=null,publicActor=null;
  function revive(record){
    const result=structuredClone(record);
    for(const key of ['roles','abilities','experiences']) result[key]=new Set(result[key]||[]);
    result.actor=result.actor||snapshot();result.actor.profileSaved=result.actor.profileSaved||{};
    result.images=result.images||[];result.videos=result.videos||[];
    return result;
  }
  function hydrate(records){entries=records.filter(r=>r.status==='submitted').map(revive);draft=records.find(r=>r.status==='draft');draft=draft?revive(draft):null;}
  async function persist(submit=false){
    draft.actor=snapshot();
    const result=await API.request('/specialties'+(draft.id?'/'+draft.id:'')+(submit?'?submit=true':''),{method:draft.id?'PUT':'POST',body:API.serialize(draft)});
    draft.id=result.id;draft.status=result.status;draft.saved=true;
    return result;
  }
  const group=()=>GROUPS.find(g=>g.id===draft?.group);
  const free=()=>$('#viewAs').value==='free';
  const title=()=>entries.length?'تخصص‌های من':'تخصص‌ها';
  function snapshot(){
    return {appearance:{...state.appearance},langs:[...state.langs],otherLang:state.otherLang,personalSkills:[...state.personalSkills],
      specialAppearanceStatus:state.specialAppearanceStatus,specialAppearance:state.specialAppearance,
      profileSaved:{specialAppearance:state.profileSaved.specialAppearance,otherLang:state.profileSaved.otherLang}};
  }
  function restore(a){
    state.appearance={...a.appearance}; state.langs=new Set(a.langs); state.otherLang=a.otherLang;
    state.personalSkills=new Set(a.personalSkills); state.specialAppearanceStatus=a.specialAppearanceStatus;
    state.specialAppearance=a.specialAppearance; Object.assign(state.profileSaved,a.profileSaved);
  }
  function syncNav(){
    const link=$('[data-nav="skills"]');
    $('span',link).textContent=title(); link.title=title();
    const dot=$('.skills-nav-dot',link);
    if(entries.length) dot?.remove();
    else if(!dot) link.insertAdjacentHTML('beforeend','<i class="skills-nav-dot" aria-hidden="true"></i><span class="sr-only skills-nav-note">هنوز تخصصی ایجاد نشده است</span>');
    if(entries.length) $('.skills-nav-note',link)?.remove();
  }
  function page(){
    const empty=!entries.length;
    return `<div id="skillsPage">
      <div class="page-head"><div><h1>${title()}</h1></div><span class="skill-plan-tag">${free()?'۱ تخصص برای پروفایل رایگان':esc($('#viewAs option:checked').textContent)}</span></div>
      ${empty?'<p class="skills-intro">برای نمایش پروفایل در لیست هنرمندان یا علاقمندان، لازم است تا در موضوع مورد نظرتان ۱ تخصص یا علاقمندی ایجاد کنید.</p>':''}
      <div class="card panel-box skills-content"><div class="specialty-grid">
        ${entries.map(entry=>{
          const g=GROUPS.find(g=>g.id===entry.group);
          return `<article class="specialty-card card" data-specialty="${entry.id}">
            <div class="specialty-cover"><img src="${esc(entry.images[0]?.url||DEFAULT_AVATAR)}" alt="کاور ${esc(g.name)}"><span class="specialty-review">${ic('clock-3')}در حال بررسی کارشناسان</span></div>
            <div class="specialty-info"><div class="specialty-person"><span class="specialty-name">${esc((state.acc.first+' '+state.acc.last).trim()||'کاربر کست‌یار')}</span><span class="specialty-kind">${entry.experience==='experienced'?'دارای سابقه':'علاقمند'}</span></div><h2>${esc(g.name)}</h2>
              <div class="specialty-card-foot"><button type="button" class="btn specialty-edit" data-edit-specialty="${entry.id}">${ic('pencil')}ویرایش</button><span>${fa(entry.images.length)} تصویر</span></div>
            </div>
          </article>`;
        }).join('')}
        <button type="button" class="specialty-add" id="addSpecialty" data-testid="add-specialty">
          <span class="specialty-add-icon">${ic('plus')}</span><b>${empty?'افزودن اولین تخصص یا علاقمندی':'افزودن تخصص یا علاقمندی'}</b>
        </button>
      </div></div>
    </div>`;
  }
  function bind(){
    $('#addSpecialty').onclick=()=>{
      if(free()&&entries.length) return showUpgrade();
      open();
    };
    $$('[data-edit-specialty]').forEach(b=>b.onclick=()=>open(Number(b.dataset.editSpecialty)));
  }
  document.body.insertAdjacentHTML('beforeend',`
    <div class="modal-wrap skill-sheet-wrap" id="skillSheet" aria-hidden="true" inert>
      <div class="drawer-scrim" data-close-skill></div>
      <section class="skill-sheet" role="dialog" aria-modal="true" aria-labelledby="skillSheetTitle" tabindex="-1">
        <div class="sheet-grip" aria-hidden="true"></div>
        <header class="skill-sheet-header"><h2 id="skillSheetTitle">ثبت تخصص یا علاقمندی</h2><button type="button" class="icon-btn" data-close-skill aria-label="بستن ثبت تخصص">${ic('x')}</button></header>
        <ol class="skill-stepper" id="skillStepper" aria-label="مراحل ثبت تخصص"></ol>
        <div class="skill-sheet-body" id="skillBody"></div>
        <footer class="skill-sheet-footer">
          <button type="button" class="btn btn-accent skill-next" id="skillNext" disabled>ادامه${ic('arrow-left')}</button>
          <button type="button" class="btn" id="skillBack">${ic('arrow-right')}بازگشت</button>
          <span class="skill-footer-spacer"></span>
          <span class="skill-saved-tag" id="skillSaved" hidden>${ic('check-check')}ذخیره شده</span>
        </footer>
      </section>
    </div>
    <div class="modal-wrap skill-upgrade-wrap" id="skillUpgrade" aria-hidden="true" inert>
      <div class="drawer-scrim" data-close-upgrade></div>
      <section class="modal small-modal skill-upgrade" role="dialog" aria-modal="true" aria-labelledby="upgradeTitle">
        <div class="modal-body"><span class="upgrade-icon">${ic('crown')}</span><h2 id="upgradeTitle">تخصص‌های بیشتر با ارتقای پلن</h2>
          <p>شما از پروفایل رایگان با محدودیت ۱ تخصص استفاده می‌کنید. برای افزودن تخصص‌های بیشتر، پلن خود را ارتقا دهید.</p></div>
        <div class="modal-foot"><a class="btn btn-accent" href="#/plans" id="skillUpgradeLink">ارتقای پلن${ic('arrow-up-left')}</a><button type="button" class="btn" data-close-upgrade>بستن</button></div>
      </section>
    </div>
    <div class="modal-wrap skill-preview-wrap" id="skillPreview" aria-hidden="true" inert>
      <div class="drawer-scrim" data-close-media></div>
      <section class="modal skill-preview" role="dialog" aria-modal="true" aria-labelledby="skillPreviewTitle">
        <div class="modal-head"><h3 id="skillPreviewTitle">پیش‌نمایش فایل</h3><button type="button" class="icon-btn" data-close-media aria-label="بستن پیش‌نمایش">${ic('x')}</button></div>
        <div class="skill-preview-content" id="skillPreviewContent"></div>
      </section>
    </div>`);
  const sheet=$('#skillSheet'), body=$('#skillBody'), next=$('#skillNext');
  function setOpen(el,on){
    el.inert=!on; openModal(el,on);
  }
  function open(id){
    focusBefore=document.activeElement;
    if(id){
      draft=structuredClone(entries.find(e=>e.id===id));
      draft.step=1;
    }else if(!draft||entries.some(e=>e.id===draft.id)){
      draft={id:0,group:'',roles:new Set(),step:1,saved:false,actor:snapshot(),abilities:new Set(),experience:'interested',experiences:new Set(),resume:'',resumeSaved:false,travel:'no',images:[],videos:[]};
    }
    publicActor=snapshot();restore(draft.actor); busy=false; setOpen(sheet,true); render();
    $('[data-close-skill].icon-btn',sheet).focus();
  }
  function close(){
    if(busy) return;
    if(draft) draft.actor=snapshot();
    if(publicActor){restore(publicActor);publicActor=null;}
    setOpen(sheet,false);
    if(focusBefore?.isConnected) focusBefore.focus();
  }
  function showUpgrade(){
    focusBefore=document.activeElement;setOpen($('#skillUpgrade'),true);$('[data-close-upgrade].btn').focus();
  }
  function closeUpgrade(){
    setOpen($('#skillUpgrade'),false);if(focusBefore?.isConnected) focusBefore.focus();
  }
  $$('[data-close-skill]').forEach(b=>b.onclick=close);
  $$('[data-close-upgrade]').forEach(b=>b.onclick=closeUpgrade);
  $('#skillUpgradeLink').onclick=()=>setOpen($('#skillUpgrade'),false);
  function closePreview(){
    $('video',$('#skillPreviewContent'))?.pause();
    setOpen($('#skillPreview'),false);$('#skillPreviewContent').innerHTML='';
    $('.skill-sheet',sheet).focus();
  }
  $$('[data-close-media]').forEach(b=>b.onclick=closePreview);
  document.addEventListener('keydown',e=>{
    const active=[$('#skillPreview'),$('#skillUpgrade'),sheet].find(el=>el.classList.contains('open'));
    if(!active) return;
    if(e.key==='Escape'){
      e.preventDefault();e.stopImmediatePropagation();
      active.id==='skillPreview'?closePreview():active.id==='skillUpgrade'?closeUpgrade():close();
    }
    if(e.key==='Tab'){
      const focusable=$$('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]',active).filter(el=>el.getClientRects().length);
      const first=focusable[0],last=focusable.at(-1);
      if(!first) return;
      if(e.shiftKey&&(document.activeElement===first||!active.contains(document.activeElement))){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&(document.activeElement===last||!active.contains(document.activeElement))){e.preventDefault();first.focus();}
    }
  },true);
  function render(){
    $('#skillSheetTitle').textContent=entries.some(e=>e.id===draft.id)?'ویرایش تخصص یا علاقمندی':'ثبت تخصص یا علاقمندی';
    $('#skillStepper').innerHTML=STEPS.map((name,i)=>`<li class="${i+1===draft.step?'current':i+1<draft.step?'done':''}" ${i+1===draft.step?'aria-current="step"':''}><div class="skill-step"><span>${i+1<draft.step?ic('check'):fa(i+1)}</span><b>${name}</b></div></li>`).join('');
    $('#skillSaved').hidden=!draft.saved;
    $('#skillBack').hidden=draft.step===1;
    $('#skillBack').disabled=busy;
    next.innerHTML=draft.step===4?'تکمیل و ارسال':`ادامه${ic('arrow-left')}`;
    body.innerHTML=draft.step===1?groupPage():draft.step===2?detailsPage():draft.step===3?experiencePage():galleryPage();
    if(draft.step===1) bindGroups();
    if(draft.step===2&&draft.group==='acting'){bindProfile({quiet:true});bindAbilities();}
    if(draft.step===3) bindExperience();
    if(draft.step===4) bindMedia();
    body.scrollTop=0;refresh();icons();
  }
  function groupPage(){
    const g=group();
    return `<p class="sheet-lead">گروه شغلی مورد نظرتان را انتخاب کنید.</p>
      <div class="job-group-grid" role="radiogroup" aria-label="گروه شغلی">
        ${GROUPS.map(g=>`<button type="button" class="job-group-card" role="radio" aria-checked="${draft.group===g.id}" data-job-group="${g.id}"><span class="job-group-icon">${ic(g.icon)}</span><b>${g.name}</b><span class="job-radio">${draft.group===g.id?ic('check'):''}</span></button>`).join('')}
      </div>
      <div class="job-roles" id="jobRoles" ${g?'':'hidden'}>
        <h3>عنوان‌های مرتبط با ${g?esc(g.name):'گروه شغلی'}</h3><p>عنوان‌های مرتبط به‌صورت پیش‌فرض فعال‌اند؛ موارد غیرمرتبط را حذف کنید.</p>
        <div class="skill-tags">${g?g.roles.map(role=>`<button type="button" class="skill-tag ${draft.roles.has(role)?'selected':''}" aria-pressed="${draft.roles.has(role)}" data-role-tag="${esc(role)}">${esc(role)}${ic(draft.roles.has(role)?'x':'plus')}</button>`).join(''):''}</div>
      </div>`;
  }
  function bindGroups(){
    $$('[data-job-group]',body).forEach(b=>b.onclick=()=>{
      const previous=draft.group;draft.group=b.dataset.jobGroup;
      if(previous!==draft.group){draft.roles=new Set(group().roles);draft.saved=false;}
      render();
    });
    $$('[data-role-tag]',body).forEach(b=>b.onclick=()=>{
      const role=b.dataset.roleTag;draft.roles.has(role)?draft.roles.delete(role):draft.roles.add(role);render();
    });
  }
  function detailsPage(){
    if(draft.group!=='acting') return `<div class="skill-development">${ic('hammer')}<h3>در حال توسعه</h3><p>مراحل ثبت ${esc(group().name)} به‌زودی اضافه می‌شود.</p></div>`;
    const template=document.createElement('template');template.innerHTML=profileSections();
    const sections=$$('.p-section',template.content).filter((s,i)=>[1,2,4].includes(i)).map(s=>s.outerHTML).join('');
    return `<div id="profilePage" class="actor-fields"><div class="panel-box">${sections}
        <section class="p-section"><div class="sec-head"><span class="s-ico">${ic('drama')}</span><h2>توانایی بازیگری</h2></div>
          <div class="lang-chips" role="group" aria-label="توانایی بازیگری">
            ${ABILITIES.map((a,i)=>`<button type="button" class="lang-chip acting-ability-chip" role="checkbox" aria-checked="${draft.abilities.has(a)}" data-ability="${a}" data-testid="toggle-acting-ability-${i}">${a}</button>`).join('')}
          </div>
        </section>
      </div></div>`;
  }
  function bindAbilities(){
    $$('[data-ability]',body).forEach(b=>b.onclick=()=>{
      const ability=b.dataset.ability,on=!draft.abilities.has(ability);
      on?draft.abilities.add(ability):draft.abilities.delete(ability);
      b.setAttribute('aria-checked',String(on));refresh();
    });
  }
  function experiencePage(){
    return `<section class="wizard-section"><div class="activity-choice"><h3>وضعیت فعالیت شما</h3>
      <div class="experience-toggle" role="radiogroup" aria-label="وضعیت فعالیت">
        <button type="button" role="radio" aria-checked="${draft.experience==='experienced'}" data-experience="experienced">دارای سابقه</button>
        <button type="button" role="radio" aria-checked="${draft.experience==='interested'}" data-experience="interested">علاقمند</button>
      </div></div>
      <div class="experience-fields" ${draft.experience==='experienced'?'':'hidden'}><h3>سابقه و توانمندی‌های خود را انتخاب کنید:</h3>
        <div class="skill-tags">${EXPERIENCES.map(t=>`<button type="button" class="skill-tag ${draft.experiences.has(t)?'selected':''}" aria-pressed="${draft.experiences.has(t)}" data-experience-tag="${t}">${t}${ic(draft.experiences.has(t)?'x':'plus')}</button>`).join('')}</div>
        <form class="profile-text-form skill-resume-form" id="activityResumeForm" novalidate ${draft.experiences.size?'':'hidden'}>
          <div class="field">
            <label for="activityResume">رزومه‌های فعالیت خود را شرح دهید <em>*</em></label>
            <textarea class="textarea" id="activityResume" rows="4" placeholder="فعالیت‌ها، نقش‌ها و تجربه‌های خود را بنویسید…" aria-describedby="activityResumeError" ${draft.experience==='experienced'&&draft.experiences.size?'required aria-required="true"':'disabled'}>${esc(draft.resume||'')}</textarea>
            <span class="field-err" id="activityResumeError" role="alert">${ic('circle-alert')}شرح رزومهٔ فعالیت الزامی است.</span>
          </div>
          <div class="profile-form-actions"><button type="submit" class="btn ${draft.resumeSaved?'is-saved':''}" id="activityResumeSave">${ic('check')}<span data-save-label>${draft.resumeSaved?'ثبت شد':'ثبت'}</span></button></div>
        </form>
      </div>
      <div class="field travel-field"><label for="skillTravel">امکان سفر برای پروژه‌های سایر شهرها دارید؟</label>
        <span class="sel-wrap"><select class="select" id="skillTravel"><option value="">انتخاب کنید</option><option value="yes" ${draft.travel==='yes'?'selected':''}>بله</option><option value="no" ${draft.travel==='no'?'selected':''}>خیر</option></select>${ic('chevron-down')}</span>
      </div>
    </section>`;
  }
  function bindExperience(){
    $$('[data-experience]').forEach(b=>b.onclick=()=>{draft.experience=b.dataset.experience;render();});
    $$('[data-experience-tag]').forEach(b=>b.onclick=()=>{const t=b.dataset.experienceTag;draft.experiences.has(t)?draft.experiences.delete(t):draft.experiences.add(t);render();});
    $('#skillTravel').onchange=e=>{draft.travel=e.target.value;refresh();};
    const resume=$('#activityResume'),form=$('#activityResumeForm'),button=$('#activityResumeSave');
    resume.oninput=()=>{
      draft.resume=resume.value;draft.resumeSaved=false;
      $('[data-save-label]',button).textContent='ثبت';button.classList.remove('is-saved');
      form.classList.remove('invalid');resume.removeAttribute('aria-invalid');refresh();
    };
    form.onsubmit=e=>{
      e.preventDefault();if(resume.disabled) return;
      if(!resume.value.trim()){form.classList.add('invalid');resume.setAttribute('aria-invalid','true');resume.focus();return;}
      draft.resume=resume.value.trim();resume.value=draft.resume;draft.resumeSaved=true;
      $('[data-save-label]',button).textContent='ثبت شد';button.classList.add('is-saved');refresh();
    };
  }
  function galleryPage(){
    return `<p class="sheet-lead">${draft.experience==='experienced'?'تصاویر سابقه و تجربه‌های فعالیت خود را بارگذاری کنید.':'تصاویر خود را برای معرفی و نمایش علاقمندی‌تان بارگذاری کنید.'} حداقل یک تصویر لازم است.</p>
      ${mediaSection('images','گالری تصاویر','images')}
      ${draft.experience==='experienced'?mediaSection('videos','ویدئوها (اختیاری)','video'):''}`;
  }
  function mediaSection(key,title,icon){
    const image=key==='images',list=draft[key];
    return `<section class="wizard-section skill-media" data-skill-media="${key}">
      <div class="sec-head"><span class="s-ico">${ic(icon)}</span><h3>${title}${image?' <em>*</em>':''}</h3><span class="count">${fa(list.length)}${image?' از ۲۰':''}</span></div>
      <label class="dropzone ${image&&list.length>=20?'disabled':''}">
        <span class="btn btn-file">${ic('plus')}انتخاب ${image?'تصویر':'ویدئو'}</span>
        <small>${image?'JPG یا PNG · حداکثر ۲ مگابایت برای هر تصویر · تا ۲۰ تصویر':'MP4، WebM یا MOV · حداکثر ۵۰ مگابایت برای هر ویدئو · اختیاری'}</small>
        <input type="file" accept="${image?'image/jpeg,image/png':'video/mp4,video/webm,video/quicktime'}" multiple hidden ${image&&list.length>=20?'disabled':''}>
      </label><div class="up-errors" role="alert"></div>
      <div class="thumbs">${list.map(item=>`<div class="thumb skill-media-thumb ${item.done?'':'loading'}" data-skill-upload-id="${item.id}">
        ${image?`<img src="${esc(item.url)}" alt="${esc(item.name)}">`:`<video src="${esc(item.url)}" preload="metadata" muted playsinline></video>`}
        ${item.done?'':`<div class="skill-upload-progress"><span class="skill-submit-spinner"></span><small>در حال بارگذاری…</small><i></i></div>`}
        <button type="button" class="media-preview-btn" data-preview-skill="${key}" data-media-id="${item.id}" aria-label="پیش‌نمایش ${esc(item.name)}">${ic(image?'expand':'play')}</button>
        <button type="button" class="t-del" data-delete-skill="${key}" data-media-id="${item.id}" aria-label="حذف ${esc(item.name)}">${ic('trash-2')}</button>
      </div>`).join('')}</div>
    </section>`;
  }
  function bindMedia(){
    $$('[data-skill-media]').forEach(section=>{
      const key=section.dataset.skillMedia,input=$('input',section),drop=$('.dropzone',section);
      input.onchange=()=>addMedia(key,[...input.files]);
      ['dragenter','dragover'].forEach(type=>drop.addEventListener(type,e=>{e.preventDefault();drop.classList.add('drag');}));
      ['dragleave','drop'].forEach(type=>drop.addEventListener(type,e=>{e.preventDefault();drop.classList.remove('drag');}));
      drop.addEventListener('drop',e=>addMedia(key,[...e.dataTransfer.files]));
    });
    $$('[data-delete-skill]').forEach(b=>b.onclick=()=>{
      const key=b.dataset.deleteSkill;draft[key]=draft[key].filter(i=>i.id!==Number(b.dataset.mediaId));render();
    });
    $$('[data-preview-skill]').forEach(b=>b.onclick=()=>{
      const key=b.dataset.previewSkill,item=draft[key].find(i=>i.id===Number(b.dataset.mediaId));
      $('#skillPreviewContent').innerHTML=key==='images'?`<img src="${esc(item.url)}" alt="${esc(item.name)}">`:`<video src="${esc(item.url)}" controls playsinline></video>`;
      setOpen($('#skillPreview'),true);$('[data-close-media].icon-btn').focus();
    });
  }
  function addMedia(key,files){
    const errors=[],image=key==='images';
    files.forEach(file=>{
      const valid=image?(OK_TYPES.includes(file.type)||!file.type&&/\.(jpe?g|png)$/i.test(file.name)):(['video/mp4','video/webm','video/quicktime'].includes(file.type)||!file.type&&/\.(mp4|webm|mov)$/i.test(file.name));
      if(!valid){errors.push(`فرمت «${file.name}» مجاز نیست.`);return;}
      if(file.size>(image?MAX_FILE:50*1024*1024)){errors.push(`حجم «${file.name}» بیش از حد مجاز است.`);return;}
      if(image&&draft.images.length>=20){errors.push('حداکثر ۲۰ تصویر قابل انتخاب است.');return;}
      if(key==='videos'&&draft.videos.length>=5){errors.push('حداکثر ۵ ویدئو مجاز است.');return;}
      const item={id:--sequence,name:file.name,url:URL.createObjectURL(file),done:false},currentDraft=draft;
      draft[key].push(item);
      API.upload(file,key).then(result=>{
        const temporary=item.url;Object.assign(item,result);URL.revokeObjectURL(temporary);
        if(draft===currentDraft){
          render();
        }
      }).catch(error=>{
        currentDraft[key]=currentDraft[key].filter(i=>i!==item);URL.revokeObjectURL(item.url);
        if(draft===currentDraft) render();toast(error.message,'circle-alert','err');
      });
    });
    render();
    const section=$(`[data-skill-media="${key}"]`);
    $('.up-errors',section).innerHTML=errors.map(e=>`<div class="up-err">${ic('circle-alert')}<span>${esc(e)}</span></div>`).join('');
    icons();
  }
  function detailsValid(){
    const a=state.appearance;
    return ['height','weight','hair','eyes'].every(k=>a[k])&&
      !!state.specialAppearanceStatus&&(state.specialAppearanceStatus!=='yes'||!!state.specialAppearance.trim()&&state.profileSaved.specialAppearance)&&
      state.langs.size>0&&(!state.langs.has('سایر')||!!state.otherLang.trim()&&state.profileSaved.otherLang)&&draft.abilities.size>0;
  }
  function canContinue(){
    if(!draft||busy) return false;
    if(draft.step===1) return !!draft.group;
    if(draft.step===2) return draft.group==='acting'&&detailsValid();
    if(draft.step===3) return !!draft.experience&&!!draft.travel&&(draft.experience!=='experienced'||draft.experiences.size>0&&!!draft.resume?.trim()&&draft.resumeSaved);
    return draft.images.length>0&&draft.images.length<=20&&draft.images.every(i=>i.done)&&(draft.experience!=='experienced'||draft.videos.every(i=>i.done));
  }
  function refresh(){next.disabled=!canContinue();}
  ['input','change','click','submit'].forEach(event=>body.addEventListener(event,()=>queueMicrotask(refresh)));
  $('#skillBack').onclick=()=>{
    if(busy) return;
    if(draft.step===2) draft.actor=snapshot();
    draft.step=Math.max(1,draft.step-1);render();
  };
  next.onclick=async()=>{
    if(!canContinue()) return;
    if(draft.step===4) return submit();
    if(draft.step===2) draft.actor=snapshot();
    draft.step++;
    setBusy(true,'در حال ذخیره اطلاعات مرحله');
    try{
      if(draft.status!=='submitted') await persist();
      setBusy(false);render();
      $('.skill-sheet',sheet).focus();
    }catch(error){draft.step--;setBusy(false);render();toast(error.message,'circle-alert','err');}
  };
  function setBusy(on,label=''){
    busy=on;body.inert=on;$('#skillBack').disabled=on;
    $$('[data-close-skill].icon-btn').forEach(b=>b.disabled=on);
    if(on){
      next.disabled=true;next.setAttribute('aria-busy','true');next.setAttribute('aria-label',label);
      next.innerHTML='<span class="skill-submit-spinner" aria-hidden="true"></span>';
    }else{
      next.removeAttribute('aria-busy');next.removeAttribute('aria-label');
    }
  }
  async function submit(){
    setBusy(true,'در حال ارسال درخواست');
    try{
      const record=revive(await persist(true));
      const index=entries.findIndex(e=>e.id===record.id);
      if(index<0) entries.push(record);else entries[index]=record;
      setBusy(false);
      if(publicActor){restore(publicActor);publicActor=null;}
      setOpen(sheet,false);draft=null;syncNav();route();
      toast(`درخواست شما برای ${record.experience==='experienced'?'تخصص':'علاقمندی'} بازیگری ثبت شد.`,'circle-check-big');
      $('#addSpecialty')?.focus();
    }catch(error){setBusy(false);render();toast(error.message,'circle-alert','err');}
  }
  return {page,bind,syncNav,title,hydrate};
};
