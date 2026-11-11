"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { fa } from "@/lib/content";
import type {
  JobApplication,
  JobCall,
  JobDetail,
  JobResults,
} from "@/lib/jobs";
import { Dialog } from "./dialog";
import { Icon } from "./icon";

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "long",
    timeZone: "Asia/Tehran",
  }).format(new Date(value.length === 10 ? value + "T12:00:00+03:30" : value));
}

export function JobDetailsDialog({
  job,
  options,
  onClose,
}: {
  job: JobCall;
  options: JobResults["options"];
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<JobDetail | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [saving, setSaving] = useState(false),
    [saveError, setSaveError] = useState("");

  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/v1/jobs/" + job.id, {
          cache: "no-store",
          credentials: "same-origin",
          headers: { "X-Requested-With": "Castyar" },
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20000)]),
        });
        const value = await response.json().catch(() => {
          throw new Error("دریافت جزئیات انجام نشد؛ دوباره تلاش کنید.");
        });
        if (!response.ok)
          throw new Error(value.error || "دریافت جزئیات انجام نشد.");
        if (!abort.signal.aborted) {
          setDetail(value);
          setLoading(false);
        }
      } catch (e) {
        if (!abort.signal.aborted) {
          setError(
            e instanceof Error && e.name === "TimeoutError"
              ? "دریافت جزئیات بیش از حد طول کشید؛ دوباره تلاش کنید."
              : e instanceof Error
                ? e.message
                : "ارتباط برقرار نشد.",
          );
          setLoading(false);
        }
      }
    }
    void load();
    return () => abort.abort();
  }, [job.id, retry]);

  async function apply() {
    if (!detail || detail.application || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const application = await request<JobApplication>(
        "/jobs/" + job.id + "/applications",
        { method: "POST", timeout: 20000 },
      );
      setDetail((current) => (current ? { ...current, application } : current));
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "ثبت درخواست انجام نشد.");
    } finally {
      setSaving(false);
    }
  }

  const current = detail || job;
  const label = (key: keyof JobResults["options"], value: string) =>
    options[key].find((o) => o.value === value)?.label || value;
  const facts = [
    ["briefcase-business", "گروه شغلی", label("groups", current.group)],
    ["map-pin", "شهر", current.city],
    [
      "users-round",
      "جنسیت",
      current.gender === "any" ? "زن و مرد" : label("genders", current.gender),
    ],
    [
      "user-round",
      "گروه سنی",
      current.ages.map((age) => label("ages", age)).join("، ") || "همه سنین",
    ],
    ["clapperboard", "تجربه", label("experience", current.experience)],
    ["calendar-days", "مهلت ثبت درخواست", dateLabel(current.closesOn)],
  ];

  return (
    <Dialog
      id="jobDetailsWrap"
      open
      onClose={onClose}
      busy={saving}
      className="modal job-details-modal"
      labelledBy="jobDetailsTitle"
      closeAttribute="data-close-job-details"
      as="section"
    >
      <div className="modal-head job-details-head">
        <span>جزئیات فراخوان</span>
        <button
          type="button"
          className="icon-btn"
          aria-label="بستن جزئیات فراخوان"
          onClick={onClose}
          disabled={saving}
        >
          <Icon name="x" />
        </button>
      </div>
      <div className="job-details-layout">
        <div className="job-details-artwork">
          <img
            src={current.image}
            alt={current.title + "، تصویرسازی فراخوان"}
            width={480}
            height={640}
          />
          <span className="job-call-category">
            {label("types", current.type)}
          </span>
          <div className="job-call-overlay">
            <span
              className={
                "job-call-deadline" +
                (current.remainingDays === 1 ? " is-last-day" : "")
              }
            >
              {current.remainingDays === 1 ? (
                <>
                  <i className="job-last-day-dot" aria-hidden="true" />
                  امروز آخرین فرصت
                </>
              ) : (
                <>
                  <Icon name="clock-3" />
                  {fa(current.remainingDays)} روز باقیمانده
                </>
              )}
            </span>
          </div>
        </div>
        <div className="job-details-content" aria-busy={loading}>
          {current.recommended && (
            <span className="job-details-fit">
              <Icon name="sparkles" />
              مناسب شما
            </span>
          )}
          <h2 id="jobDetailsTitle">{current.title}</h2>
          {detail?.organizer && (
            <p className="job-details-organizer">
              <Icon name="clapperboard" />
              {detail.organizer}
            </p>
          )}
          <dl className="job-details-facts">
            {facts.map(([icon, title, value]) => (
              <div key={title}>
                <dt>
                  <Icon name={icon} />
                  {title}
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {loading ? (
            <div className="job-details-loading" role="status">
              <span className="jobs-spinner" />
              در حال دریافت جزئیات…
            </div>
          ) : error ? (
            <div className="job-details-error" role="alert">
              <p>{error}</p>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setLoading(true);
                  setError("");
                  setRetry((n) => n + 1);
                }}
              >
                تلاش دوباره
              </button>
            </div>
          ) : (
            detail && (
              <>
                <section className="job-details-copy">
                  <h3>درباره فراخوان</h3>
                  <p>
                    {detail.description ||
                      "توضیحات بیشتری برای این فراخوان ثبت نشده است."}
                  </p>
                </section>
                {detail.requirements && (
                  <section className="job-details-copy">
                    <h3>شرایط همکاری</h3>
                    <p>{detail.requirements}</p>
                  </section>
                )}
              </>
            )
          )}
          {current.sample && (
            <p className="job-details-sample">
              <Icon name="info" />
              این فراخوان نمایشی است. درخواست به صورت آزمایشی ثبت می‌شود و برای
              کارفرمایی ارسال نمی‌شود.
            </p>
          )}
        </div>
      </div>
      <div className="modal-foot job-details-foot">
        <div className="job-details-action-note" aria-live="polite">
          {detail?.application ? (
            <p className="job-details-success" role="status">
              <Icon name="circle-check-big" />
              {current.sample
                ? "درخواست آزمایشی شما ثبت شده است."
                : "درخواست همکاری شما ثبت شده است."}
              <span>{dateLabel(detail.application.createdAt)}</span>
            </p>
          ) : (
            <p>
              پیش از ثبت درخواست، <Link href="/profile">پروفایل</Link> و{" "}
              <Link href="/skills">تخصص‌های خود</Link> را تکمیل کنید.
            </p>
          )}
          {saveError && (
            <p className="job-details-error" role="alert">
              {saveError}
            </p>
          )}
        </div>
        <button
          type="button"
          className="btn btn-accent job-details-apply"
          data-apply-job={job.id}
          disabled={loading || !!error || saving || !!detail?.application}
          onClick={() => void apply()}
        >
          <Icon name={detail?.application ? "check-check" : "arrow-up-left"} />
          {saving
            ? "در حال ثبت درخواست…"
            : detail?.application
              ? "درخواست ثبت شده"
              : current.sample
                ? "ثبت درخواست آزمایشی"
                : "ثبت درخواست همکاری"}
        </button>
      </div>
    </Dialog>
  );
}
