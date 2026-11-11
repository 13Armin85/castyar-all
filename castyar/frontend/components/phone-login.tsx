"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { fa, toEn } from "@/lib/content";
import { useApp } from "./app-provider";

interface Challenge {
  expiresAt: string;
  resendAfterSeconds: number;
}
export function PhoneLogin({ link = false }: { link?: boolean }) {
  const app = useApp();
  const [register, setRegister] = useState(false),
    [phone, setPhone] = useState(""),
    [first, setFirst] = useState(""),
    [last, setLast] = useState(""),
    [code, setCode] = useState(""),
    [challenge, setChallenge] = useState<Challenge | null>(null),
    [resendAt, setResendAt] = useState(0),
    [now, setNow] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remaining = challenge
    ? Math.max(0, Math.ceil((Date.parse(challenge.expiresAt) - now) / 1000))
    : 0;
  const cooldown = Math.max(0, Math.ceil((resendAt - now) / 1000));
  async function start() {
    setBusy(true);
    setError("");
    try {
      const next = await request<Challenge>(
        link ? "/auth/phone/link/start" : "/auth/phone/start",
        {
          method: "POST",
          timeout: 15000,
          body: {
            phone: toEn(phone.trim()),
            purpose: link ? "link" : register ? "registration" : "login",
            first,
            last,
          },
        },
      );
      const time = Date.now();
      setNow(time);
      setResendAt(time + next.resendAfterSeconds * 1000);
      setChallenge(next);
      setCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "دریافت کد ممکن نشد.");
    } finally {
      setBusy(false);
    }
  }
  async function verify() {
    if (!remaining) return;
    setBusy(true);
    setError("");
    try {
      const result = await request<{ registered: boolean }>(
        "/auth/phone/verify",
        { method: "POST", timeout: 15000, body: { code: toEn(code.trim()) } },
      );
      await app.completePhoneSignIn(result.registered);
    } catch (err) {
      setError(err instanceof Error ? err.message : "بررسی کد ممکن نشد.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1>
        {link
          ? "تأیید شماره موبایل حساب"
          : challenge
            ? "تأیید شماره موبایل"
            : register
              ? "ساخت حساب کست‌یار"
              : "ورود به کست‌یار"}
      </h1>
      <p>
        {challenge ? (
          <>
            اگر شماره برای این مرحله معتبر باشد، کد به <b dir="ltr">{phone}</b>{" "}
            پیامک می‌شود. آخرین کد دریافتی را وارد کنید.
          </>
        ) : link ? (
          "شمارهٔ خود را تأیید کنید تا دفعات بعد با پیامک وارد همین حساب شوید. اطلاعات فعلی شما حفظ می‌شود."
        ) : (
          "با شماره موبایل و کد یک‌بارمصرف وارد شوید."
        )}
      </p>
      <form
        id="phoneAuthForm"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void (challenge ? verify() : start());
        }}
        aria-busy={busy}
      >
        {!challenge ? (
          <>
            {register && (
              <>
                <label htmlFor="phoneFirst">نام</label>
                <input
                  id="phoneFirst"
                  className="input"
                  value={first}
                  onChange={(e) => setFirst(e.target.value)}
                  required
                  maxLength={80}
                  autoComplete="given-name"
                  disabled={busy}
                />
                <label htmlFor="phoneLast">نام خانوادگی</label>
                <input
                  id="phoneLast"
                  className="input"
                  value={last}
                  onChange={(e) => setLast(e.target.value)}
                  required
                  maxLength={80}
                  autoComplete="family-name"
                  disabled={busy}
                />
              </>
            )}
            <label htmlFor="authPhone">شماره موبایل</label>
            <input
              id="authPhone"
              className="input"
              type="tel"
              dir="ltr"
              inputMode="tel"
              autoComplete="tel"
              placeholder="09123456789"
              maxLength={16}
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={busy}
            />
          </>
        ) : (
          <>
            <label htmlFor="authOTP">کد تأیید پنج‌رقمی</label>
            <input
              id="authOTP"
              className="input"
              type="text"
              inputMode="numeric"
              dir="ltr"
              autoComplete="one-time-code"
              maxLength={5}
              pattern="[0-9۰-۹٠-٩]{5}"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={busy || !remaining}
              aria-describedby="otpExpiry"
              autoFocus
            />
            <p id="otpExpiry" role="status">
              {remaining
                ? `اعتبار کد: ${fa(remaining)} ثانیه`
                : "کد منقضی شده است؛ کد جدید بگیرید."}
            </p>
          </>
        )}
        <span className="auth-error" role="alert">
          {error}
        </span>
        <button
          className="btn btn-accent"
          type="submit"
          disabled={
            busy ||
            (!!challenge && (!remaining || code.length !== 5)) ||
            (!challenge && cooldown > 0)
          }
        >
          {busy
            ? "در حال بررسی…"
            : challenge
              ? "تأیید و ورود"
              : "دریافت کد پیامکی"}
        </button>
      </form>
      {challenge && (
        <>
          <button
            className="auth-switch"
            disabled={busy || cooldown > 0}
            onClick={() => void start()}
          >
            {cooldown
              ? `ارسال دوباره پس از ${fa(cooldown)} ثانیه`
              : "ارسال دوباره کد"}
          </button>
          <button
            className="auth-switch"
            disabled={busy}
            onClick={() => {
              setChallenge(null);
              setCode("");
              setError("");
            }}
          >
            اصلاح شماره موبایل
          </button>
        </>
      )}
      {!challenge && !link && (
        <button
          className="auth-switch"
          disabled={busy}
          onClick={() => {
            setRegister(!register);
            setError("");
          }}
        >
          {register ? "حساب دارم؛ ورود" : "حساب ندارم؛ ثبت‌نام"}
        </button>
      )}
    </>
  );
}
