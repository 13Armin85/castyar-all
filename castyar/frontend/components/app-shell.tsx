"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { AuthScreen } from "./auth-screen";
import { Overlays } from "./overlays";
import { ROUTES, fa } from "@/lib/content";
import { PlanBadge } from "./plan-badge";
import { OwnedProfileSelect } from "./owned-profile-select";
import { AdminNavLink } from "./admin-console";
const nav = [
  "dashboard",
  "account",
  "plans",
  null,
  "profile",
  "skills",
  "groups",
  null,
  "jobs",
  "my-jobs",
  null,
  "projects",
  "calls",
  null,
  "history",
];
function Brand({ intro = false }: { intro?: boolean }) {
  return (
    <svg
      className={intro ? undefined : "logo"}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden={intro ? undefined : true}
    >
      <rect
        className={intro ? "im-box" : undefined}
        x="4"
        y="4"
        width="56"
        height="56"
        rx="16"
        fill={intro ? undefined : "var(--accent)"}
        stroke={intro ? "currentColor" : undefined}
        strokeWidth={intro ? 3 : undefined}
      />
      <path
        className={intro ? "im-clap" : undefined}
        d="M15 22 L49 14"
        stroke={intro ? "currentColor" : "var(--on-accent)"}
        strokeWidth={intro ? 4 : 4.5}
        strokeLinecap="round"
      />
      <circle
        className={intro ? "im-head" : undefined}
        cx="32"
        cy="34"
        r="7"
        stroke={intro ? "currentColor" : "var(--on-accent)"}
        strokeWidth={intro ? 3.5 : 4}
      />
      <path
        className={intro ? "im-body" : undefined}
        d="M18 53c3-7 8-10 14-10s11 3 14 10"
        stroke={intro ? "currentColor" : "var(--on-accent)"}
        strokeWidth={intro ? 3.5 : 4}
        strokeLinecap="round"
      />
    </svg>
  );
}
function Intro() {
  const [state, setState] = useState("in");
  useEffect(() => {
    const a = setTimeout(() => setState("done"), 1300),
      b = setTimeout(() => setState("removed"), 2400);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, []);
  return state === "removed" ? null : (
    <div
      className={`intro${state === "done" ? " done" : ""}`}
      id="intro"
      aria-hidden="true"
    >
      <div className="intro-beam" />
      <div className="intro-mark">
        <Brand intro />
        <div className="intro-word">کست‌یار</div>
      </div>
    </div>
  );
}
export function AppShell({ children }: { children: ReactNode }) {
  const app = useApp(),
    pathname = usePathname(),
    router = useRouter(),
    [collapsed, setCollapsed] = useState(false),
    [side, setSide] = useState(false),
    [dropdown, setDropdown] = useState<"user" | "notif" | null>(null),
    top = useRef<HTMLDivElement>(null);
  const plan = app.me?.plan || "free",
    expired = plan === "expired",
    expiredGold = expired && app.me?.previousPlan === "gold",
    submitted = app.specialties.length > 0,
    name =
      (app.account.first + " " + app.account.last).trim() || "کاربر کست‌یار";
  const requested = pathname === "/" ? "dashboard" : pathname.split("/")[1],
    key =
      (["projects", "calls"].includes(requested) &&
        !app.entitlements.canManageProjects &&
        !expiredGold) ||
      (requested === "groups" && !app.entitlements.canManageGroups && !expired)
        ? "dashboard"
        : requested,
    current = ROUTES[key] || ROUTES.dashboard,
    title = key === "admin" ? "مدیریت سامانه" : key === "skills" && submitted ? "تخصص‌های من" : current.title;
  useEffect(() => {
    const redirect = () => {
      const hash = window.location.hash.replace(/^#\/?/, "");
      if (hash && ROUTES[hash.split("/")[0].split("?")[0]])
        router.replace("/" + hash);
      else if (window.location.hash === "#/") router.replace("/");
    };
    redirect();
    window.addEventListener("hashchange", redirect);
    return () => window.removeEventListener("hashchange", redirect);
  }, [router]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".header-menu-wrap")
      )
        return;
      if (!top.current?.contains(event.target as Node)) setDropdown(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDropdown(null);
        setSide(false);
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    document.title = title + " | کست‌یار";
  }, [title]);
  const navigate = (event: React.MouseEvent) => {
    if (app.accountSaving || app.profileSaving) {
      event.preventDefault();
      app.toast("ذخیره اطلاعات هنوز تمام نشده است.");
      return;
    }
    setSide(false);
    setDropdown(null);
  };
  return (
    <>
      <Intro />
      <div
        className={`app${collapsed ? " side-collapsed" : ""}`}
        id="app"
        inert={app.phase !== "ready"}
      >
        <aside
          className={`sidebar${side ? " open" : ""}`}
          id="sidebar"
          aria-label="منوی کاربری"
        >
          <Link
            href="/dashboard"
            className="brand brand-mini"
            aria-label="کست‌یار - داشبورد"
            onClick={navigate}
          >
            <Brand />
            <span className="brand-text">
              <b>کست‌یار</b>
              <small>پنل کاربری</small>
            </span>
          </Link>
          <button
            type="button"
            className="side-collapse"
            id="sideCollapse"
            aria-label={collapsed ? "باز کردن منو" : "جمع کردن منو"}
            title={collapsed ? "باز کردن منو" : "جمع کردن منو"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <Icon name="chevrons-right" />
          </button>
          <div className="side-profile">
            <Link
              href="/profile"
              className="sp-photo"
              aria-label="ویرایش تصویر پروفایل"
              onClick={navigate}
            >
              <img data-avatar="" src={app.avatar} alt="تصویر پروفایل" />
            </Link>
            <span className="sp-name-row">
              <b className="sp-name">{name}</b>
              <PlanBadge plan={plan} id="planTag" />
              <span className="id-badge" id="idBadge" hidden={!app.me?.nidOk}>
                هویت تایید شده
              </span>
            </span>
            <OwnedProfileSelect />
          </div>
          <nav className="nav" aria-label="منوی اصلی">
            {nav.map((item, index) =>
              item === null ? (
                <hr
                  key={"sep" + index}
                  className="nav-sep"
                  hidden={
                    index === 10 &&
                    !app.entitlements.canManageProjects &&
                    !expiredGold
                  }
                />
              ) : (
                <Link
                  key={item}
                  href={"/" + item}
                  className={[
                    key === item ? "active" : "",
                    expired && ["projects", "calls", "groups"].includes(item)
                      ? "nav-locked"
                      : "",
                    expired && item === "plans" ? "nav-alert" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  data-nav={item}
                  title={
                    item === "skills" && submitted
                      ? "تخصص‌های من"
                      : ROUTES[item].title
                  }
                  hidden={
                    (["projects", "calls"].includes(item) &&
                      !app.entitlements.canManageProjects &&
                      !expiredGold) ||
                    (item === "groups" &&
                      !app.entitlements.canManageGroups &&
                      !expired)
                  }
                  onClick={navigate}
                >
                  <Icon name={ROUTES[item].icon} />
                  <span>
                    {item === "skills" && submitted
                      ? "تخصص‌های من"
                      : ROUTES[item].title}
                  </span>
                  {item === "plans" && expired && (
                    <i
                      className="skills-nav-dot plans-nav-dot"
                      aria-hidden="true"
                    />
                  )}
                  {item === "skills" && !submitted && (
                    <>
                      <i className="skills-nav-dot" aria-hidden="true" />
                      <span className="sr-only skills-nav-note">
                        هنوز تخصصی ایجاد نشده است
                      </span>
                    </>
                  )}
                </Link>
              ),
            )}
            <AdminNavLink active={key === "admin"} onClick={navigate} />
            <button
              type="button"
              className="nav-logout"
              data-logout=""
              title="خروج از حساب کاربری"
              onClick={() => {
                setSide(false);
                app.setLogoutOpen(true);
              }}
            >
              <Icon name="log-out" />
              <span>خروج از حساب کاربری</span>
            </button>
          </nav>
        </aside>
        <div
          className={`side-scrim${side ? " open" : ""}`}
          id="sideScrim"
          onClick={() => setSide(false)}
        />
        <div className="main">
          <header className="topbar">
            <button
              className="icon-btn mobile-only"
              id="menuBtn"
              aria-label="باز کردن منو"
              onClick={() => setSide(true)}
            >
              <Icon name="menu" />
            </button>
            <div className="crumbs" id="crumbs">
              <Link href="/dashboard" onClick={navigate}>
                پنل کاربری
              </Link>
              <Icon name="chevron-right" />
              <b>{title}</b>
            </div>
            <div className="top-actions" ref={top}>
              <Link
                href="/"
                onClick={navigate}
                className="panel-home-link"
                title="صفحهٔ اصلی"
                aria-label="رفتن به صفحهٔ اصلی"
              >
                <Icon name="house" />
                <span>صفحهٔ اصلی</span>
              </Link>
              <button
                className="theme-toggle"
                id="themeBtn"
                role="switch"
                aria-checked={app.theme === "dark"}
                aria-label="حالت تاریک / روشن"
                title="تغییر حالت روشن و تاریک"
                disabled={app.themeBusy}
                aria-busy={app.themeBusy || undefined}
                onClick={() => void app.toggleTheme()}
              >
                <span className="tt-light">
                  <Icon name="sun" />
                </span>
                <span className="tt-dark">
                  <Icon name="moon" />
                </span>
              </button>
              <div
                className={`dd${dropdown === "notif" ? " open" : ""}`}
                id="notifDD"
              >
                <button
                  className="icon-btn notif-btn"
                  id="notifBtn"
                  aria-haspopup="true"
                  aria-expanded={dropdown === "notif"}
                  aria-label="اعلان‌ها"
                  onClick={() => {
                    void app.refreshNotices();
                    setDropdown(dropdown === "notif" ? null : "notif");
                  }}
                >
                  <Icon name="bell" />
                  <span className="badge" id="notifBadge">
                    {app.unreadNotices > 0 ? fa(app.unreadNotices) : ""}
                  </span>
                </button>
                <div
                  id="notificationMenu"
                  className="dd-panel notif-panel"
                  aria-labelledby="notificationMenuTitle"
                >
                  <div className="dd-head">
                    <b id="notificationMenuTitle">اعلان‌ها</b>
                    <button
                      className="link-btn"
                      id="readAll"
                      onClick={() => void app.readNotices(0)}
                    >
                      همه خوانده شد
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="بستن اعلان‌ها"
                      onClick={() => setDropdown(null)}
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                  <div className="notif-list" id="notifList">
                    {app.notices.length ? (
                      app.notices.map((notice, index) => (
                        <button
                          key={notice.id}
                          className={`n-item ${notice.u ? "unread" : ""}`}
                          data-n={index}
                          style={
                            {
                              "--tone": `var(--${notice.tone})`,
                              "--tone-soft": `var(--${notice.tone}-soft)`,
                            } as CSSProperties
                          }
                          onClick={async () => {
                            await app.readNotices(notice.id);
                            setDropdown(null);
                            const href = notice.href;
                            if (href?.startsWith("/") && !href.startsWith("//"))
                              router.push(href);
                          }}
                        >
                          <span className="n-ico">
                            <Icon name={notice.i} />
                          </span>
                          <span>
                            <b>{notice.t}</b>
                            <small>{notice.s}</small>
                          </span>
                        </button>
                      ))
                    ) : (
                      <p className="auth-loading">اعلانی ندارید.</p>
                    )}
                  </div>
                  <Link
                    href="/notifications"
                    className="dd-foot"
                    onClick={navigate}
                  >
                    مشاهده همه اعلان‌ها
                  </Link>
                </div>
              </div>
              <div
                className={`dd${dropdown === "user" ? " open" : ""}`}
                id="userDD"
              >
                <button
                  className="user-btn"
                  id="userBtn"
                  aria-haspopup="true"
                  aria-expanded={dropdown === "user"}
                  aria-label="منوی کاربر"
                  onClick={() =>
                    setDropdown(dropdown === "user" ? null : "user")
                  }
                >
                  <img data-avatar="" src={app.avatar} alt="" />
                  <Icon name="chevron-down" />
                </button>
                <div
                  id="userMenu"
                  className="dd-panel user-panel"
                  aria-labelledby="userMenuTitle"
                >
                  <div className="up-head">
                    <img data-avatar="" src={app.avatar} alt="" />
                    <div>
                      <b id="userMenuTitle" data-user-name="">
                        {name}
                      </b>
                      <small dir="ltr" data-login-email="">
                        {app.me?.loginPhone || app.me?.loginEmail || ""}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="بستن منوی کاربر"
                      onClick={() => setDropdown(null)}
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                  <Link href="/account" className="dd-item" onClick={navigate}>
                    <Icon name="user-round-cog" />
                    <span>حساب کاربری</span>
                  </Link>
                  <button
                    className="dd-item danger"
                    data-logout=""
                    onClick={() => {
                      setDropdown(null);
                      app.setLogoutOpen(true);
                    }}
                  >
                    <Icon name="log-out" />
                    <span>خروج</span>
                  </button>
                </div>
              </div>
            </div>
          </header>
          <main className="view" id="view" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>
      <Overlays />
      <div
        key={app.saveNotice.key}
        className={`save-toast${app.saveNotice.visible ? " show run" : ""}`}
        id="saveToast"
        role="status"
        aria-live="polite"
        style={
          !app.saveNotice.visible
            ? { opacity: 0, visibility: "hidden" }
            : undefined
        }
      >
        <span className="st-ico">
          <Icon name="check" />
        </span>
        <span className="st-text">
          <b>ذخیره شد</b>
          <small>{app.saveNotice.message}</small>
        </span>
        <span className="st-bar">
          <i />
        </span>
      </div>
      <div className="toasts" id="toasts" aria-live="polite">
        {app.toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.error ? "err" : ""}`}>
            <Icon name={toast.icon} />
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
      <AuthScreen />
    </>
  );
}
