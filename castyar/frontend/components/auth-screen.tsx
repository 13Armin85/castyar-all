"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { PhoneLogin } from "./phone-login";
import { useApp } from "./app-provider";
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
              ? "برای ساخت حساب، ایمیل و رمز عبور خود را وارد کنید."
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
              {register ? "ثبت‌نام" : "ورود"}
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
