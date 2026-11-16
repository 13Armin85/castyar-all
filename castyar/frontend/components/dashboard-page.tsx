"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { ExpiredBanner } from "./expired-banner";
import { request } from "@/lib/api";
import { PLANS, fa, DEFAULT_AVATAR } from "@/lib/content";
export function DashboardPage() {
  const app = useApp(),
    plan = app.me?.plan || "free",
    expired = plan === "expired",
    free = plan === "free",
    gold = plan === "gold",
    silver = plan === "silver";
  const [stats, setStats] = useState<{
    invitations: number;
    applications: number;
    received: number;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (app.phase !== "ready") return;
    let active = true;
    request<{ invitations: number; applications: number; received: number }>(
      "/dashboard",
    )
      .then((data) => {
        if (active) setStats(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [app.phase]);
  const lead = expired
    ? "اعتبار پلن شما به پایان رسیده است. تخصص‌های اضافه، گروه هنری و پروژه‌های شما تا زمان تمدید غیرفعال هستند."
    : free
      ? "پروفایل خود را کامل کنید تا برگزارکنندگان راحت‌تر شما را پیدا کنند و به فراخوان‌ها دعوت کنند."
      : silver
        ? "فراخوان‌های مناسب خود را پیدا کنید، درخواست بفرستید و گروه هنری‌تان را معرفی کنید."
        : "پروژه‌ها و فراخوان‌های خود را مدیریت کنید و عوامل مناسب را مستقیم دعوت کنید.";
  const actions = gold
    ? [
        ["/calls/new", "megaphone", "فراخوان جدید"],
        ["/projects", "clapperboard", "پروژه‌های من"],
        ["/jobs", "briefcase-business", "فرصت‌های شغلی"],
      ]
    : silver
      ? [
          ["/jobs", "search", "فرصت‌های مناسب من"],
          ["/groups", "users-round", "گروه هنری من"],
        ]
      : expired
        ? [
            ["/plans", "refresh-cw", "تمدید پلن"],
            ["/my-jobs", "mail", "دعوت‌های من"],
          ]
        : [
            ["/skills", "sparkles", "ثبت تخصص یا علاقمندی"],
            ["/plans", "crown", "مشاهده پلن‌ها"],
          ];
  const checks: [
    [string, boolean, string, string],
    [string, boolean, string, string],
    [string, boolean, string, string],
    [string, boolean, string, string],
    [string, boolean, string, string],
  ] = [
    ["تصویر پروفایل", app.avatar !== DEFAULT_AVATAR, "/profile", "image-up"],
    ["احراز هویت با کد ملی", !!app.me?.nidOk, "/account", "fingerprint"],
    ["بیوگرافی", !!app.profile.biography.trim(), "/profile", "text"],
    ["گالری تصاویر", !!app.profile.gallery.length, "/profile", "images"],
    ["ثبت حداقل ۱ تخصص", !!app.specialties.length, "/skills", "sparkles"],
  ];
  const pct = Math.round(
    (checks.filter((c) => c[1]).length / checks.length) * 100,
  );
  const days = app.me?.planRemainingDays ?? null;
  const remainingPercent = Math.max(
    0,
    Math.min(100, ((days ?? 0) / 365) * 100),
  );
  const stat = (
    icon: string,
    label: string,
    value: string,
    hint: string,
    href: string,
    locked = false,
  ) => (
    <Link className={`card dash-stat${locked ? " is-locked" : ""}`} href={href}>
      <Icon name={icon} />
      <span>{label}</span>
      <b>{value}</b>
      <small>{hint}</small>
    </Link>
  );
  return (
    <div className="page dash">
      <ExpiredBanner extra="برای فعال‌سازی دوباره امکانات، پلن خود را تمدید کنید. اطلاعات قبلی شما حذف نشده است." />
      <div className="dash-top">
        <section className="card dash-hero rise">
          <div className="eyebrow">
            <Icon name="layout-grid" />
            داشبورد
          </div>
          <h1>سلام {app.account.first || "هنرمند"}، خوش آمدید</h1>
          <p>{lead}</p>
          <div className="dash-actions">
            {actions.map(([href, icon, text], i) => (
              <Link
                key={href}
                href={href}
                className={`btn ${i === 0 ? "btn-accent" : ""}`}
              >
                <Icon name={icon} />
                {text}
              </Link>
            ))}
          </div>
        </section>
        <section className={`card dash-plan dash-plan-${plan} rise`}>
          <div className="dash-plan-head">
            <span className={`plan-tag plan-${plan}`}>{PLANS[plan]}</span>
            <Icon
              name={
                gold
                  ? "crown"
                  : silver
                    ? "medal"
                    : expired
                      ? "clock-alert"
                      : "user-round"
              }
            />
          </div>
          <p>
            {free
              ? "۱ تخصص · ۵ عکس · دریافت دعوت"
              : expired
                ? "اعتبار اشتراک به پایان رسیده است"
                : days === null
                  ? "اشتراک فعال"
                  : `${fa(days)} روز از اعتبار باقی‌مانده`}
          </p>
          {days !== null && (silver || gold || expired) && (
            <div
              className="dash-bar"
              role="progressbar"
              aria-label="اعتبار باقی‌مانده اشتراک"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={remainingPercent}
              aria-valuetext={`${fa(days)} روز باقی‌مانده`}
            >
              <i style={{ width: `${remainingPercent}%` }} />
            </div>
          )}
          <Link href="/plans" className="btn btn-accent btn-sm">
            {expired
              ? "تمدید پلن"
              : gold
                ? "مدیریت پلن"
                : silver
                  ? "ارتقا به طلایی"
                  : "ارتقای پلن"}
            <Icon name="arrow-up-left" />
          </Link>
        </section>
      </div>
      <div className="dash-stats rise">
        {stat(
          "eye",
          "تکمیل پروفایل",
          fa(pct) + "٪",
          "اطلاعات حساب و پروفایل",
          "/profile",
        )}
        {stat(
          "sparkles",
          "تخصص‌ها",
          fa(
            expired
              ? Math.min(1, app.specialties.length)
              : app.specialties.length,
          ) + (free || expired ? " از ۱" : ""),
          expired && app.specialties.length > 1
            ? `${fa(app.specialties.length - 1)} تخصص قفل شده`
            : "تخصص‌های ثبت‌شده",
          "/skills",
        )}
        {stat(
          "mail",
          "دعوت‌های دریافتی",
          stats ? fa(stats.invitations) : "—",
          "دعوت مستقیم برگزارکنندگان",
          "/my-jobs",
        )}
        {gold
          ? stat(
              "inbox",
              "درخواست‌های دریافتی",
              stats ? fa(stats.received || 0) : "—",
              "پیگیری درخواست‌های فراخوان‌ها",
              "/calls",
            )
          : stat(
              "send",
              "درخواست‌های ارسالی",
              free || expired ? "—" : stats ? fa(stats.applications) : "—",
              free
                ? "ویژه پلن نقره‌ای و طلایی"
                : expired
                  ? "تا تمدید پلن غیرفعال"
                  : "پیگیری در فرصت‌های من",
              free || expired ? "/plans" : "/my-jobs",
              free || expired,
            )}
      </div>
      {failed && <p role="status">دریافت آمار ممکن نشد؛ صفحه را تازه کنید.</p>}
    </div>
  );
}
