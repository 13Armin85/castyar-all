"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { APIError, request, upload } from "@/lib/api";
import { fa } from "@/lib/content";
import type {
  CallField,
  CallPayload,
  CallWorkflow,
  JobCall,
  JobDetail,
  JobResults,
} from "@/lib/jobs";
import type { Media } from "@/lib/types";
import { CallCaptionEditor } from "./call-caption-editor";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { useApp } from "./app-provider";
import { PendingUpload } from "./upload-progress";

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
const amount = (value: number) => fa(value.toLocaleString("en-US")) + " تومان";
const emptyPayload = (): CallPayload => ({
  values: {},
  files: {},
  consent: false,
});

export function JobDetailsDialog({
  job,
  options,
  onClose,
  onSubmitted,
}: {
  job: JobCall;
  options: JobResults["options"];
  onClose: () => void;
  onSubmitted?: () => void;
}) {
  const app = useApp(),
    account = useRef(app.me?.account);
  const [detail, setDetail] = useState<JobDetail | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const [step, setStep] = useState<"details" | "submit" | "feedback">(
      "details",
    ),
    [unlocked, setUnlocked] = useState(false),
    [gate, setGate] = useState(false);
  const [payload, setPayload] = useState<CallPayload>(emptyPayload),
    [saving, setSaving] = useState(false),
    [dirty, setDirty] = useState(false),
    [uploads, setUploads] = useState(0),
    [pendingUpload, setPendingUpload] = useState<{
      key: string;
      file: File;
    } | null>(null),
    [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ media: Media; type: string } | null>(
      null,
    ),
    [caption, setCaption] = useState<{
      key: string;
      id: number;
      title: string;
      anchor: HTMLElement;
    } | null>(null);
  const version = useRef(0),
    workflow = detail?.workflow,
    scroll = useRef<HTMLDivElement>(null),
    alive = useRef(true),
    uploadBusy = useRef(false);
  const status = workflow?.status || "",
    revision = status === "revision",
    locked = !!status && !revision,
    busy = saving || uploads > 0;
  const fields = workflow?.schema.fields || [],
    attendance = workflow?.schema.attendance || false;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    request<JobDetail>("/jobs/" + job.id)
      .then((value) => {
        if (!abort.signal.aborted) {
          setDetail(value);
          const saved = value.workflow.payload;
          if (
            value.workflow.schema.attendance &&
            !saved.values.fullName &&
            value.workflow.version === 0
          ) {
            saved.values.fullName = [
              account.current?.first,
              account.current?.last,
            ]
              .filter(Boolean)
              .join(" ");
          }
          setPayload(saved);
          version.current = value.workflow.version;
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => abort.abort();
  }, [job.id, retry]);
  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
    scroll.current?.focus();
  }, [step]);
  function accept(next: CallWorkflow) {
    setDetail((current) =>
      current
        ? { ...current, workflow: next, requiresPlan: !next.canSend }
        : current,
    );
    version.current = next.version;
    setPayload(next.payload);
    setDirty(false);
  }
  async function save(submit = false) {
    if (!workflow || busy || locked) return false;
    setSaving(true);
    setErrors({});
    try {
      const next = await request<CallWorkflow>(
        "/jobs/" + job.id + (submit ? "/applications" : "/draft"),
        {
          method: submit ? "POST" : "PUT",
          body: { payload, version: version.current },
        },
      );
      if (alive.current) accept(next);
      if (submit) void app.refreshNotices();
      return true;
    } catch (e) {
      if (e instanceof APIError && e.status === 403) setGate(true);
      else
        setErrors({ form: e instanceof Error ? e.message : "ذخیره انجام نشد" });
      return false;
    } finally {
      if (alive.current) setSaving(false);
    }
  }
  async function close() {
    if (busy) return;
    if (dirty && !locked) {
      if (!(await save())) return;
    }
    onClose();
  }
  function change(key: string, value: string) {
    setPayload((p) => ({ ...p, values: { ...p.values, [key]: value } }));
    setDirty(true);
    setErrors({});
  }
  async function pick(field: CallField, selected: FileList | File[] | null) {
    if (!selected || locked || uploadBusy.current) return;
    uploadBusy.current = true;
    setUploads(1);
    setErrors({});
    const existing = payload.files[field.key] || [],
      limit =
        field.max + (revision && field.key === workflow?.revisionKey ? 5 : 0),
      added: Media[] = [];
    try {
      for (const file of Array.from(selected)) {
        if (existing.length + added.length >= limit)
          throw new Error("حداکثر " + fa(limit) + " فایل قابل انتخاب است");
        const max =
          field.type === "image"
            ? 2
            : field.type === "audio" || field.type === "file"
              ? 20
              : 50;
        if (file.size > max * 1048576)
          throw new Error("حجم فایل باید حداکثر " + fa(max) + " مگابایت باشد");
        const valid =
          field.type === "image"
            ? /\.(jpe?g|png)$/i
            : field.type === "video"
              ? /\.(mp4|webm|mov)$/i
              : field.type === "file"
                ? /\.pdf$/i
                : /\.(mp3|wav|m4a)$/i;
        if (!valid.test(file.name))
          throw new Error("فرمت فایل با نیازمندی مطابقت ندارد");
        setPendingUpload({ key: field.key, file });
        added.push(await upload(file, "catalog"));
      }
    } catch (e) {
      setErrors({
        [field.key]: e instanceof Error ? e.message : "بارگذاری فایل انجام نشد",
      });
    } finally {
      if (alive.current) {
        setPayload((p) => ({
          ...p,
          files: {
            ...p.files,
            [field.key]: [...(p.files[field.key] || []), ...added],
          },
        }));
        if (added.length) setDirty(true);
        setUploads(0);
        setPendingUpload(null);
      }
      uploadBusy.current = false;
    }
  }
  function remove(key: string, id: number) {
    setPayload((p) => ({
      ...p,
      files: {
        ...p.files,
        [key]: (p.files[key] || []).filter((m) => m.id !== id),
      },
    }));
    setDirty(true);
  }
  async function advance() {
    if (!workflow) return;
    if (workflow.status) {
      setStep("feedback");
      return;
    }
    if (!workflow.canSend) {
      setGate(true);
      return;
    }
    setUnlocked(true);
    setStep("submit");
  }
  async function send() {
    if (await save(true)) {
      if (attendance) {
        setStep("feedback");
      } else if (onSubmitted) {
        onSubmitted();
      } else {
        setStep("feedback");
      }
    }
  }
  const current = detail || job,
    label = (key: keyof JobResults["options"], value: string) =>
      options[key].find((o) => o.value === value)?.label || value;
  const facts = [
    ["گروه شغلی", label("groups", current.group)],
    ["موضوع فراخوان", label("types", current.type)],
    ["شهر", current.city],
    [
      "جنسیت",
      current.gender === "any"
        ? "بدون محدودیت"
        : label("genders", current.gender),
    ],
    ["سن", current.ages.map((age) => label("ages", age)).join("،")],
    ["تجربه", label("experience", current.experience)],
  ];
  const deadline = (
    <span
      className={
        "job-call-deadline" +
        (current.remainingDays === 1 ? " is-last-day" : "")
      }
    >
      {current.remainingDays === 1 ? (
        <>
          <i className="job-last-day-dot" />
          امروز آخرین فرصت
        </>
      ) : (
        <>{fa(current.remainingDays)} روز باقیمانده</>
      )}
    </span>
  );
  function inputField(field: CallField) {
    const items = payload.files[field.key] || [],
      restricted = locked || (revision && field.key !== workflow?.revisionKey),
      original = workflow?.submittedPayload?.files?.[field.key] || [];
    const limit =
        field.max + (revision && field.key === workflow?.revisionKey ? 5 : 0),
      image = field.type === "image",
      video = field.type === "video";
    if (field.type === "link")
      return (
        <div className="cf-field" key={field.key}>
          <label htmlFor={"cf-" + field.key}>
            {field.title}
            {field.min > 0 ? " *" : " (اختیاری)"}
          </label>
          <p>{field.hint}</p>
          <input
            className="input"
            id={"cf-" + field.key}
            type="url"
            dir="ltr"
            value={payload.values[field.key] || ""}
            disabled={restricted || busy}
            onChange={(e) => change(field.key, e.target.value)}
            placeholder="https://"
          />
        </div>
      );
    if (field.type === "file")
      return (
        <section className="cf-field cf-media-field" key={field.key}>
          <h3>
            {field.title}
            {field.min > 0 ? " *" : " (اختیاری)"}
          </h3>
          <p>{field.hint}</p>
          {!restricted && (
            <input
              type="file"
              id={"cf-" + field.key}
              accept="application/pdf"
              disabled={busy || items.length >= limit}
              onChange={(e) => {
                void pick(field, e.target.files);
                e.target.value = "";
              }}
            />
          )}
          {items.map((m) => (
            <div className="perm" key={m.id}>
              <Icon name="file-badge" />
              <a href={m.url} target="_blank" rel="noopener noreferrer">
                {m.name}
              </a>
              {!restricted && !original.some((o) => o.id === m.id) && (
                <button
                  className="icon-btn"
                  aria-label="حذف فایل"
                  onClick={() => remove(field.key, m.id)}
                >
                  <Icon name="trash-2" />
                </button>
              )}
            </div>
          ))}
          {errors[field.key] && <p role="alert">{errors[field.key]}</p>}
        </section>
      );
    if (field.type === "text")
      return (
        <div
          className={
            "cf-field" +
            (revision && field.key === workflow?.revisionKey
              ? " is-revision"
              : "")
          }
          key={field.key}
        >
          <label className="cf-field-title" htmlFor={"cf-" + field.key}>
            <span className="cf-title-text">{field.title}</span>
            <span className="cf-req-tag">الزامی</span>
          </label>
          <p>{field.hint}</p>
          <textarea
            className="textarea"
            id={"cf-" + field.key}
            data-testid={"call-input-" + field.key}
            maxLength={2500}
            rows={5}
            disabled={restricted || busy}
            value={payload.values[field.key] || ""}
            onChange={(e) => change(field.key, e.target.value)}
            placeholder="متن خود را اینجا بنویسید…"
          />
        </div>
      );
    return (
      <section
        key={field.key}
        className={
          "cf-field cf-media-field skill-media" +
          (errors[field.key] ? " has-error" : "") +
          (revision && field.key === workflow?.revisionKey
            ? " is-revision"
            : "")
        }
        data-call-media={field.key}
      >
        <div className="sec-head">
          <span className="s-ico">
            <Icon name={image ? "images" : video ? "video" : "audio-lines"} />
          </span>
          <div className="skill-media-heading">
            <h3>{field.title}</h3>
            <span className="skill-media-tag">
              {fa(field.min)} {image ? "عکس" : video ? "ویدئو" : "فایل صوتی"}{" "}
              الزامی
            </span>
          </div>
          <span className="count">
            {fa(items.length)} از {fa(limit)}
          </span>
        </div>
        <p>{field.hint}</p>
        {revision && field.key === workflow?.revisionKey && (
          <p className="cf-media-history-note">
            <Icon name="lock-keyhole" />
            فایل‌های قبلی حفظ می‌شوند؛ موارد تکمیلی جدید را اضافه کنید.
          </p>
        )}
        {!restricted && (
          <label
            className={
              "dropzone" + (items.length >= limit || busy ? " disabled" : "")
            }
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void pick(field, e.dataTransfer.files);
            }}
          >
            <span
              className="btn btn-file"
              role="button"
              tabIndex={busy || items.length >= limit ? -1 : 0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  document.getElementById("cf-" + field.key)?.click();
                }
              }}
            >
              <Icon name="plus" />
              انتخاب {image ? "تصویر" : video ? "ویدئو" : "فایل صوتی"}
            </span>
            <small>
              {image
                ? "JPG یا PNG · حداکثر ۲ مگابایت برای هر تصویر"
                : video
                  ? "MP4، WebM یا MOV · حداکثر ۵۰ مگابایت"
                  : "MP3، WAV یا M4A · حداکثر ۲۰ مگابایت"}
            </small>
            <input
              hidden
              type="file"
              id={"cf-" + field.key}
              data-testid={"call-file-" + field.key}
              accept={
                image
                  ? "image/jpeg,image/png"
                  : video
                    ? "video/mp4,video/webm,video/quicktime"
                    : ".mp3,.wav,.m4a"
              }
              multiple={limit > 1}
              disabled={busy || items.length >= limit}
              onChange={(e) => {
                void pick(field, e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        )}
        {errors[field.key] && (
          <div className="up-errors" role="alert">
            <div className="up-err">
              <Icon name="circle-alert" />
              {errors[field.key]}
            </div>
          </div>
        )}
        <div className="thumbs">
          {items.map((media) => {
            const sent = !!status && original.some((m) => m.id === media.id);
            return (
              <div className="thumb skill-media-thumb" key={media.id}>
                {image ? (
                  <img src={media.url} alt={media.projectTitle || media.name} />
                ) : video ? (
                  <video src={media.url} preload="metadata" muted playsInline />
                ) : (
                  <div className="cf-demo-video">
                    <Icon name="audio-lines" />
                    <small>{media.name}</small>
                  </div>
                )}
                <button
                  type="button"
                  className="media-preview-btn"
                  onClick={() => setPreview({ media, type: field.type })}
                  aria-label="پیش‌نمایش فایل"
                >
                  <Icon name={image ? "expand" : "play"} />
                </button>
                {!restricted && !sent ? (
                  <button
                    type="button"
                    className="t-del"
                    disabled={busy}
                    onClick={() => remove(field.key, media.id)}
                    aria-label="حذف فایل"
                  >
                    <Icon name="trash-2" />
                  </button>
                ) : (
                  <span className="cf-sent-media">
                    <Icon name="lock-keyhole" />
                    ارسال‌شده
                  </span>
                )}
                <div className="media-project-caption">
                  {!restricted && !sent && (
                    <button
                      type="button"
                      className="media-project-edit"
                      aria-label="ویرایش عنوان فایل"
                      onClick={(e) =>
                        setCaption({
                          key: field.key,
                          anchor: e.currentTarget,
                          id: media.id,
                          title: media.projectTitle || "",
                        })
                      }
                    >
                      <Icon name="pencil" />
                    </button>
                  )}
                  <span className="media-project-title">
                    {media.projectTitle}
                  </span>
                </div>
              </div>
            );
          })}
          {pendingUpload?.key === field.key && (
            <PendingUpload file={pendingUpload.file} />
          )}
        </div>
      </section>
    );
  }
  return (
    <>
      <Dialog
        id="jobDetailWrap"
        open
        onClose={() => void close()}
        busy={busy}
        wrapClass="job-detail-wrap"
        className="call-sheet"
        labelledBy="callSheetTitle"
        closeAttribute="data-close-job-detail"
        as="section"
      >
        <div className="sheet-grip" aria-hidden="true" />
        <header className="cf-head">
          <div>
            <span>
              <Icon name="megaphone" />
              فرصت همکاری
            </span>
            <h2 id="callSheetTitle">فراخوان و پیگیری درخواست</h2>
          </div>
          <div className="cf-head-actions">
            {workflow?.invited && (
              <span className="cf-status is-success">دعوت شده‌اید</span>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label="بستن فراخوان"
              data-testid="close-call-detail"
              onClick={() => void close()}
              disabled={busy}
            >
              <Icon name="x" />
            </button>
          </div>
        </header>
        <nav className="cf-steps" aria-label="مسیر درخواست فراخوان">
          {(["details", "submit", "feedback"] as const).map((key, i) => (
            <button
              type="button"
              key={key}
              data-testid={"call-stage-" + key}
              aria-current={step === key ? "step" : "false"}
              disabled={
                busy ||
                loading ||
                (key === "submit" && !unlocked && !status) ||
                (key === "feedback" && !status)
              }
              onClick={() => setStep(key)}
            >
              <Icon
                name={
                  i === 0 ? "file-text" : i === 1 ? "send" : "messages-square"
                }
              />
              <span>
                {i === 0
                  ? "جزئیات فراخوان"
                  : i === 1
                    ? attendance
                      ? "ثبت درخواست"
                      : "ارسال جزئیات"
                    : "بازخورد"}
              </span>
              {i === 1 && !!status && <Icon name="check" />}
            </button>
          ))}
        </nav>
        <div
          className="cf-scroll"
          id="callCanvasBody"
          tabIndex={-1}
          ref={scroll}
          aria-busy={loading}
        >
          {loading ? (
            <div className="job-details-loading" role="status">
              <span className="jobs-spinner" />
              در حال دریافت جزئیات…
            </div>
          ) : error ? (
            <div className="cf-form-error" role="alert">
              {error}
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setError("");
                  setLoading(true);
                  setRetry((n) => n + 1);
                }}
              >
                تلاش دوباره
              </button>
            </div>
          ) : (
            <>
              {errors.form && (
                <p className="cf-form-error" role="alert">
                  {errors.form}
                </p>
              )}
              {step === "details" ? (
                <div className="cf-details">
                  <figure className="cf-art">
                    <div className="job-detail-visual">
                      <img
                        src={current.image}
                        alt={current.title}
                        width={480}
                        height={640}
                        data-testid="call-detail-image"
                      />
                      <div className="job-detail-deadline">{deadline}</div>
                    </div>
                  </figure>
                  <div className="cf-copy">
                    <div className="job-detail-heading">
                      <div className="job-detail-project">
                        <span>پروژه</span>
                        <b>{workflow?.project}</b>
                      </div>
                      <h2 id="jobDetailTitle" data-testid="call-detail-title">
                        {current.title}
                      </h2>
                      <div className="job-detail-organizer">
                        <Icon name="building-2" />
                        <span>برگزارکننده: {detail?.organizer}</span>
                      </div>
                    </div>
                    <dl className="job-detail-facts">
                      {facts.map(([title, value]) => (
                        <div key={title}>
                          <dt>{title}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <section className="job-detail-intro">
                      <h3>معرفی کوتاه</h3>
                      <p>{detail?.description}</p>
                    </section>
                  </div>
                  <section
                    className="cf-requirements"
                    data-testid="call-requirements"
                  >
                    <div className="cf-section-title">
                      <Icon name={attendance ? "ticket" : "clipboard-list"} />
                      <h3>
                        {attendance ? "شرایط ثبت حضور" : "نیازمندی‌های ارسال"}
                      </h3>
                    </div>
                    <p>{workflow?.schema.note}</p>
                    <ul>
                      {(attendance
                        ? [
                            "نام و شماره تماس برای هماهنگی",
                            "تأیید شرایط حضور در فراخوان",
                          ]
                        : fields.map((f) => f.title + "؛ " + f.hint)
                      ).map((text) => (
                        <li key={text}>
                          <Icon name="check" />
                          <span>{text}</span>
                        </li>
                      ))}
                    </ul>
                    {attendance && (
                      <div className="cf-cost">
                        <Icon name="wallet" />
                        <span>هزینه شرکت</span>
                        <b>
                          {workflow?.schema.fee
                            ? amount(workflow.schema.fee)
                            : "رایگان"}
                        </b>
                      </div>
                    )}
                  </section>
                </div>
              ) : step === "submit" ? (
                <div className="cf-workspace cf-submit-workspace">
                  <form
                    id="callApplicationForm"
                    className="cf-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send();
                    }}
                  >
                    {revision && (
                      <div className="cf-notice">
                        <Icon name="message-circle-more" />
                        موارد مشخص‌شده را با توجه به درخواست برگزارکننده تکمیل و
                        دوباره ارسال کنید.
                      </div>
                    )}
                    {attendance ? (
                      <>
                        <div className="cf-registration-grid">
                          {[
                            ["fullName", "نام و نام خانوادگی"],
                            ["phone", "شماره تماس"],
                          ].map(([key, title]) => (
                            <div className="cf-field" key={key}>
                              <label
                                className="cf-field-title"
                                htmlFor={"cf-" + key}
                              >
                                {title}
                                <span>الزامی</span>
                              </label>
                              <input
                                className="input"
                                id={"cf-" + key}
                                data-testid={
                                  key === "fullName"
                                    ? "call-registration-name"
                                    : "call-registration-phone"
                                }
                                inputMode={key === "phone" ? "tel" : "text"}
                                disabled={locked || busy}
                                value={payload.values[key] || ""}
                                maxLength={key === "phone" ? 20 : 200}
                                readOnly
                                aria-readonly="true"
                              />
                              <small className="cf-field-hint">
                                <Icon name="lock" />
                                {key === "fullName"
                                  ? "از اطلاعات پروفایل شما"
                                  : "شماره موبایل ثبت‌شده در پروفایل"}
                              </small>
                            </div>
                          ))}
                        </div>
                        <div className="cf-event-brief">
                          <Icon name="ticket" />
                          <div>
                            <b>
                              {workflow?.schema.fee
                                ? "ثبت درخواست، سپس اعلام اطلاعات پرداخت"
                                : "ثبت درخواست حضور رایگان"}
                            </b>
                            <p>{workflow?.schema.note}</p>
                            <strong>
                              {workflow?.schema.fee
                                ? amount(workflow.schema.fee)
                                : "بدون هزینه شرکت"}
                            </strong>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="cf-materials">
                        {fields.map(inputField)}
                      </div>
                    )}
                    <div className="cf-field">
                      <label className="cf-field-title" htmlFor="cf-notes">
                        توضیحات تکمیلی<span>اختیاری</span>
                      </label>
                      <textarea
                        id="cf-notes"
                        className="textarea"
                        rows={3}
                        maxLength={2500}
                        value={payload.values.notes || ""}
                        disabled={locked || busy}
                        onChange={(e) => change("notes", e.target.value)}
                      />
                    </div>
                    {attendance && (
                      <label className="cf-consent">
                        <input
                          type="checkbox"
                          data-testid="call-registration-consent"
                          disabled={locked || busy}
                          checked={!!payload.consent}
                          onChange={(e) => {
                            setPayload((p) => ({
                              ...p,
                              consent: e.target.checked,
                            }));
                            setDirty(true);
                          }}
                        />
                        <span>
                          شرایط حضور
                          {workflow?.schema.fee ? " و هزینه اعلام‌شده" : ""} را
                          مطالعه کردم و درخواست ثبت حضور دارم.
                        </span>
                      </label>
                    )}
                    {uploads > 0 && (
                      <div role="status" className="cf-notice">
                        <span className="jobs-spinner" />
                        در حال بارگذاری فایل…
                      </div>
                    )}
                    {!locked && (
                      <p className="cf-local-media-note">
                        {dirty
                          ? "تغییرات ذخیره‌نشده دارید. پیش‌نویس هنگام بستن ذخیره می‌شود."
                          : "پیش‌نویس شما روی سرور ذخیره شده است."}{" "}
                        <button
                          type="button"
                          className="btn"
                          disabled={busy || !dirty}
                          onClick={() => void save()}
                        >
                          ذخیره پیش‌نویس
                        </button>
                      </p>
                    )}
                  </form>
                </div>
              ) : (
                <div className="cf-workspace cf-feedback-workspace">
                  <div className="cf-feedback">
                    <div className="cf-form-heading">
                      <div>
                        <h3>بازخورد و پیگیری</h3>
                        <p>
                          {status === "pending"
                            ? "در انتظار پاسخ برگزارکننده"
                            : "گفت‌وگو و پیگیری مستقیم با برگزارکننده فراخوان"}
                        </p>
                      </div>
                      <span
                        className={
                          "cf-status " +
                          (["accepted", "paid"].includes(status)
                            ? "is-success"
                            : "is-waiting")
                        }
                      >
                        {status === "pending"
                          ? "در انتظار پاسخ"
                          : status === "revision"
                            ? "نیازمند تکمیل"
                            : status === "payment"
                              ? "در انتظار پرداخت"
                              : "پذیرفته شده"}
                      </span>
                    </div>
                    <ol
                      className="cf-timeline"
                      data-testid="call-feedback-timeline"
                    >
                      {workflow?.events.map((event) => (
                        <li
                          className={
                            "cf-timeline-item " +
                            (["accepted", "paid"].includes(event.kind)
                              ? "is-success"
                              : event.kind === "revision"
                                ? "is-pending"
                                : "")
                          }
                          key={event.id}
                        >
                          <span className="cf-timeline-icon">
                            <Icon
                              name={
                                event.kind === "revision"
                                  ? "message-circle-more"
                                  : event.kind === "submitted"
                                    ? "send"
                                    : "badge-check"
                              }
                            />
                          </span>
                          <div className="cf-timeline-content">
                            <div className="cf-timeline-meta">
                              <span>{event.actor}</span>
                              <time>{formatDate(event.createdAt)}</time>
                            </div>
                            <h4>{event.message}</h4>
                          </div>
                        </li>
                      ))}
                    </ol>
                    {revision && (
                      <button
                        type="button"
                        className="btn"
                        data-testid="revise-call"
                        onClick={() => {
                          setUnlocked(true);
                          setStep("submit");
                        }}
                      >
                        تکمیل موارد درخواستی
                      </button>
                    )}
                    {status === "pending" && (
                      <div className="cf-pending-response">
                        <Icon name="clock-3" />
                        <h4>درخواست شما در انتظار بررسی است</h4>
                        <p>
                          پس از اعلام نظر برگزارکننده، نتیجه و موارد تکمیلی در
                          همین بخش نمایش داده می‌شوند.
                        </p>
                      </div>
                    )}
                    {status === "payment" && (
                      <div className="cf-payment">
                        <div>
                          <span>مبلغ</span>
                          <b>{amount(workflow?.schema.fee || 0)}</b>
                        </div>
                        <p>پرداخت واقعی هنوز متصل نیست.</p>
                      </div>
                    )}
                    {["accepted", "paid"].includes(status) && (
                      <section className="cf-contact">
                        <div className="cf-section-title">
                          <Icon name="contact" />
                          <h3>اطلاعات تماس و هماهنگی</h3>
                        </div>
                        <p>
                          زمان و اطلاعات هماهنگی پس از اعلام برگزارکننده نمایش
                          داده می‌شود.
                        </p>
                        <dl>
                          <div>
                            <dt>برگزارکننده</dt>
                            <dd>{detail?.organizer}</dd>
                          </div>
                          <div>
                            <dt>محل / زمان حضور</dt>
                            <dd>با هماهنگی برگزارکننده اعلام می‌شود.</dd>
                          </div>
                        </dl>
                      </section>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        <footer className="cf-footer">
          <span className="cf-footer-note">
            <Icon name={workflow?.invited ? "mail-check" : "lock-keyhole"} />
            {workflow?.invited
              ? "دعوت مستقیم برگزارکننده"
              : "اطلاعات فقط برای این فراخوان"}
          </span>
          <div className="cf-footer-actions">
            {step === "details" ? (
              <>
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() => void close()}
                >
                  بستن
                </button>
                <button
                  className="btn cf-primary"
                  type="button"
                  data-apply-job={job.id}
                  data-testid="apply-call"
                  disabled={loading || !!error || busy}
                  onClick={() => void advance()}
                >
                  <Icon name={status ? "messages-square" : "arrow-left"} />
                  {status ? "مشاهده بازخورد" : "ارسال درخواست"}
                </button>
              </>
            ) : step === "submit" ? (
              <>
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() => setStep("details")}
                >
                  بازگشت
                </button>
                {locked ? (
                  <button
                    type="button"
                    className="btn cf-primary"
                    onClick={() => setStep("feedback")}
                  >
                    مشاهده بازخورد
                  </button>
                ) : (
                  <button
                    form="callApplicationForm"
                    type="submit"
                    data-testid="submit-call-details"
                    className="btn cf-primary"
                    disabled={busy}
                  >
                    <Icon name="send" />
                    {saving
                      ? "در حال ارسال…"
                      : revision
                        ? "ارسال مجدد"
                        : attendance
                          ? "ثبت درخواست"
                          : "ارسال جزئیات"}
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() => setStep("submit")}
                >
                  مشاهده {attendance ? "درخواست" : "جزئیات"} ارسالی
                </button>
                <button
                  className="btn cf-primary"
                  type="button"
                  onClick={() => void close()}
                  disabled={busy}
                >
                  بستن
                </button>
              </>
            )}
          </div>
        </footer>
        {caption && (
          <CallCaptionEditor
            item={{
              id: caption.id,
              url: "",
              name: "",
              done: true,
              projectTitle: caption.title,
            }}
            anchor={caption.anchor}
            onClose={() => setCaption(null)}
            onSave={(title) => {
              setPayload((p) => ({
                ...p,
                files: {
                  ...p.files,
                  [caption.key]: (p.files[caption.key] || []).map((m) =>
                    m.id === caption.id ? { ...m, projectTitle: title } : m,
                  ),
                },
              }));
              setDirty(true);
            }}
          />
        )}
      </Dialog>
      <Dialog
        id="jobRequestGate"
        open={gate}
        onClose={() => setGate(false)}
        wrapClass="cf-plan-gate"
        className="modal job-request-message skill-upgrade"
        labelledBy="jobRequestGateTitle"
        closeAttribute="data-close-job-gate"
        as="section"
      >
        <div className="modal-body">
          <span className="upgrade-icon">
            <Icon name="crown" />
          </span>
          <h2 id="jobRequestGateTitle">ارسال درخواست با ارتقای پلن</h2>
          <p>
            {app.me?.plan === "expired"
              ? "اعتبار پلن شما به پایان رسیده و پروفایل شما در حالت رایگان است. برای ارسال درخواست در این فراخوان، پلن خود را تمدید کنید."
              : "شما از پروفایل رایگان استفاده می‌کنید. برای ارسال درخواست در این فراخوان، پلن خود را ارتقا دهید."}
          </p>
          <p className="cf-gate-note">
            اگر برگزارکننده شما را دعوت کند، بدون ارتقای پلن می‌توانید
            نیازمندی‌ها را ارسال کنید.
          </p>
        </div>
        <div className="modal-foot">
          <Link href="/plans" className="btn btn-accent" onClick={onClose}>
            {app.me?.plan === "expired" ? "تمدید پلن" : "ارتقای پلن"}
            <Icon name="arrow-up-left" />
          </Link>
          <button type="button" className="btn" onClick={() => setGate(false)}>
            انصراف
          </button>
        </div>
      </Dialog>
      <Dialog
        id="callMediaPreview"
        open={!!preview}
        onClose={() => setPreview(null)}
        wrapClass="skill-preview-wrap cf-preview-wrap"
        className="modal skill-preview"
        labelledBy="callMediaPreviewTitle"
        closeAttribute="data-close-call-preview"
        as="section"
      >
        <div className="modal-head">
          <h3 id="callMediaPreviewTitle">
            {preview?.media.projectTitle || "پیش‌نمایش فایل"}
          </h3>
          <button
            type="button"
            className="icon-btn"
            aria-label="بستن پیش‌نمایش"
            onClick={() => setPreview(null)}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="skill-preview-content">
          {preview &&
            (preview.type === "image" ? (
              <img
                src={preview.media.url}
                alt={preview.media.projectTitle || preview.media.name}
              />
            ) : preview.type === "video" ? (
              <video
                key={preview.media.id}
                src={preview.media.url}
                controls
                playsInline
              />
            ) : (
              <audio key={preview.media.id} src={preview.media.url} controls />
            ))}
        </div>
      </Dialog>
    </>
  );
}
