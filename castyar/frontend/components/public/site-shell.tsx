"use client";
import { ReferenceInteractions } from "./reference-interactions";
import Link from "next/link";
import { DEFAULT_AVATAR } from "@/lib/content";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  PUBLIC_LINKS,
  siteDetailLink,
  siteNumber,
  type HeroSlide,
  type SiteConfig,
} from "@/lib/public-site";
import { useApp } from "../app-provider";
import { Icon } from "../icon";
import { PlanBadge } from "../plan-badge";
import { Dialog } from "../dialog";
import { SiteActionsProvider } from "./site-actions";

const navigation = [
  ["home", "صفحه نخست"],
  ["talents", "هنرمندان"],
  ["calls", "فراخوان‌ها"],
  ["groups", "گروه‌های هنری"],
  ["producers", "برگزارکنندگان"],
  ["academy", "کارگاه‌ها"],
  ["magazine", "مجله"],
  ["plans", "پلن‌ها"],
] as const;
export function SiteBrand() {
  return (
    <Link
      prefetch={false}
      href="/"
      className="brand"
      aria-label="کست‌یار، صفحه نخست"
    >
      <svg className="logo" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <rect x="4" y="4" width="56" height="56" rx="16" fill="var(--accent)" />
        <path
          d="M15 22 L49 14"
          stroke="var(--on-accent)"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <circle
          cx="32"
          cy="34"
          r="7"
          stroke="var(--on-accent)"
          strokeWidth="4"
        />
        <path
          d="M18 53c3-7 8-10 14-10s11 3 14 10"
          stroke="var(--on-accent)"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
      <span className="brand-text">
        <b>کست‌یار</b>
        <small>سینما · تئاتر · هنرهای نمایشی</small>
      </span>
    </Link>
  );
}

