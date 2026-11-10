"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { GroupPicker, TypeFields, TypePicker } from "./catalog-fields";
import { DEFAULT_AVATAR, fa } from "@/lib/content";
import { emptyCatalogProfile } from "@/lib/catalog";
/** Profile type, its fields and the specialty group from the catalog API. */
function CatalogSections() {
  const app = useApp(),
    catalog = app.catalog,
    value = app.profile.catalog || emptyCatalogProfile();
  if (!catalog) return null;
  const type = catalog.types.find((t) => t.id === value.typeId);
  return (
    <>
      <section
        className="p-section"
        style={{ "--i": 1 } as CSSProperties}
        data-catalog="type"
      >
        <div className="sec-head">
          <span className="s-ico">
            <Icon name="id-card" />
          </span>
          <div>
            <h2>نوع پروفایل و زیرمجموعه</h2>
          </div>
        </div>
        <div className="appearance-grid">
          <TypePicker
            catalog={catalog}
            value={value}
            onChange={app.editCatalog}
            idPrefix="profile"
          />
        </div>
      </section>
      {type && (
        <section
          className="p-section"
          style={{ "--i": 2 } as CSSProperties}
          data-catalog="fields"
        >
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="user-round" />
            </span>
            <div>
              <h2>اطلاعات پروفایل {type.name}</h2>
            </div>
          </div>
          <div className="appearance-grid">
            <TypeFields
              catalog={catalog}
              value={value}
              onChange={app.editCatalog}
              onBusy={app.trackUpload}
              idPrefix="profile"
              empty={
                <span className="fmt-note">
                  <Icon name="info" />
                  برای این نوع پروفایل فیلد دیگری تعریف نشده است.
                </span>
              }
            />
          </div>
        </section>
      )}
      <section
        className="p-section"
        style={{ "--i": 3 } as CSSProperties}
        data-catalog="group"
      >
        <div className="sec-head">
          <span className="s-ico">
            <Icon name="sparkles" />
          </span>
          <div>
            <h2>گروه تخصصی</h2>
          </div>
        </div>
        <div className="appearance-grid">
          <GroupPicker
            catalog={catalog}
            value={value}
            onChange={app.editCatalog}
            idPrefix="profile"
          />
        </div>
      </section>
    </>
  );
}
function Photos({ kind }: { kind: "gallery" | "awards" }) {
  const app = useApp(),
    items = app.profile[kind],
    [errors, setErrors] = useState<string[]>([]),
    [drag, setDrag] = useState(false),
    limit = kind === "gallery" && app.me?.plan === "free" ? 5 : 20;
  useEffect(() => {
    if (!errors.length) return;
    const timer = setTimeout(() => setErrors([]), 6000);
    return () => clearTimeout(timer);
  }, [errors]);
  const add = (files: File[]) => setErrors(app.addPhotos(kind, files));
  return (
    <section
      className="p-section"
      style={{ "--i": kind === "awards" ? 6 : 7 } as CSSProperties}
      data-up={kind}
    >
      <div className="sec-head">
        <span className="s-ico">
          <Icon name={kind === "awards" ? "trophy" : "images"} />
        </span>
        <div>
          <h2>{kind === "awards" ? "افتخارات و جوایز" : "گالری عمومی"}</h2>
        </div>
        <span
          className={`count${items.length >= limit ? " full" : ""}`}
          data-count=""
        >
          <b>{fa(items.length)}</b> از {fa(limit)}
        </span>
      </div>
      {kind === "awards" && (
        <div className="warn">
          <Icon name="shield-alert" />
          <span>
            تصاویر افتخارات و جوایز پس از بررسی و تأیید ادمین در پروفایل عمومی
            شما منتشر می‌شوند.
          </span>
        </div>
      )}
      <label
        className={`dropzone${drag ? " drag" : ""}${items.length >= limit ? " disabled" : ""}`}
        data-drop=""
        onDragEnter={(event) => {
          event.preventDefault();
          setDrag(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDrag(false);
          add([...event.dataTransfer.files]);
        }}
      >
        <span className="btn btn-file">
          <Icon name="plus" />
          انتخاب فایل
        </span>
        <small>
          JPG یا PNG · حداکثر ۲ مگابایت برای هر تصویر · تا {fa(limit)} مورد
        </small>
        <input
          type="file"
          accept="image/jpeg,image/png"
          multiple
          hidden
          disabled={items.length >= limit}
          onChange={(event) => {
            add([...(event.target.files || [])]);
            event.target.value = "";
          }}
        />
      </label>
      <div className="up-errors" data-errors="">
        {errors.map((error, index) => (
          <div className="up-err" key={index}>
            <Icon name="circle-alert" />
            <span>{error}</span>
          </div>
        ))}
      </div>
      <div className="thumbs" data-thumbs="">
        {items.map((item) => (
          <div
            className={`thumb ${item.done ? "" : "loading"}`}
            data-id={item.id}
            key={item.id}
          >
            <img src={item.url} alt="" />
            <div className="t-load">
              <div className="t-ring">
                <svg viewBox="0 0 62 62">
                  <circle className="bg" cx="31" cy="31" r="26" />
                  <circle className="fg" cx="31" cy="31" r="26" />
                </svg>
                <span>۰٪</span>
              </div>
              <small>در حال بارگذاری…</small>
              <div className="t-bar">
                <i />
              </div>
            </div>
            <button
              className="t-del"
              data-del=""
              aria-label="حذف تصویر"
              onClick={() => app.removePhoto(kind, item.id)}
            >
              <Icon name="trash-2" />
            </button>
            <span className="t-badge">
              {item.file ? "ذخیره‌نشده" : "در انتظار بررسی"}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
export function ProfilePage() {
  const app = useApp(),
    p = app.profile;
  return (
    <div id="profilePage" className="page" inert={app.profileSaving}>
      <div className="page-head">
        <div>
          <h1>پروفایل عمومی</h1>
        </div>
        <span
          className={`saved-tag${!app.profileDirty && !app.profileSaving ? " on" : ""}`}
          id="savedTag"
          role="status"
          aria-live="polite"
        >
          <Icon name="check" />
          ذخیره شد
        </span>
      </div>
      <div className="card panel-box rise">
        <section className="p-section" style={{ "--i": 0 } as CSSProperties}>
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="circle-user-round" />
            </span>
            <div>
              <h2>تصویر پروفایل</h2>
            </div>
          </div>
          <div className="av-row">
            <img
              id="avBig"
              className="av-big"
              alt="تصویر پروفایل فعلی"
              src={app.avatar}
            />
            <div className="av-info">
              <div className="btns">
                <button
                  className="btn btn-accent"
                  id="avUp"
                  onClick={() =>
                    document.getElementById("avatarInput")?.click()
                  }
                >
                  <Icon name="upload" />
                  بارگذاری تصویر
                </button>
                <button
                  className="btn btn-danger-ghost btn-icon"
                  id="avDel"
                  aria-label="حذف تصویر"
                  title="حذف تصویر"
                  disabled={app.avatar === DEFAULT_AVATAR}
                  onClick={app.removeAvatar}
                >
                  <Icon name="trash-2" />
                </button>
              </div>
              <span className="fmt-note">
                <Icon name="info" />
                فرمت JPG یا PNG، حداکثر ۲ مگابایت. تصویر به‌صورت مربع برش داده
                می‌شود؛ برای ثبت نهایی «ذخیره تغییرات» را بزنید.
              </span>
            </div>
          </div>
        </section>
        <CatalogSections />
        <section className="p-section" style={{ "--i": 4 } as CSSProperties}>
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="notebook-pen" />
            </span>
            <div>
              <h2>بیوگرافی</h2>
            </div>
          </div>
          <form
            className="profile-text-form"
            id="biographyForm"
            onSubmit={(event) => event.preventDefault()}
          >
            <div className="field">
              <label htmlFor="biography">درباره خودتان بنویسید.</label>
              <textarea
                className="textarea"
                id="biography"
                data-testid="input-biography"
                rows={5}
                placeholder="خودتان، مسیر هنری و تجربه‌هایتان را معرفی کنید…"
                value={p.biography}
                onChange={(event) =>
                  app.editProfile({
                    biography: event.target.value,
                    profileSaved: { ...p.profileSaved, biography: false },
                  })
                }
              />
            </div>
            <div className="profile-form-actions" hidden>
              <button
                type="submit"
                className="btn btn-accent"
                data-testid="save-biography"
                aria-label="ثبت بیوگرافی"
              >
                <Icon name="check" />
                <span data-save-label="">
                  {p.profileSaved.biography ? "ثبت شد" : "ثبت"}
                </span>
              </button>
            </div>
          </form>
        </section>
        <Photos kind="awards" />
        <Photos kind="gallery" />
      </div>
      <div className="profile-save-bar">
        <p id="profileSaveHint" role="status" aria-live="polite">
          {app.profileSaving
            ? "در حال ذخیره اطلاعات و تصاویر…"
            : app.catalogUploads
              ? "در حال بارگذاری فایل‌ها…"
              : app.profileDirty
                ? "تغییرات هنوز ذخیره نشده‌اند."
                : "اطلاعات ذخیره شده است."}
        </p>
        <button
          type="button"
          className="btn btn-accent"
          id="saveProfile"
          data-testid="save-public-profile"
          disabled={
            app.profileSaving || !app.profileDirty || app.catalogUploads > 0
          }
          onClick={() => void app.saveProfile()}
        >
          {app.profileSaving ? (
            <>
              <span className="spin" />
              در حال ذخیره…
            </>
          ) : (
            <>
              <Icon name="save" />
              ذخیره تغییرات
            </>
          )}
        </button>
      </div>
    </div>
  );
}
