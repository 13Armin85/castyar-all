"use client";
import { CenteredSelect } from "./centered-select";
import {
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type InputHTMLAttributes,
} from "react";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { PROVINCES, toEn } from "@/lib/content";
import { longDate } from "@/lib/calendar";
import { request } from "@/lib/api";
import { AccountPhoneAccess } from "./account-phone-access";
import { AccountHandle } from "./account-handle";

function AccountField({
  name,
  label,
  ...props
}: {
  name: "first" | "last" | "email";
  label: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>) {
  const app = useApp();
  return (
    <div className="field">
      <label htmlFor={"acc-" + name}>{label}</label>
      <input
        className="input"
        id={"acc-" + name}
        data-acc={name}
        value={app.account[name]}
        onChange={(event) => app.editAccount({ [name]: event.target.value })}
        {...props}
      />
    </div>
  );
}
export function AccountPage() {
  const app = useApp(),
    a = app.account,
    root = useRef<HTMLDivElement>(null),
    [nidError, setNidError] = useState(""),
    [checking, setChecking] = useState(false);
  const save = () => {
    for (const field of ["first", "last"] as const)
      if (!a[field].trim()) {
        root.current?.querySelector<HTMLInputElement>("#acc-" + field)?.focus();
        app.toast(
          "نام و نام خانوادگی نمی‌تواند خالی باشد",
          "circle-alert",
          true,
        );
        return;
      }
    for (const input of root.current?.querySelectorAll<HTMLInputElement>(
      "input[data-acc]",
    ) || [])
      if (!input.reportValidity()) return;
    if (app.nid && !/^\d{10}$/.test(toEn(app.nid))) {
      setNidError("کد ملی باید دقیقاً ۱۰ رقم باشد.");
      root.current?.querySelector<HTMLInputElement>("#nidInput")?.focus();
      return;
    }
    void app.saveAccount();
  };
  const check = async () => {
    const value = toEn(app.nid);
    if (!/^\d{10}$/.test(value)) {
      setNidError("کد ملی باید دقیقاً ۱۰ رقم باشد.");
      return;
    }
    if (app.accountDirty) {
      app.toast(
        "ابتدا تغییرات حساب کاربری را ذخیره کنید.",
        "circle-alert",
        true,
      );
      return;
    }
    setChecking(true);
    try {
      const result = await request<{ nidOk: boolean }>("/me/identity", {
        method: "POST",
        body: { nid: value },
      });
      if (result.nidOk === true) {
        app.confirmIdentity();
        app.toast(
          "کد ملی با شماره موبایل شما مطابقت دارد و تأیید شد.",
          "shield-check",
        );
      }
    } catch (error) {
      app.report(error);
    } finally {
      setChecking(false);
    }
  };
  const cleanInstagram = (raw: string) => {
    let value = raw.trim();
    const match = value.match(/instagram\.com\/([^/?#\s]+)/i);
    if (match) value = match[1];
    return value
      .replace(/^@+/, "")
      .replace(/[^A-Za-z0-9._]/g, "")
      .slice(0, 30);
  };
  const sectionStyle = (i: number) => ({ "--i": i }) as CSSProperties;
  return (
    <div id="accountPage" className="page" ref={root} inert={app.accountSaving}>
      <div className="page-head">
        <div>
          <h1>حساب کاربری</h1>
        </div>
        <span
          className={`saved-tag${!app.accountDirty && !app.accountSaving ? " on" : ""}`}
          id="savedTag"
          role="status"
          aria-live="polite"
        >
          <Icon name="check" />
          ذخیره شد
        </span>
      </div>
      <div className="card panel-box rise">
        <AccountPhoneAccess />
        <AccountHandle />
        <section className="p-section" style={sectionStyle(0)}>
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="user-round" />
            </span>
            <div>
              <h2>اطلاعات شخصی</h2>
            </div>
          </div>
          <div className="form acc-form">
            <div className="acc-row">
              <AccountField
                name="first"
                label={
                  <>
                    نام <em>*</em>
                  </>
                }
                autoComplete="given-name"
              />
              <AccountField
                name="last"
                label={
                  <>
                    نام خانوادگی <em>*</em>
                  </>
                }
                autoComplete="family-name"
              />
              <div className="field">
                <label>جنسیت</label>
                <div
                  className={`g-toggle ${a.gender === "female" ? "is-female" : ""}`}
                  role="radiogroup"
                  id="genderSeg"
                >
                  <span className="g-thumb" aria-hidden="true" />
                  {[
                    ["male", "مرد"],
                    ["female", "زن"],
                  ].map(([gender, label]) => (
                    <button
                      key={gender}
                      type="button"
                      role="radio"
                      aria-checked={a.gender === gender}
                      data-g={gender}
                      className={a.gender === gender ? "on" : ""}
                      onClick={() => app.editAccount({ gender })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="acc-row">
              <div className="field">
                <label htmlFor="birthBtn">تاریخ تولد</label>
                <button
                  type="button"
                  className="input date-input"
                  id="birthBtn"
                  aria-haspopup="dialog"
                  onClick={() => app.setCalendarOpen(true)}
                >
                  <span id="birthText" className={a.birth ? "" : "ph"}>
                    {a.birth ? longDate(a.birth) : "انتخاب تاریخ تولد"}
                  </span>
                  <Icon name="calendar-days" />
                </button>
              </div>
              <div className="field">
                <label htmlFor="acc-province">استان</label>
                <span className="sel-wrap">
                  <CenteredSelect
                    className="select"
                    id="acc-province"
                    value={a.province}
                    onChange={(event) =>
                      app.editAccount({
                        province: event.target.value,
                        city: PROVINCES[event.target.value]?.[0] || "",
                      })
                    }
                  >
                    <option value="" disabled>
                      انتخاب استان
                    </option>
                    {Object.keys(PROVINCES).map((province) => (
                      <option key={province}>{province}</option>
                    ))}
                  </CenteredSelect>
                  <Icon name="chevron-down" />
                </span>
              </div>
              <div className="field">
                <label htmlFor="acc-city">شهر</label>
                <span className="sel-wrap">
                  <CenteredSelect
                    className="select"
                    id="acc-city"
                    disabled={!a.province}
                    value={a.city}
                    onChange={(event) =>
                      app.editAccount({ city: event.target.value })
                    }
                  >
                    <option value="" disabled>
                      {a.province ? "انتخاب شهر" : "ابتدا استان را انتخاب کنید"}
                    </option>
                    {(PROVINCES[a.province] || []).map((city) => (
                      <option key={city}>{city}</option>
                    ))}
                  </CenteredSelect>
                  <Icon name="chevron-down" />
                </span>
              </div>
            </div>
          </div>
        </section>
        <section className="p-section" style={sectionStyle(1)}>
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="phone" />
            </span>
            <div>
              <h2>اطلاعات تماس</h2>
            </div>
          </div>
          <div className="form acc-form acc-contact">
            <div className="field">
              <label htmlFor="acc-mobile">شماره موبایل</label>
              <div className="locked-input">
                <input
                  className="input"
                  id="acc-mobile"
                  dir="ltr"
                  value={app.me?.loginPhone || ""}
                  placeholder="ثبت نشده"
                  readOnly
                  aria-readonly="true"
                  tabIndex={-1}
                />
                <Icon name="lock" />
              </div>
              <span className="hint">
                {app.me?.loginPhone
                  ? "این شماره با پیامک تأیید شده و برای ورود به حساب استفاده می‌شود."
                  : "شماره موبایل تأییدشده‌ای برای این حساب ثبت نشده است."}
              </span>
            </div>
            <AccountField
              name="email"
              label="ایمیل"
              dir="ltr"
              type="email"
              placeholder="name@example.com"
              autoComplete="email"
            />
          </div>
        </section>
        <section className="p-section" style={sectionStyle(2)}>
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="fingerprint" />
            </span>
            <div>
              <h2>احراز هویت</h2>
            </div>
            <span className="id-state" id="idState">
              <Icon name={app.me?.nidOk ? "shield-check" : "shield-question"} />
              {app.me?.nidOk ? "تأیید شده" : "تأیید نشده"}
            </span>
          </div>
          <div
            className={`nid-field${nidError ? " invalid" : ""}`}
            id="nidField"
          >
            <label htmlFor="nidInput">
              کد ملی <em>*</em>
            </label>
            <div className="other-row">
              <div className="nid-wrap">
                <input
                  className="input"
                  id="nidInput"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="۰۰۱۲۳۴۵۶۷۸"
                  value={app.nid}
                  onChange={(event) => {
                    app.editNid(event.target.value);
                    setNidError("");
                  }}
                  readOnly={checking}
                  autoComplete="off"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void check();
                    }
                  }}
                />
                <Icon name="lock" />
              </div>
              <button
                type="button"
                className="btn btn-accent"
                id="nidBtn"
                disabled={checking || app.me?.nidOk}
                onClick={() => void check()}
              >
                {checking ? (
                  <>
                    <span className="spin" />
                    در حال استعلام…
                  </>
                ) : (
                  <>
                    <Icon name="search-check" />
                    استعلام
                  </>
                )}
              </button>
            </div>
            <span className="field-err">
              <Icon name="circle-alert" />
              <span id="nidErr">{nidError || "کد ملی باید ۱۰ رقم باشد."}</span>
            </span>
            <span className="hint nid-hint">
              کد ملی با مالک شماره موبایل ورود شما از طریق سرویس شاهکار تطبیق
              داده می‌شود.
            </span>
          </div>
        </section>
        <section className="p-section" style={sectionStyle(3)}>
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="link" />
            </span>
            <div>
              <h2>لینک‌ها</h2>
            </div>
          </div>
          <div className="form acc-form acc-links">
            <div className="field">
              <label htmlFor="acc-instagram">آیدی اینستاگرام</label>
              <div className="pre-input">
                <span className="pre ig">@</span>
                <input
                  className="input"
                  id="acc-instagram"
                  data-acc="instagram"
                  dir="ltr"
                  maxLength={30}
                  placeholder="username"
                  value={a.instagram}
                  autoComplete="off"
                  onChange={(event) =>
                    app.editAccount({
                      instagram: cleanInstagram(event.target.value),
                    })
                  }
                  onPaste={(event) => {
                    event.preventDefault();
                    app.editAccount({
                      instagram: cleanInstagram(
                        event.clipboardData.getData("text"),
                      ),
                    });
                  }}
                />
              </div>
              <span className="hint">فقط آیدی، بدون @ و بدون لینک.</span>
            </div>
            <div className="field">
              <label htmlFor="acc-imdb">IMDb</label>
              <div className="pre-input">
                <span className="pre imdb">IMDb</span>
                <input
                  className="input"
                  id="acc-imdb"
                  data-acc="imdb"
                  dir="ltr"
                  placeholder="imdb.com/name/nm0000000"
                  value={a.imdb}
                  onChange={(event) =>
                    app.editAccount({ imdb: event.target.value })
                  }
                />
              </div>
            </div>
          </div>
        </section>
      </div>
      <div className="profile-save-bar">
        <p id="accountSaveHint" role="status" aria-live="polite">
          {app.accountSaving
            ? "در حال ذخیره اطلاعات حساب…"
            : app.accountDirty
              ? "تغییرات هنوز ذخیره نشده‌اند."
              : "اطلاعات ذخیره شده است."}
        </p>
        <button
          type="button"
          className="btn btn-accent"
          id="saveAccount"
          data-testid="save-account"
          disabled={app.accountSaving || !app.accountDirty}
          onClick={save}
        >
          {app.accountSaving ? (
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
