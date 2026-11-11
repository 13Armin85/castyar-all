"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { PhoneLogin } from "./phone-login";
import { useApp } from "./app-provider";
import { CentralSessions } from "./central-sessions";

export function AccountPhoneAccess() {
  const app = useApp();
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (app.phase !== "ready") return;
    let active = true;
    request<{ mode: string }>("/auth/config")
      .then((result) => {
        if (active) setEnabled(result.mode === "phone");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [app.phase]);
  if (app.phase !== "ready") return null;
  if (app.me?.loginPhone)
    return (
      <>
        <section className="p-section">
          <h2>شماره موبایل ورود</h2>
          <p dir="ltr">{app.me.loginPhone}</p>
          <p>این شماره با پیامک تأیید شده است.</p>
        </section>
        <CentralSessions />
      </>
    );
  if (!enabled) return null;
  return (
    <section className="p-section">
      <div className="auth-card">
        <PhoneLogin link />
      </div>
    </section>
  );
}
