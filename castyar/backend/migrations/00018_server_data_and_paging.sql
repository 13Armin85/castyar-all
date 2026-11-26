-- +goose Up
ALTER TABLE site_publication
 ADD COLUMN display_name text NOT NULL DEFAULT '',
 ADD COLUMN display_name_custom boolean NOT NULL DEFAULT false,
 ADD COLUMN entity text NOT NULL DEFAULT '',
 ADD COLUMN organization text NOT NULL DEFAULT '',
 ADD COLUMN profile_type text NOT NULL DEFAULT '',
 ADD COLUMN specialty_text text NOT NULL DEFAULT '',
 ADD COLUMN availability_known boolean NOT NULL DEFAULT true;
UPDATE site_publication v SET display_name=i.display_name,
 display_name_custom=(COALESCE(i.original_cells->>('I'||i.source_row),'') NOT IN('','—','-') OR i.entity='سازمان'),
 entity=i.entity,organization=i.organization,profile_type=i.profile_type,specialty_text=i.specialty_text,availability_known=false
 FROM profile_import_records i WHERE i.profile_id=v.profile_id;
-- The archived workbook stays immutable. Current public data lives in the
-- normal publication/account tables and follows edits made by its owner.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION castyar_sync_imported_display_name() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE public_name text;
BEGIN
 IF (NEW.first_name,NEW.last_name) IS NOT DISTINCT FROM (OLD.first_name,OLD.last_name) THEN RETURN NEW; END IF;
 public_name:=regexp_replace(btrim(NEW.first_name||' '||NEW.last_name),'(\+98|0)9[0-9]{9}','•••','g');
 IF btrim(public_name,'• ')='' THEN public_name:='کاربر کست‌یار'; END IF;
 UPDATE site_publication SET display_name=public_name,version=version+1,updated_at=now()
  WHERE profile_id=NEW.profile_id AND NOT display_name_custom;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TABLE site_settings (
 key text PRIMARY KEY,
 data jsonb NOT NULL CHECK(jsonb_typeof(data) IN('object','array')),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX profiles_created_page_idx ON profiles(created_at DESC,id DESC);
CREATE INDEX profile_accounts_city_idx ON profile_accounts(city,profile_id);
CREATE INDEX site_bookmarks_page_idx ON site_bookmarks(profile_id,created_at DESC,kind,target);
CREATE INDEX site_registrations_page_idx ON site_registrations(profile_id,created_at DESC,id DESC);
CREATE INDEX applications_call_page_idx ON job_applications(call_id,review_status,id DESC);
CREATE INDEX applications_rating_page_idx ON job_applications(call_id,rating DESC,id DESC);
INSERT INTO site_settings(key,data) VALUES('public_design',$settings${"GROUPS":[{"id":"acting","name":"بازیگری و اجرا","icon":"drama","roles":["بازیگر","مجری","بازیگر تئاتر","هنرور"]},{"id":"voice","name":"صداپیشگی","icon":"audio-lines","roles":["صداپیشه","دوبلور","گوینده"]},{"id":"directing","name":"کارگردانی","icon":"clapperboard","roles":["کارگردان","برنامه‌ریز","کارگردان تئاتر","دستیار کارگردان","منشی صحنه"]},{"id":"production","name":"تهیه و تولید","icon":"clipboard-list","roles":["تهیه‌کننده","مدیر تولید","مجری طرح","دستیار تولید"]},{"id":"writing","name":"نویسندگی","icon":"pen-line","roles":["فیلمنامه‌نویس","نمایشنامه‌نویس","نویسنده","بازنویس"]},{"id":"camera","name":"فیلمبرداری","icon":"camera","roles":["مدیر فیلمبرداری","فیلمبردار","دستیار فیلمبردار","نورپرداز","عکاس پشت صحنه"]},{"id":"editing","name":"تدوین","icon":"scissors","roles":["تدوینگر","دستیار تدوین","اصلاح رنگ"]},{"id":"sound","name":"صدابرداری","icon":"mic","roles":["صدابردار","دستیار صدابردار","صداگذار","طراح صدا"]},{"id":"vfx","name":"جلوه‌های ویژه","icon":"wand-sparkles","roles":["جلوه‌های ویژه بصری","جلوه‌های ویژه میدانی","کامپوزیتور","انیماتور"]},{"id":"costume","name":"طراحی لباس","icon":"shirt","roles":["طراح لباس","دستیار لباس","دوخت و اجرای لباس"]},{"id":"music","name":"موسیقی","icon":"music","roles":["آهنگساز","نوازنده","خواننده","تنظیم‌کننده"]},{"id":"makeup","name":"گریم و چهره‌پردازی","icon":"palette","roles":["طراح گریم","گریمور","دستیار گریم"]},{"id":"manager","name":"مدیر برنامه","icon":"contact-round","roles":["مدیر برنامه هنرمندان","دستیار مدیر برنامه"]},{"id":"image","name":"فیلم‌برداری و تصویر","icon":"📷"},{"id":"lighting","name":"نور و برق","icon":"💡"},{"id":"graphic","name":"گرافیک و طراحی تیتراژ","icon":"🎨"},{"id":"scene","name":"طراحی صحنه و دکور","icon":"🏛"},{"id":"animation","name":"انیمیشن","icon":"🌀"},{"id":"photo","name":"عکاسی","icon":"📸"},{"id":"movement","name":"حرکت و بدلکاری","icon":"🤸"},{"id":"theater","name":"تئاتر و اجرای زنده","icon":"🎭"},{"id":"event","name":"اجرا و رویداد","icon":"🎤"},{"id":"tv","name":"تلویزیون و پخش زنده","icon":"📺"},{"id":"translation","name":"ترجمه و زبان","icon":"🌐"},{"id":"critic","name":"نقد و تحلیل سینما","icon":"📝"},{"id":"support","name":"پشتیبانی تولید","icon":"🧰"},{"id":"puppet","name":"عوامل نمایش عروسکی","icon":"🪆"},{"id":"theater_crew","name":"عوامل تئاتر","icon":"🎪"},{"id":"festival_org","name":"برگزار کننده جشنواره و رویداد","icon":"🏆"},{"id":"festival_submit","name":"ارسال کننده فیلم به جشنواره","icon":"📤"},{"id":"talent_agent","name":"ایجنت یا مدیر برنامه","icon":"🤝"}],"PLAN_DATA":[{"key":"free","name":"رایگان","icon":"user-round","desc":"برای شروع و دیده شدن در کست‌یار","price":0,"feats":[["ثبت ۱ تخصص",1],["۵ عکس برای نمونه‌کار",1],["نمایش پروفایل تخصصی در سایت",1],["دریافت دعوت به فراخوان",1],["شرکت در فراخوان‌ها",0],["ایجاد و معرفی گروه هنری",0],["ثبت پروژه و فراخوان",0],["دعوت دستی پروفایل‌ها به فراخوان",0]],"old":0},{"key":"silver","name":"نقره‌ای","icon":"medal","desc":"برای هنرمندانی که دنبال فرصت همکاری هستند","price":1000000,"rec":true,"feats":[["همه امکانات پلن رایگان",1],["شرکت در فراخوان‌ها",1],["ایجاد گروه هنری",1],["معرفی گروه در بخش گروه‌های هنری سایت",1],["ثبت پروژه و فراخوان",0],["دعوت دستی پروفایل‌ها به فراخوان",0]],"old":1500000},{"key":"gold","name":"طلایی","icon":"crown","desc":"برای تهیه‌کنندگان، کارگردانان و برگزارکنندگان","price":2000000,"feats":[["همه امکانات پلن نقره‌ای",1],["ثبت پروژه و فراخوان",1],["دعوت دستی پروفایل‌ها از لیست عوامل به فراخوان",1],["مدیریت درخواست‌های دریافتی فراخوان",1]],"old":3000000}],"HERO_SLIDES":[{"label":"بازیگری و اجرا","icon":"drama","title":"نقش بعدی‌ات را پیدا کن","copy":"عکس و نمونهٔ اجرایت را به پروفایل اضافه کن و با پلن نقره‌ای برای فراخوان‌های بازیگری درخواست بفرست.","img":"/site/img/hero-slides/acting-900.webp","sources":"/site/img/hero-slides/acting-480.webp 480w, /site/img/hero-slides/acting-900.webp 900w","tone":"stage"},{"label":"کارگردانی و تولید","icon":"clapperboard","title":"تیم پروژه‌ات را بساز","copy":"پروژه‌هایت را معرفی کن. با پلن طلایی فراخوان بگذار و از عوامل دلخواهت مستقیم دعوت کن.","img":"/site/img/hero.webp","sources":"/site/img/hero-slides/production-560.webp 560w, /site/img/hero.webp 1600w","tone":"production"},{"label":"فیلم‌برداری، تدوین و جلوه‌های ویژه","icon":"camera","title":"به قاب بعدی فکر کن","copy":"بهترین نمونه‌کارهایت را کنار هم بگذار و با پلن نقره‌ای برای فرصت‌های پشت دوربین اقدام کن.","img":"/site/img/jobs/call-32.webp","tone":"camera"},{"label":"صداپیشگی، صدا و موسیقی","icon":"audio-lines","title":"بگذار صدایت شنیده شود","copy":"سبک و تخصصت را معرفی کن و با پلن نقره‌ای برای فراخوان‌های صدا و موسیقی درخواست بفرست.","img":"/site/img/p-composer.webp","tone":"sound"},{"label":"نویسندگی","icon":"pen-line","title":"برای قصه‌ات همکار پیدا کن","copy":"ژانرها و تجربهٔ نوشتنت را در پروفایل بیاور و با پلن نقره‌ای برای پروژه‌های نویسندگی اقدام کن.","img":"/site/img/jobs/call-18.webp","tone":"writing"},{"label":"گریم و طراحی لباس","icon":"palette","title":"به شخصیت‌ها جان بده","copy":"نمونه‌های گریم یا طراحی لباس را به گالری‌ات اضافه کن و با پلن نقره‌ای در فراخوان‌ها شرکت کن.","img":"/site/img/jobs/call-28.webp","tone":"design"}]}$settings$::jsonb);
INSERT INTO site_settings(key,data) VALUES('profile_labels',$settings${"about":"درباره","emptyBio":"معرفی ثبت نشده است.","gallery":"گالری تصاویر","generalGallery":"گالری عمومی","specialtyGallery":"گالری تخصصی","specifications":"مشخصات","generalTab":"مشخصات عمومی","languagesTab":"زبان و لهجه","skillsTab":"مهارت‌ها","interests":"زمینه‌های مورد علاقه","emptySkills":"مهارتی برای این تخصص ثبت نشده است.","credits":"سوابق کاری","awards":"جوایز و افتخارات","groups":"عضو گروه هنری","similar":"پروفایل‌های مشابه","reel":"ویدیوی معرفی (شوریل)","audio":"نمونه صدا","demoAudio":"صدای ساختگی","reelLogin":"برای تماشا وارد شوید","demoPlaying":"در حال پخش · نسخه نمایشی","demoReelSuffix":"نسخه نمایشی","weeklyViews":"این پروفایل هفته گذشته {count} بار دیده شده است","views":"بازدید ۳۰ روز","invites":"دعوت دریافتی","photos":"عکس گالری","awardsCount":"جوایز","experienced":"باتجربه","interested":"علاقمند","verified":"هویت تایید شده","available":"آماده همکاری","busy":"مشغول پروژه","emptyGallery":"تصویری در این دسته ثبت نشده است.","createTitle":"پروفایل خودتان را بسازید","createCopy":"تخصص‌ها و تصاویرتان را اضافه کنید تا در لیست هنرمندان دیده شوید.","createLabel":"ساخت پروفایل رایگان","upgradeTitle":"شما هم برگزارکننده هستید؟","upgradeCopy":"با پلن طلایی فراخوان ثبت کنید و هنرمندان را مستقیم دعوت کنید.","upgradeLabel":"ارتقا به طلایی","upgradeProfile":"ارتقای پروفایل"}$settings$::jsonb);
-- Settings are changed through an operator account, never a public client.
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='castyar_runtime') THEN
  REVOKE ALL ON site_settings FROM castyar_runtime;
  GRANT SELECT ON site_settings TO castyar_runtime;
  REVOKE UPDATE(display_name) ON profile_import_records FROM castyar_runtime;
 END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
-- Current user edits must not be replaced with archived spreadsheet values.