interface SearchResult {
  id: string | number;
  kind: string;
  title?: string;
  name?: string;
  city?: string;
  image?: string;
  img?: string;
}
// Wait for the server-backed session check before offering profile creation.
// An existing profile must never briefly see registration while boot loads.
export function ProfileCreation({ children }: { children: ReactNode }) {
  const app = useApp();
  return app.phase === "anonymous" ? children : null;
}
export function LiveSiteSearch({
  compact = false,
  hero = false,
  initialQuery = "",
  onDone,
}: {
  compact?: boolean;
  hero?: boolean;
  initialQuery?: string;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [q, setQ] = useState(initialQuery),
    [open, setOpen] = useState(false),
    [results, setResults] = useState<SearchResult[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const area = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null);
  const id = compact ? "header-search" : "home-search";
  useEffect(() => {
    if (!open || q.trim().length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setBusy(true);
      setError("");
      try {
        const response = await fetch(
          "/api/v1/public/search?limit=6&q=" + encodeURIComponent(q.trim()),
          {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          },
        );
        if (!response.ok) throw new Error("جست‌وجو در دسترس نیست");
        const data = await response.json();
        if (!controller.signal.aborted) setResults(data.results.slice(0, 6));
      } catch (err) {
        if (!controller.signal.aborted)
          setError(err instanceof Error ? err.message : "جست‌وجو ممکن نشد");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, 280);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, open]);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!area.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  return (
    <div
      className={
        compact ? "site-search-area" : `hero-search${hero ? " m-in" : ""}`
      }
      ref={area}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setOpen(false);
          input.current?.focus();
        }
        if (e.key === "ArrowDown" && open) {
          const first =
            area.current?.querySelector<HTMLAnchorElement>(".live-results a");
          if (first) {
            e.preventDefault();
            first.focus();
          }
        }
      }}
    >
      <form
        id={id}
        action="/search"
        method="get"
        className="s-search-form"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim().length >= 2) {
            setOpen(false);
            onDone?.();
            router.push("/search?q=" + encodeURIComponent(q.trim()));
          }
        }}
      >
        <label className="sr-only" htmlFor={id + "-q"}>
          جست‌وجوی هنرمند، فراخوان یا گروه
        </label>
        <Icon name="search" />
        <input
          ref={input}
          id={id + "-q"}
          name="q"
          type="search"
          value={q}
          required
          minLength={2}
          maxLength={80}
          onChange={(e) => {
            setResults([]);
            setError("");
            setBusy(e.target.value.trim().length >= 2);
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="نام، تخصص، فراخوان یا گروه هنری…"
          autoComplete="off"
          aria-controls={id + "-results"}
        />
        <button type="submit" aria-label="جست‌وجو">
          <Icon name="arrow-left" />
        </button>
      </form>
      {open && q.trim().length >= 2 && (
        <div
          id={id + "-results"}
          className="live-results hero-live"
          aria-label="نتایج زنده جست‌وجو"
        >
          {busy ? (
            <p role="status">در حال جست‌وجو…</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : !results.length ? (
            <p>نتیجه‌ای پیدا نشد.</p>
          ) : (
            results.map((item) => (
              <Link
                prefetch={false}
                href={siteDetailLink(item.kind, item.id)}
                key={item.kind + item.id}
                className="search-row"
                onClick={() => {
                  setOpen(false);
                  onDone?.();
                }}
              >
                <Icon
                  name={
                    item.kind === "talent"
                      ? "user-round"
                      : item.kind === "call"
                        ? "megaphone"
                        : "search"
                  }
                />
                <span>
                  <b>{item.title || item.name}</b>
                  <small>{item.city}</small>
                </span>
                <Icon name="arrow-up-left" />
              </Link>
            ))
          )}
          <Link
            prefetch={false}
            className="site-search-all"
            href={"/search?q=" + encodeURIComponent(q.trim())}
            onClick={() => {
              setOpen(false);
              onDone?.();
            }}
          >
            همه نتایج
            <Icon name="arrow-left" />
          </Link>
        </div>
      )}
    </div>
  );
}

export function PublicSiteShell({
  children,
  config,
}: {
  children: ReactNode;
  config: SiteConfig | null;
}) {
  const app = useApp(),
    path = usePathname();
  const [drawer, setDrawer] = useState(false),
    [search, setSearch] = useState(false),
    [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(scrollY > 12);
    update();
    addEventListener("scroll", update, { passive: true });
    return () => removeEventListener("scroll", update);
  }, []);
  useEffect(() => {
    setDrawer(false);
    setSearch(false);
  }, [path]);
  const active = (key: string) =>
    key === "home"
      ? path === "/"
      : path === PUBLIC_LINKS[key as keyof typeof PUBLIC_LINKS] ||
        (key === "calls" && path.startsWith("/casting/")) ||
        (key === "talents" && path.startsWith("/talent/")) ||
        (key === "groups" && path.startsWith("/art-group/")) ||
        (key === "magazine" && path.startsWith("/article/"));
  const nav = (mobile = false) => (
    <nav
      className={mobile ? "s-drawer-nav" : "s-nav"}
      aria-label={mobile ? "منوی موبایل" : "منوی اصلی"}
    >
      {navigation.map(([key, label]) => (
        <Link
          prefetch={false}
          key={key}
          href={PUBLIC_LINKS[key]}
          data-nav={key}
          className={active(key) ? "active" : ""}
          aria-current={active(key) ? "page" : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
  const hasProfile = !!app.me && app.phase !== "anonymous";
  const auth = hasProfile ? (
    <>
      {app.me?.plan !== "gold" && (
        <Link
          prefetch={false}
          href="/membership"
          className="btn btn-sm hide-sm"
        >
          <Icon name="crown" />
          ارتقا
        </Link>
      )}
      <Link
        prefetch={false}
        href="/dashboard"
        className="s-user"
        title="ورود به پنل کاربری"
      >
        <img src={app.profile.avatar || DEFAULT_AVATAR} alt="" />
        <span className="hide-sm">
          {[app.account.first, app.account.last].filter(Boolean).join(" ") ||
            "پنل من"}
        </span>
        <PlanBadge plan={app.me?.plan || "free"} />
      </Link>
    </>
  ) : (
    <>
      <Link prefetch={false} href="/login" className="btn btn-ghost">
        ورود
      </Link>
      <ProfileCreation>
        <Link prefetch={false} href="/login" className="btn btn-accent">
          <Icon name="sparkles" />
          <span className="hide-sm">ثبت‌نام رایگان</span>
          <span className="show-sm">ثبت‌نام</span>
        </Link>
      </ProfileCreation>
    </>
  );
  return (
    <SiteActionsProvider key={app.me?.userId || "guest"} config={config}>
      <ReferenceInteractions />
      <div className="public-site">
        <a className="site-skip-link" href="#site-main">
          رفتن به محتوای اصلی
        </a>
        <header
          className={`s-header ${scrolled ? "m-scrolled" : ""}`}
          id="header"
        >
          <div className="s-wrap s-header-in">
            <SiteBrand />
            {nav()}
            <div className="s-actions">
              <button
                className="icon-btn s-search-btn"
                aria-label="باز کردن جست‌وجو"
                onClick={() => setSearch(true)}
              >
                <Icon name="search" />
              </button>
              <button
                className="theme-toggle"
                role="switch"
                aria-checked={app.theme === "dark"}
                aria-label={
                  app.theme === "dark"
                    ? "فعال کردن حالت روشن"
                    : "فعال کردن حالت تاریک"
                }
                onClick={() => void app.toggleTheme()}
              >
                <span className="tt-light">
                  <Icon name="sun" />
                </span>
                <span className="tt-dark">
                  <Icon name="moon" />
                </span>
              </button>
              <div className="s-auth">{auth}</div>
              <button
                className="icon-btn s-menu-btn"
                aria-label="باز کردن منو"
                onClick={() => setDrawer(true)}
              >
                <Icon name="menu" />
              </button>
            </div>
          </div>
        </header>
        <main id="site-main" className="s-view" tabIndex={-1}>
          {children}
        </main>
        {path !== "/login" && (
          <footer className="s-footer">
            <div className="s-wrap">
              <ProfileCreation>
                <div className="s-foot-cta">
                  <div>
                    <b>استعدادت را پنهان نکن.</b>
                    <p>پروفایل خود را بساز و مسیر حرفه‌ای‌ات را شروع کن.</p>
                  </div>
                  <div className="s-foot-cta-btns">
                    <Link
                      prefetch={false}
                      className="btn btn-accent btn-lg"
                      href="/login"
                    >
                      <Icon name="sparkles" />
                      ساخت پروفایل رایگان
                    </Link>
                    <Link
                      prefetch={false}
                      className="btn btn-lg"
                      href="/membership"
                    >
                      مقایسه پلن‌ها
                    </Link>
                  </div>
                </div>
              </ProfileCreation>
              <div className="s-foot-grid">
                <div className="s-foot-brand">
                  <SiteBrand />
                  <p>
                    کست‌یار پلی است میان هنرمندان، عوامل پشت صحنه و
                    برگزارکنندگان سینما، تئاتر و هنرهای نمایشی.
                  </p>
                  <div className="s-social">
                    {[
                      ["instagram", "instagram"],
                      ["telegram", "send"],
                      ["youtube", "youtube"],
                    ].map(([key, icon]) => {
                      const href =
                        config?.settings[key as keyof SiteConfig["settings"]];
                      return href && /^https:\/\//.test(href) ? (
                        <a
                          key={key}
                          href={href}
                          rel="noopener noreferrer"
                          target="_blank"
                          aria-label={key}
                        >
                          <Icon name={icon} />
                        </a>
                      ) : (
                        <a key={key} aria-label={key} aria-disabled="true">
                          <Icon name={icon} />
                        </a>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <h4>کشف کنید</h4>
                  <Link prefetch={false} href="/talents">
                    لیست هنرمندان
                  </Link>
                  <Link prefetch={false} href="/casting">
                    فراخوان‌های فعال
                  </Link>
                  <Link prefetch={false} href="/art-groups">
                    گروه‌های هنری
                  </Link>
                  <Link prefetch={false} href="/academy">
                    کارگاه‌ها و رویدادها
                  </Link>
                </div>
                <div>
                  <h4>برای شما</h4>
                  <ProfileCreation>
                    <Link prefetch={false} href="/login">
                      ساخت پروفایل
                    </Link>
                  </ProfileCreation>
                  <Link prefetch={false} href="/producers">
                    ثبت فراخوان
                  </Link>
                  <Link prefetch={false} href="/membership">
                    پلن‌های عضویت
                  </Link>
                  <Link prefetch={false} href="/magazine">
                    مجله کست‌یار
                  </Link>
                </div>
                <div>
                  <h4>کست‌یار</h4>
                  <Link prefetch={false} href="/about">
                    درباره ما
                  </Link>
                  <Link prefetch={false} href="/about#privacy">
                    قوانین و حریم خصوصی
                  </Link>
                  <Link prefetch={false} href="/about#contact">
                    تماس با پشتیبانی
                  </Link>
                  <Link prefetch={false} href="/about#faq">
                    سوالات متداول
                  </Link>
                </div>
              </div>
              <div className="s-foot-bottom">
                <span>© ۱۴۰۵ کست‌یار · نسخه نمایشی (پروتوتایپ)</span>
              </div>
            </div>
          </footer>
        )}
      </div>
      <Dialog
        id="site-mobile-menu"
        open={drawer}
        onClose={() => setDrawer(false)}
        labelledBy="site-menu-title"
        wrapClass="s-drawer"
        className="s-drawer-panel"
        closeAttribute="data-close-site-menu"
      >
        <div className="s-drawer-head">
          <b id="site-menu-title">منو</b>
          <button
            className="icon-btn"
            aria-label="بستن منو"
            onClick={() => setDrawer(false)}
          >
            <Icon name="x" />
          </button>
        </div>
        {nav(true)}
        <div className="s-drawer-foot">
          {hasProfile ? (
            <Link
              prefetch={false}
              href="/dashboard"
              className="btn btn-accent btn-lg"
            >
              <Icon name="layout-grid" />
              پنل کاربری
            </Link>
          ) : (
            <>
              <ProfileCreation>
                <Link
                  prefetch={false}
                  href="/login"
                  className="btn btn-accent btn-lg"
                >
                  <Icon name="sparkles" />
                  ثبت‌نام رایگان
                </Link>
              </ProfileCreation>
              <Link prefetch={false} href="/login" className="btn btn-lg">
                ورود
              </Link>
            </>
          )}
        </div>
      </Dialog>
      <Dialog
        id="site-search-dialog"
        open={search}
        onClose={() => setSearch(false)}
        labelledBy="site-search-title"
        className="modal search-modal"
        closeAttribute="data-close-site-search"
      >
        <div className="modal-head">
          <h3 id="site-search-title">جست‌وجو در کست‌یار</h3>
          <button
            className="icon-btn"
            aria-label="بستن جست‌وجو"
            onClick={() => setSearch(false)}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">
          <LiveSiteSearch compact onDone={() => setSearch(false)} />
        </div>
      </Dialog>
    </SiteActionsProvider>
  );
}

export function HeroSlider({ slides }: { slides: HeroSlide[] }) {
  const app = useApp();
  const canCreateProfile = app.phase === "anonymous";
  const [active, setActive] = useState(0),
    [rotating, setRotating] = useState(false),
    [paused, setPaused] = useState(false),
    [visible, setVisible] = useState(false),
    [status, setStatus] = useState("");
  const root = useRef<HTMLElement>(null),
    swipe = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const initial = requestAnimationFrame(() => setRotating(!media.matches));
    const reduced = () => {
      if (media.matches) setRotating(false);
    };
    media.addEventListener("change", reduced);
    const observer = new IntersectionObserver(
      ([e]) => setVisible(e.intersectionRatio >= 0.22),
      { threshold: 0.22 },
    );
    if (root.current) observer.observe(root.current);
    return () => {
      cancelAnimationFrame(initial);
      media.removeEventListener("change", reduced);
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    if (!rotating || paused || !visible || slides.length < 2) return;
    const id = setInterval(() => {
      if (!document.hidden) setActive((i) => (i + 1) % slides.length);
    }, 7500);
    return () => clearInterval(id);
  }, [rotating, paused, visible, slides.length]);
  const show = (index: number) => {
    const next = (index + slides.length) % slides.length;
    setActive(next);
    setStatus(
      `${slides[next].label}، اسلاید ${siteNumber(next + 1)} از ${siteNumber(slides.length)}`,
    );
  };
  return (
    <section
      ref={root}
      className="m-hero-visual m-slider"
      id="mSlider"
      aria-label="فرصت‌های گروه‌های شغلی"
      aria-roledescription="اسلایدر"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setPaused(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setPaused(false);
      }}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          show(active + (e.key === "ArrowLeft" ? 1 : -1));
        }
      }}
      onPointerDown={(e) => {
        if (
          e.pointerType === "touch" &&
          !(e.target as HTMLElement).closest("button,a")
        )
          swipe.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        const start = swipe.current;
        swipe.current = null;
        if (
          start &&
          Math.abs(e.clientX - start.x) > 48 &&
          Math.abs(e.clientX - start.x) > Math.abs(e.clientY - start.y) * 1.4
        )
          show(active + Math.sign(e.clientX - start.x));
      }}
      onPointerCancel={() => {
        swipe.current = null;
      }}
    >
      {slides.map((slide, i) => (
        <article
          key={slide.tone}
          className={`m-slide m-slide-${slide.tone}${active === i ? " on" : ""}`}
          aria-label={slide.label}
          aria-hidden={active !== i}
          inert={active !== i}
        >
          <img
            className="m-slide-art"
            src={slide.img}
            srcSet={slide.sources}
            sizes="(max-width: 640px) calc(100vw - 32px), (max-width: 1228px) 76vw, 900px"
            alt=""
            loading={i === 0 ? "eager" : "lazy"}
            fetchPriority={i === 0 ? "high" : "low"}
          />
          <div className="m-slide-copy">
            <span className="m-slide-label">
              <Icon name={slide.icon} />
              {slide.label}
            </span>
            <h2>{slide.title}</h2>
            <p>{slide.copy}</p>
            <div className="m-slide-actions">
              {(i === 1 || canCreateProfile) && (
                <Link
                  prefetch={false}
                  className="m-slide-primary"
                  href={i === 1 ? "/membership" : "/login"}
                >
                  {i === 1 ? "مشاهده پلن‌ها" : "ساخت پروفایل رایگان"}
                  <Icon name="arrow-left" />
                </Link>
              )}
              {(i !== 1 || canCreateProfile) && (
                <Link
                  prefetch={false}
                  className="m-slide-secondary"
                  href={i === 1 ? "/login" : "/membership"}
                >
                  {i === 1 ? "ساخت پروفایل رایگان" : "مشاهده پلن‌ها"}
                </Link>
              )}
            </div>
          </div>
        </article>
      ))}
      <div className="m-slide-controls">
        <div className="m-slide-dots" role="group" aria-label="انتخاب اسلاید">
          {slides.map((s, i) => (
            <button
              key={s.tone}
              type="button"
              aria-label={s.label}
              aria-current={active === i ? true : undefined}
              onClick={() => show(i)}
            />
          ))}
        </div>
        <div className="m-slide-nav">
          <button aria-label="اسلاید قبلی" onClick={() => show(active - 1)}>
            <Icon name="chevron-right" />
          </button>
          <button
            aria-label={rotating ? "مکث پخش خودکار" : "پخش خودکار"}
            aria-pressed={rotating}
            onClick={() => setRotating((p) => !p)}
          >
            <Icon name={rotating ? "pause" : "play"} />
          </button>
          <button aria-label="اسلاید بعدی" onClick={() => show(active + 1)}>
            <Icon name="chevron-left" />
          </button>
        </div>
      </div>
      <div className="sr-only" aria-live="polite">
        {status}
      </div>
    </section>
  );
}

export function SiteReveal({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.add("in");
            observer.unobserve(e.target);
          }
      },
      { rootMargin: "0px 0px -24px 0px" },
    );
    root.current
      ?.querySelectorAll(".reveal")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [children]);
  return <div ref={root}>{children}</div>;
}
