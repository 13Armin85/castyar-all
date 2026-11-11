"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { PhoneLogin } from "./phone-login";
import { useApp } from "./app-provider";
import { GroupPicker, TypeFields, TypePicker } from "./catalog-fields";
import { fa } from "@/lib/content";
import {
  emptyCatalogProfile,
  normaliseCatalogProfile,
  type CatalogProfile,
} from "@/lib/catalog";
const STEPS = ["اطلاعات حساب", "نوع پروفایل", "اطلاعات پروفایل", "گروه تخصصی"];
const LEADS = [
  "",
  "نوع پروفایل و زیرمجموعه‌هایی را که شما را معرفی می‌کنند انتخاب کنید.",
  "اطلاعات پروفایل خود را تکمیل کنید؛ موارد ستاره‌دار الزامی است.",
  "گروه تخصصی، عنوان‌های شغلی و ویژگی‌های خود را انتخاب کنید.",
];
/** Signup steps after the account exists; each step is saved through the API. */
function Onboarding() {
  const app = useApp(),
    catalog = app.catalog,
    [step, setStep] = useState(1),
    [busy, setBusy] = useState(false),
    [draft, setDraft] = useState<CatalogProfile>(() => {
      const value = normaliseCatalogProfile(app.profile.catalog);
      return value.typeId ? value : emptyCatalogProfile();
    });
  if (!catalog)
    return <p className="auth-loading">در حال دریافت اطلاعات پروفایل…</p>;
  const patch = (
    update:
      | Partial<CatalogProfile>
      | ((prev: CatalogProfile) => Partial<CatalogProfile>),
  ) =>
    setDraft((prev) => {
      const next = {
        ...prev,
        ...(typeof update === "function" ? update(prev) : update),
      };
      // Prefill the actor's name from the account the first time.
      const type = catalog.types.find((t) => t.id === next.typeId);
      if (type && next.typeId !== prev.typeId)
        for (const [key, value] of [
          ["first_name", app.account.first],
          ["last_name", app.account.last],
          ["display_name", (app.account.first + " " + app.account.last).trim()],
        ])
          if (type.fields.some((f) => f.key === key) && !next.fields[key])
            next.fields = { ...next.fields, [key]: value };
      return next;
    });
  const ready = !busy && !app.catalogUploads && (step !== 1 || !!draft.typeId);
  async function next(finish = false) {
    if (!ready) return;
    setBusy(true);
    const saved = await app.saveCatalog(draft);
    setBusy(false);
    if (!saved) return;
    if (finish || step === STEPS.length - 1) {
      app.finishOnboarding();
      app.toast("ثبت‌نام و پروفایل شما ثبت شد.", "circle-check-big");
    } else setStep(step + 1);
  }
  return (
    <>
      <h1>ساخت حساب کست‌یار</h1>
      <p>
        مرحلهٔ {fa(step + 1)} از {fa(STEPS.length)}: {STEPS[step]}.{" "}
        {LEADS[step]}
      </p>
      <form
        id="onboardingForm"
        inert={busy}
        onSubmit={(event) => {
          event.preventDefault();
          void next();
        }}
      >
        {step === 1 && (
          <TypePicker
            catalog={catalog}
            value={draft}
            onChange={patch}
            idPrefix="signup"
          />
        )}
        {step === 2 && (
          <TypeFields
            catalog={catalog}
            value={draft}
            onChange={patch}
            onBusy={app.trackUpload}
            idPrefix="signup"
            empty={
              <p>برای این نوع پروفایل فیلد دیگری تعریف نشده است؛ ادامه دهید.</p>
            }
          />
        )}
        {step === 3 && (
          <GroupPicker
            catalog={catalog}
            value={draft}
            onChange={patch}
            idPrefix="signup"
          />
        )}
        <button className="btn btn-accent" type="submit" disabled={!ready}>
          {busy
            ? "در حال ذخیره…"
            : step === STEPS.length - 1
              ? "تکمیل ثبت‌نام"
              : "ادامه"}
        </button>
        {step > 1 && (
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => setStep(step - 1)}
          >
            بازگشت
          </button>
        )}
      </form>
      <button
        className="auth-switch"
        type="button"
        disabled={busy}
        onClick={() =>
          draft.typeId ? void next(true) : app.finishOnboarding()
        }
      >
        ادامه بعداً در پروفایل عمومی
      </button>
    </>
  );
}
export function AuthScreen() {
  const app = useApp(),
    [authMode, setAuthMode] = useState("loading"),
    [allowPassword, setAllowPassword] = useState(false),
    [legacyLogin, setLegacyLogin] = useState(false),
    [register, setRegister] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (app.phase !== "anonymous") return;
    let active = true;
    request<{ mode: string; allowPassword?: boolean }>("/auth/config")
      .then((value) => {
        if (active) {
          setAuthMode(value.mode);
          setAllowPassword(value.allowPassword === true);
        }
      })
      .catch(() => {
        if (active) setAuthMode("error");
      });
    return () => {
      active = false;
    };
  }, [app.phase]);
  return (
    <section
      className="auth-screen"
      id="authScreen"
      hidden={app.phase === "ready" && !app.onboarding}
    >
      {app.phase === "loading" ? (
        <div className="auth-card card">
          <p className="auth-loading">در حال اتصال به کست‌یار…</p>
        </div>
      ) : app.phase === "error" ? (
        <div className="auth-card card">
          <h1>اتصال برقرار نشد</h1>
          <p id="connectionError">{app.connectionError}</p>
          <button
            className="btn btn-accent"
            id="retryConnection"
            onClick={() => void app.boot()}
          >
            تلاش دوباره
          </button>
        </div>
      ) : app.phase === "ready" ? (
        <div className="auth-card card">
          <Onboarding />
        </div>
      ) : authMode === "phone" && !(allowPassword && legacyLogin) ? (
        <div className="auth-card card">
          <PhoneLogin />
          {allowPassword && (
            <>
              <p>تا فعال‌شدن ارسال پیامک، ورود قبلی هم در دسترس است.</p>
              <button
                className="auth-switch"
                type="button"
                onClick={() => {
                  setLegacyLogin(true);
                  setError("");
                }}
              >
                ورود با روش قبلی
              </button>
            </>
          )}
        </div>
      ) : authMode !== "password" &&
        !(authMode === "phone" && allowPassword && legacyLogin) ? (
        <div className="auth-card card">
          <p role="status">
            {authMode === "error"
              ? "دریافت تنظیمات ورود ممکن نشد."
              : "در حال آماده‌سازی ورود…"}
          </p>
          {authMode === "error" && (
            <button className="btn" onClick={() => window.location.reload()}>
              تلاش دوباره
            </button>
          )}
        </div>
      ) : (
        <div className="auth-card card">
          <h1>{register ? "ساخت حساب کست‌یار" : "ورود به کست‌یار"}</h1>
          <p>
            {register
              ? `مرحلهٔ ۱ از ${fa(STEPS.length)}: ${STEPS[0]}. پس از ساخت حساب، نوع پروفایل و اطلاعات تخصصی خود را وارد می‌کنید.`
              : "برای تکمیل پروفایل هنری خود وارد شوید."}
          </p>
          <form
            id="authForm"
            onSubmit={async (event) => {
              event.preventDefault();
              const fields = Object.fromEntries(
                new FormData(event.currentTarget),
              ) as Record<string, string>;
              setBusy(true);
              setError("");
              try {
                await app.signIn(fields, register);
              } catch (error) {
                setError(
                  error instanceof Error
                    ? error.message
                    : "انجام درخواست ممکن نشد.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            {register && (
              <>
                <label>
                  نام
                  <input
                    className="input"
                    name="first"
                    required
                    maxLength={80}
                    autoComplete="given-name"
                  />
                </label>
                <label>
                  نام خانوادگی
                  <input
                    className="input"
                    name="last"
                    required
                    maxLength={80}
                    autoComplete="family-name"
                  />
                </label>
              </>
            )}
            <label>
              ایمیل
              <input
                className="input"
                type="email"
                name="email"
                dir="ltr"
                required
                autoComplete="username"
                maxLength={254}
              />
            </label>
            <label>
              رمز عبور
              <input
                className="input"
                type="password"
                name="password"
                dir="ltr"
                required
                minLength={10}
                maxLength={72}
                autoComplete={register ? "new-password" : "current-password"}
              />
            </label>
            <span className="auth-error" id="authError" role="alert">
              {error}
            </span>
            <button className="btn btn-accent" type="submit" disabled={busy}>
              {register ? "ساخت حساب و ادامه" : "ورود"}
            </button>
          </form>
          <button
            className="auth-switch"
            id="authSwitch"
            onClick={() => {
              setRegister(!register);
              setError("");
            }}
          >
            {register ? "حساب دارم؛ ورود" : "حساب ندارم؛ ثبت‌نام"}
          </button>
          {authMode === "phone" && (
            <button
              className="auth-switch"
              type="button"
              disabled={busy}
              onClick={() => {
                setLegacyLogin(false);
                setError("");
              }}
            >
              ورود با شماره موبایل
            </button>
          )}
        </div>
      )}
    </section>
  );
}
