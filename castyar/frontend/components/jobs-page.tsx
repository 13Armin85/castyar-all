"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { JobDetailsDialog } from "./job-details-dialog";
import { APIError } from "@/lib/api";
import { fa } from "@/lib/content";
import {
  blankJobFilters,
  type JobCall,
  type JobFilters,
  type JobResults,
} from "@/lib/jobs";

const fields: {
  key: keyof JobFilters;
  title: string;
  options: keyof JobResults["options"];
  all: string;
}[] = [
  { key: "group", title: "گروه شغلی", options: "groups", all: "همه گروه‌ها" },
  { key: "type", title: "موضوع فراخوان", options: "types", all: "همه موضوعات" },
  { key: "city", title: "شهر", options: "cities", all: "همه شهرها" },
  { key: "gender", title: "جنسیت", options: "genders", all: "همه جنسیت‌ها" },
  { key: "age", title: "سن", options: "ages", all: "همه سنین" },
  {
    key: "experience",
    title: "تجربه",
    options: "experience",
    all: "همه سوابق",
  },
];
function MyJobsToggle({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const align = () => {
      const button = element.querySelector<HTMLButtonElement>(
          '[aria-pressed="true"]',
        ),
        thumb = element.querySelector<HTMLElement>(".my-jobs-thumb");
      if (!button || !thumb) return;
      thumb.style.width = button.offsetWidth + "px";
      thumb.style.transform = `translateX(${button.offsetLeft}px)`;
      element.classList.add("is-measured");
      requestAnimationFrame(() => element.classList.add("is-ready"));
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(element);
    void document.fonts.ready.then(align);
    return () => observer.disconnect();
  }, [value]);
  return (
    <div
      ref={ref}
      className="jobs-mode-toggle my-jobs-toggle"
      role="group"
      aria-label="نمایش فرصت‌های من"
    >
      <span className="my-jobs-thumb" aria-hidden="true" />
      {[
        ["all", "همه"],
        ["invitations", "دعوت‌ها"],
        ["applications", "درخواست‌های من"],
      ].map(([key, title]) => (
        <button
          key={key}
          type="button"
          data-testid={"my-jobs-" + key}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {title}
        </button>
      ))}
    </div>
  );
}
export function JobsPage({ my = false }: { my?: boolean }) {
  const app = useApp(),
    [manual, setManual] = useState(blankJobFilters),
    [mode, setMode] = useState<"all" | "mine">("all"),
    [result, setResult] = useState<JobResults | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [openedJob, setOpenedJob] = useState<JobCall | null>(null),
    [offset, setOffset] = useState(0);
  const [scope, setScope] = useState("all");
  const ready = app.phase === "ready",
    profileVersion = app.me?.version;
  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          ...manual,
          mode,
          limit: "60",
          offset: String(offset),
        });
        if (my) params.set("scope", scope);
        const response = await fetch("/api/v1/jobs?" + params, {
          cache: "no-store",
          credentials: "same-origin",
          headers: { "X-Requested-With": "Castyar" },
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20000)]),
        });
        const value = await response.json().catch((error: unknown) => {
          if (error instanceof Error && error.name === "TimeoutError")
            throw error;
          throw new APIError(
            "دریافت فراخوان‌ها انجام نشد؛ دوباره تلاش کنید.",
            response.status,
          );
        });
        if (!response.ok)
          throw new APIError(
            value.error || "دریافت فرصت‌ها انجام نشد.",
            response.status,
          );
        if (!abort.signal.aborted) {
          setResult((prev) =>
            offset > 0 && prev
              ? {
                  ...value,
                  items: [
                    ...prev.items,
                    ...value.items.filter(
                      (item: { id: number }) =>
                        !prev.items.some((old) => old.id === item.id),
                    ),
                  ],
                }
              : value,
          );
          setError("");
          setBusy(false);
        }
      } catch (e) {
        if (!abort.signal.aborted) {
          setError(
            e instanceof Error && e.name === "TimeoutError"
              ? "دریافت فراخوان‌ها بیش از حد طول کشید؛ دوباره تلاش کنید."
              : e instanceof Error
                ? e.message
                : "ارتباط برقرار نشد.",
          );
          setBusy(false);
        }
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [ready, manual, mode, retry, offset, profileVersion, my, scope]);
  function filter(key: keyof JobFilters, value: string) {
    setBusy(true);
    setError("");
    setOffset(0);
    setManual((prev) => ({ ...prev, [key]: value }));
  }
  function changeMode(next: "all" | "mine") {
    if (next === mode) return;
    setBusy(true);
    setError("");
    setOffset(0);
    setMode(next);
  }
  function reset() {
    setBusy(true);
    setError("");
    setOffset(0);
    setMode("all");
    setManual(blankJobFilters());
  }
  const selected =
    mode === "mine" ? result?.personal || blankJobFilters() : manual;
  const label = (options: keyof JobResults["options"], value: string) =>
    result?.options[options].find((o) => o.value === value)?.label || value;
  return (
    <div id="jobsPage" className="page">
      <div className="page-head jobs-page-head">
        <div>
          <h1>{my ? "فرصت‌های من" : "فرصت‌های شغلی"}</h1>
        </div>
        {!my && (
          <div
            className="jobs-mode-toggle"
            role="group"
            aria-label="نمایش فراخوان‌ها"
          >
            <button
              type="button"
              data-jobs-mode="all"
              aria-pressed={mode === "all"}
              onClick={() => changeMode("all")}
            >
              همه فراخوان‌ها
            </button>
            <button
              type="button"
              data-jobs-mode="mine"
              aria-pressed={mode === "mine"}
              onClick={() => changeMode("mine")}
            >
              <Icon name="sparkles" />
              مناسب من
            </button>
          </div>
        )}
      </div>
      <section
        className="card panel-box jobs-panel"
        aria-label="فراخوان‌های جذب و همکاری"
      >
        {my ? (
          <div className="my-jobs-controls">
            <MyJobsToggle
              value={scope}
              onChange={(value) => {
                setScope(value);
                setOffset(0);
                setBusy(true);
              }}
            />
          </div>
        ) : (
          <div id="jobsControls">
            <div
              className={
                "jobs-filter-grid " + (mode === "mine" ? "is-locked" : "")
              }
              id="jobsFilters"
            >
              {fields.map(({ key, title, options, all }) => {
                const value = selected[key],
                  multi =
                    key === "group" &&
                    mode === "mine" &&
                    (result?.personal.groups.length || 0) > 1;
                return (
                  <div className="jobs-filter" key={key}>
                    <label htmlFor={"job-filter-" + key}>{title}</label>
                    <span
                      className={
                        "sel-wrap " + (value || multi ? "is-selected" : "")
                      }
                    >
                      <select
                        className="select"
                        id={"job-filter-" + key}
                        data-job-filter={key}
                        value={multi ? "__personal__" : value}
                        disabled={mode === "mine" || !result}
                        onChange={(e) => filter(key, e.target.value)}
                      >
                        <option value="">{all}</option>
                        {multi && (
                          <option value="__personal__">
                            گروه‌های تخصصی من
                          </option>
                        )}
                        {value &&
                          !(result?.options[options] || []).some(
                            (o) => o.value === value,
                          ) && <option value={value}>{value}</option>}
                        {result?.options[options].map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <span
                        className="jobs-filter-chevron"
                        hidden={!!value || multi}
                      >
                        <Icon name="chevron-down" />
                      </span>
                      <button
                        type="button"
                        className="jobs-filter-clear"
                        data-clear-job-filter={key}
                        aria-label={"پاک کردن فیلتر " + title}
                        title={"پاک کردن فیلتر " + title}
                        hidden={!value && !multi}
                        disabled={mode === "mine"}
                        onClick={() => {
                          filter(key, "");
                          document.getElementById("job-filter-" + key)?.focus();
                        }}
                      >
                        <Icon name="x" />
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {result?.items.some((j) => j.sample) && (
          <p className="jobs-sample-note">
            این فراخوان‌ها نمونهٔ نمایشی‌اند؛ فرصت استخدام واقعی نیستند.
          </p>
        )}
        {mode === "mine" && result?.personal.incomplete && (
          <p className="jobs-profile-note">
            برای پیشنهادهای دقیق‌تر، شهر، تاریخ تولد و تخصص خود را در{" "}
            <Link href="/profile">پروفایل</Link> و{" "}
            <Link href="/account">حساب کاربری</Link> تکمیل کنید.
          </p>
        )}
        <div className="jobs-results" id="jobsResults" aria-busy={busy}>
          {error ? (
            <div className="jobs-empty" role="alert">
              <Icon name="circle-alert" />
              <h2>دریافت فراخوان‌ها انجام نشد</h2>
              <p>{error}</p>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setBusy(true);
                  setError("");
                  setRetry((n) => n + 1);
                }}
              >
                تلاش دوباره
              </button>
            </div>
          ) : result && result.items.length > 0 ? (
            <div className="job-calls-grid">
              {result.items.map((j, index) => (
                <article
                  className={
                    "job-call-card " + (j.recommended ? "is-recommended" : "")
                  }
                  data-call-id={j.id}
                  data-group={j.group}
                  data-days-left={j.remainingDays}
                  key={j.id}
                >
                  <button
                    type="button"
                    className="job-call-open"
                    aria-label={"مشاهده جزئیات «" + j.title + "»"}
                    aria-haspopup="dialog"
                    onClick={() => setOpenedJob(j)}
                  />
                  <div className="job-call-cover">
                    <img
                      src={j.image}
                      alt={j.title + "، تصویرسازی فراخوان"}
                      width={480}
                      height={640}
                      loading={index < 4 ? "eager" : "lazy"}
                      decoding="async"
                    />
                    <span
                      className={
                        "job-call-category" +
                        (my && j.invited ? " is-invited" : "")
                      }
                    >
                      {my && j.invited
                        ? "دعوت شده‌اید"
                        : label("types", j.type)}
                      {j.recommended && (
                        <>
                          {" "}
                          <span className="job-call-fit">مناسب شما</span>
                        </>
                      )}
                    </span>
                    <div className="job-call-overlay">
                      {j.remainingDays === 1 ? (
                        <span className="job-call-deadline is-last-day">
                          <i className="job-last-day-dot" aria-hidden="true" />
                          امروز آخرین فرصت
                        </span>
                      ) : (
                        <span className="job-call-deadline">
                          {j.remainingDays >= 60
                            ? fa(Math.round(j.remainingDays / 30)) + " ماه"
                            : fa(j.remainingDays) + " روز"}{" "}
                          باقیمانده
                        </span>
                      )}
                      <span>{label("experience", j.experience)}</span>
                    </div>
                  </div>
                  <div className="job-call-info">
                    <div className="job-call-meta">
                      <span className="job-call-group">
                        {label("groups", j.group)}
                      </span>
                      <span className="job-call-city">
                        <Icon name="map-pin" />
                        {j.city}
                      </span>
                    </div>
                    <h2 title={j.title}>{j.title}</h2>
                    {my && j.applicationStatus && (
                      <p
                        className={
                          "job-call-response" +
                          (j.applicationStatus !== "pending"
                            ? " is-answered"
                            : "")
                        }
                      >
                        <Icon name="messages-square" />
                        {j.applicationStatus === "pending"
                          ? "در انتظار پاسخ برگزارکننده"
                          : "پاسخ برگزارکننده را مشاهده کنید"}
                      </p>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            !busy && (
              <div className="jobs-empty">
                <Icon name="search-x" />
                <h2>
                  {mode === "mine" && !result?.personal.groups.length
                    ? "برای پیشنهاد فرصت‌ها، تخصص خود را ثبت کنید"
                    : my
                      ? "هنوز درخواستی ارسال نکرده‌اید"
                      : "فراخوانی با این مشخصات پیدا نشد"}
                </h2>
                <p>
                  {mode === "mine" && !result?.personal.groups.length
                    ? "پس از تکمیل پروفایل یا ثبت تخصص، فراخوان‌های مرتبط را اینجا می‌بینید."
                    : "برای دیدن فرصت‌های بیشتر، فیلترها را تغییر دهید."}
                </p>
                <button
                  type="button"
                  className="btn"
                  data-reset-jobs=""
                  onClick={reset}
                >
                  نمایش همه فراخوان‌ها
                </button>
              </div>
            )
          )}
          {busy && (
            <div className="jobs-loading" role="status" aria-live="polite">
              <span className="jobs-loading-box">
                <span className="jobs-spinner" aria-hidden="true" />
                <span>در حال آماده کردن لیست..</span>
              </span>
            </div>
          )}
        </div>
        {result?.hasMore && !busy && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setBusy(true);
              setOffset(result.items.length);
            }}
          >
            نمایش بیشتر
          </button>
        )}
      </section>
      {openedJob && result && (
        <JobDetailsDialog
          key={openedJob.id}
          job={openedJob}
          options={result.options}
          onClose={() => {
            setOpenedJob(null);
            if (my) {
              setBusy(true);
              setRetry((n) => n + 1);
            }
          }}
          onSubmitted={() => {
            setOpenedJob(null);
            app.toast(
              "فراخوان مورد نظر به بخش فرصت های من منتقل شد",
              "circle-check-big",
            );
            setRetry((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
