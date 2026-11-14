"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { PhoneLogin } from "./phone-login";
import { useApp } from "./app-provider";
export function AuthScreen() {
  const app = useApp(),
    [mode, setMode] = useState("loading");
  useEffect(() => {
    if (app.phase !== "anonymous") return;
    let active = true;
    request<{ mode: string; allowPassword?: boolean }>("/auth/config")
      .then((value) => {
        if (active)
          setMode(
            value.mode === "phone" && value.allowPassword === false
              ? "phone"
              : "error",
          );
      })
      .catch(() => {
        if (active) setMode("error");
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
      <div className="auth-card card">
        {app.phase === "loading" ? (
          <p className="auth-loading">در حال اتصال به کست‌یار…</p>
        ) : app.phase === "error" ? (
          <>
            <h1>اتصال برقرار نشد</h1>
            <p id="connectionError">{app.connectionError}</p>
            <button
              className="btn btn-accent"
              id="retryConnection"
              onClick={() => void app.boot()}
            >
              تلاش دوباره
            </button>
          </>
        ) : mode === "phone" ? (
          <PhoneLogin />
        ) : (
          <>
            <p role="status">
              {mode === "error"
                ? "دریافت تنظیمات ورود پیامکی ممکن نشد."
                : "در حال آماده‌سازی ورود…"}
            </p>
            {mode === "error" && (
              <button className="btn" onClick={() => window.location.reload()}>
                تلاش دوباره
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
