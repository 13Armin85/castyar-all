"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { request } from "@/lib/api";
import { useApp } from "../app-provider";
type Settings = {
  details: { name: string; entity: string; organization: string; profileType: string; specialty: string };
  profileVisible: boolean;
  groupVisible: boolean;
  shareContact: boolean;
  available: boolean;
  headline: string;
  groupBio: string;
  groupWorks: string[];
  version: number;
};
type Response = {
  settings: Settings;
  approvedSpecialties: number;
  approvedGroup: boolean;
  approvedGeneral: boolean;
};
export function PublicationSettings() {
  const app = useApp(),
    [data, setData] = useState<Response | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const load = () =>
    request<Response>("/site/publication")
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => {
    if (app.phase === "ready") void load();
  }, [app.phase]);
  const edit = (change: Partial<Settings>) => {
    setData((d) => (d ? { ...d, settings: { ...d.settings, ...change } } : d));
    setSaved(false);
  };
  return (
    <section className="card panel-box publication-settings">
      <h2>انتشار در سایت کست‌یار</h2>
      <p>
        فقط تخصص تأییدشده با انتخاب شما در فهرست عمومی نمایش داده می‌شود. خاموش
        کردن انتشار، دسترسی عمومی را می‌بندد.
      </p>
      {error && (
        <p role="alert">
          {error}
          <button className="btn" onClick={() => void load()}>
            دریافت دوباره
          </button>
        </p>
      )}
      {data && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              const result = await request<{ version: number }>(
                "/site/publication",
                { method: "PUT", body: data.settings },
              );
              edit({ version: result.version });
              setSaved(true);
            } catch (e) {
              setError(e instanceof Error ? e.message : "ذخیره انجام نشد");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            <input
              type="checkbox"
              checked={data.settings.profileVisible}
              onChange={(e) => edit({ profileVisible: e.target.checked })}
            />
            نمایش عمومی پروفایل من
          </label>
          {data.approvedSpecialties === 0 && !data.approvedGeneral && (
            <p>
              تخصص تأییدشده ندارید؛ پروفایل تا تأیید تخصص در سایت نمایش داده
              نمی‌شود.
            </p>
          )}
          <h3>مشخصات عمومی پروفایل</h3>
          <p>نام و مشخصات این بخش در صفحه عمومی شما نمایش داده می‌شود.</p>
          {([['name','نام نمایشی',200],['organization','سازمان / گروه',256],['profileType','نوع پروفایل',200],['specialty','تخصص ثبت‌شده',4000]] as const).map(([key,label,max]) => <label className="public-detail-field" key={key} htmlFor={'public-'+key}>{label}
            {key==='specialty'?<textarea className="textarea" id={'public-'+key} maxLength={max} rows={3} value={data.settings.details?.[key] || ''} onChange={e=>edit({details:{...data.settings.details,[key]:e.target.value}})} />:<input className="input" id={'public-'+key} maxLength={max} value={data.settings.details?.[key] || ''} onChange={e=>edit({details:{...data.settings.details,[key]:e.target.value}})} />}
          </label>)}
          <label className="public-detail-field" htmlFor="public-entity">نوع حساب عمومی
            <select className="input" id="public-entity" value={data.settings.details?.entity || ''} onChange={e=>edit({details:{...data.settings.details,entity:e.target.value}})}>
              <option value="">انتخاب نشده</option><option value="شخص">شخص</option><option value="سازمان">سازمان</option>
            </select>
          </label>
          <label htmlFor="public-headline">معرفی کوتاه</label>
          <input
            className="input"
            id="public-headline"
            maxLength={160}
            value={data.settings.headline}
            onChange={(e) => edit({ headline: e.target.value })}
          />
          <label>
            <input
              type="checkbox"
              checked={data.settings.available}
              onChange={(e) => edit({ available: e.target.checked })}
            />
            آماده همکاری هستم
          </label>
          <label>
            <input
              type="checkbox"
              checked={data.settings.shareContact}
              onChange={(e) => edit({ shareContact: e.target.checked })}
            />
            اجازه نمایش شماره موبایل تأییدشده و ایمیل به برگزارکنندگان دارای پلن
            طلایی فعال
          </label>
          <p>
            کد ملی، مدارک هویتی و فایل درخواست فراخوان هرگز در پروفایل عمومی
            نمایش داده نمی‌شوند.
          </p>
          <label>
            <input
              type="checkbox"
              checked={data.settings.groupVisible}
              disabled={
                !app.entitlements.canManageGroups && !data.settings.groupVisible
              }
              onChange={(e) => edit({ groupVisible: e.target.checked })}
            />
            نمایش عمومی گروه هنری من
          </label>
          {!data.approvedGroup && (
            <p>انتشار گروه پس از تأیید گروه هنری ممکن است.</p>
          )}
          <label htmlFor="public-group-bio">درباره گروه هنری</label>
          <textarea
            className="textarea"
            id="public-group-bio"
            maxLength={3000}
            value={data.settings.groupBio}
            onChange={(e) => edit({ groupBio: e.target.value })}
          />
          <label htmlFor="public-group-works">
            سوابق اجرا؛ هر سطر یک عنوان، حداکثر ۲۰ عنوان
          </label>
          <textarea
            className="textarea"
            id="public-group-works"
            value={data.settings.groupWorks.join("\n")}
            onChange={(e) =>
              edit({ groupWorks: e.target.value.split("\n").slice(0, 20) })
            }
          />
          <button className="btn btn-accent" disabled={busy}>
            {busy ? "در حال ذخیره…" : "ذخیره تنظیمات انتشار"}
          </button>
          {saved && <span role="status">تنظیمات روی سرور ذخیره شد.</span>}
          <Link prefetch={false} className="btn" href="/talents">
            مشاهده سایت عمومی
          </Link>
        </form>
      )}
    </section>
  );
}
