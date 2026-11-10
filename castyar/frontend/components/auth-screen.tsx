"use client";
import { useState } from "react";
import { useApp } from "./app-provider";
export function AuthScreen() {
  const app = useApp(),
    [register, setRegister] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [profileType, setProfileType] = useState(1);
  return (
    <section
      className="auth-screen"
      id="authScreen"
      hidden={app.phase === "ready"}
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
      ) : (
        <div className="auth-card card">
          <h1>{register ? "ساخت حساب کست‌یار" : "ورود به کست‌یار"}</h1>
          <p>برای تکمیل پروفایل هنری خود وارد شوید.</p>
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
            {register && (
              <label>
                نوع پروفایل
                <select
                  name="profileTypeId"
                  id="registerProfileType"
                  className="select"
                  value={profileType}
                  onChange={(e) => setProfileType(Number(e.target.value))}
                  required
                  disabled={!app.catalog}
                >
                  {app.catalog?.profileTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <span className="auth-profile-description">
                  {app.catalog?.profileTypes.find((t) => t.id === profileType)
                    ?.description ||
                    "پس از ساخت حساب، اطلاعات تخصصی پروفایل را تکمیل کنید."}
                </span>
              </label>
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
            <button
              className="btn btn-accent"
              type="submit"
              disabled={busy || (register && !app.catalog)}
            >
              {register ? "ساخت حساب" : "ورود"}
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
        </div>
      )}
    </section>
  );
}
