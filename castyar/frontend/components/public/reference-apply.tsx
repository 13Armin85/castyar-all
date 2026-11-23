"use client";
import Link from "next/link";
import { useState, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { APIError, request, upload } from "@/lib/api";
import type {
  CallField,
  CallPayload,
  CallWorkflow,
  JobDetail,
} from "@/lib/jobs";
import type { Media } from "@/lib/types";
import { siteNumber } from "@/lib/public-site";
import { Dialog } from "../dialog";
import { Icon } from "../icon";
import { useApp } from "../app-provider";
import { PendingUpload } from "../upload-progress";

const empty = (): CallPayload => ({ values: {}, files: {}, consent: false });

/** Same public apply dialog as the ZIP; private workflow and uploads use the existing Go API. */
export function ReferenceApplyButton({ id }: { id: number }) {
  const app = useApp(),
    router = useRouter(),
    path = usePathname();
  const [open, setOpen] = useState(false),
    [detail, setDetail] = useState<JobDetail | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [success, setSuccess] = useState(false),
    [payload, setPayload] = useState<CallPayload>(empty),
    [specialty, setSpecialty] = useState(0),
    [pending, setPending] = useState<{ key: string; file: File } | null>(null);
  const version = useRef(0),
    operation = useRef(false),
    dirty = useRef(false);
  const workflow = detail?.workflow,
    fields = workflow?.schema.fields || [],
    revision = workflow?.status === "revision",
    locked = !!workflow?.status && !revision;
  const specialties = app.specialties.filter((s) => s.status === "submitted");
  async function start() {
    if (app.phase !== "ready") {
      router.push("/login?next=" + encodeURIComponent(path));
      return;
    }
    setOpen(true);
    setLoading(true);
    setError("");
    setSuccess(false);
    setDetail(null);
    dirty.current = false;
    try {
      const data = await request<JobDetail>(`/jobs/${id}`);
      setDetail(data);
      setPayload(data.workflow.payload || empty());
      version.current = data.workflow.version;
      setSpecialty(
        specialties.find((s) => s.group === data.group)?.id ||
          specialties[0]?.id ||
          0,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "دریافت فراخوان ممکن نشد");
    } finally {
      setLoading(false);
    }
  }
  function change(key: string, value: string) {
    setPayload((p) => ({ ...p, values: { ...p.values, [key]: value } }));
    dirty.current = true;
    setError("");
  }
  function fileLimit(field: CallField) {
    return (
      field.max + (revision && field.key === workflow?.revisionKey ? 5 : 0)
    );
  }
  async function pick(field: CallField, files: FileList | null) {
    if (!files || operation.current || locked) return;
    operation.current = true;
    setBusy(true);
    setError("");
    const added: Media[] = [];
    const count = payload.files[field.key]?.length || 0;
    try {
      for (const file of Array.from(files)) {
        if (count + added.length >= fileLimit(field))
          throw new Error(
            `حداکثر ${siteNumber(fileLimit(field))} فایل قابل انتخاب است`,
          );
        const max =
          field.type === "image" ? 2 : field.type === "video" ? 50 : 20;
        if (file.size > max * 1048576)
          throw new Error(
            `حجم فایل باید حداکثر ${siteNumber(max)} مگابایت باشد`,
          );
        const valid =
          field.type === "image"
            ? /\.(jpe?g|png)$/i
            : field.type === "video"
              ? /\.(mp4|webm|mov)$/i
              : field.type === "audio"
                ? /\.(mp3|wav|m4a)$/i
                : /\.pdf$/i;
        if (!valid.test(file.name))
          throw new Error("فرمت فایل با نیازمندی فراخوان مطابقت ندارد");
        setPending({ key: field.key, file });
        added.push(await upload(file, "catalog"));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "بارگذاری فایل انجام نشد");
    } finally {
      if (added.length) {
        setPayload((p) => ({
          ...p,
          files: {
            ...p.files,
            [field.key]: [...(p.files[field.key] || []), ...added],
          },
        }));
        dirty.current = true;
      }
      setPending(null);
      setBusy(false);
      operation.current = false;
    }
  }
  async function save(submit: boolean) {
    if (!workflow || operation.current || locked) return false;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await request<CallWorkflow>(
        `/jobs/${id}/${submit ? "applications" : "draft"}`,
        {
          method: submit ? "POST" : "PUT",
          body: { payload, version: version.current },
        },
      );
      setDetail((d) => (d ? { ...d, workflow: next } : d));
      setPayload(next.payload);
      version.current = next.version;
      dirty.current = false;
      if (submit) {
        setSuccess(true);
        await app.refreshNotices();
        router.refresh();
      }
      return true;
    } catch (e) {
      setError(
        e instanceof APIError && e.status === 409
          ? e.message + " برای دریافت نسخه جدید، فرم را دوباره باز کنید."
          : e instanceof Error
            ? e.message
            : "ذخیره انجام نشد",
      );
      return false;
    } finally {
      setBusy(false);
      operation.current = false;
    }
  }
  async function close() {
    if (busy) return;
    if (dirty.current && workflow?.canSend && !locked && !success) {
      if (!(await save(false))) return;
    }
    setOpen(false);
  }
  function fieldInput(field: CallField) {
    const disabled =
      busy || locked || (revision && field.key !== workflow?.revisionKey);
    if (field.type === "text" || field.type === "link")
      return (
        <div className="f-field" key={field.key}>
          <label htmlFor={`public-apply-${id}-${field.key}`}>
            {field.title}
            {field.min > 0 ? " *" : " (اختیاری)"}
          </label>
          {field.type === "link" ? (
            <input
              className="input"
              type="url"
              dir="ltr"
              id={`public-apply-${id}-${field.key}`}
              disabled={disabled}
              value={payload.values[field.key] || ""}
              onChange={(e) => change(field.key, e.target.value)}
              placeholder="https://"
              maxLength={2500}
            />
          ) : (
            <textarea
              className="textarea"
              id={`public-apply-${id}-${field.key}`}
              disabled={disabled}
              value={payload.values[field.key] || ""}
              onChange={(e) => change(field.key, e.target.value)}
              maxLength={2500}
            />
          )}
          <small className="muted">
            {field.hint}
            {field.maxWords
              ? ` · حداکثر ${siteNumber(field.maxWords)} کلمه`
              : ""}
          </small>
        </div>
      );
    const files = payload.files[field.key] || [],
      original = workflow?.submittedPayload?.files?.[field.key] || [];
    return (
      <div className="f-field" key={field.key}>
        <label>
          {field.title}
          {field.min > 0 ? " *" : " (اختیاری)"}
        </label>
        <label
          className="drop"
          htmlFor={`public-apply-${id}-${field.key}`}
          style={{ position: "relative", opacity: disabled ? 0.6 : 1 }}
        >
          <Icon name="upload" />
          <span>برای انتخاب فایل کلیک کنید</span>
          <small className="muted">{field.hint}</small>
          <input
            id={`public-apply-${id}-${field.key}`}
            type="file"
            multiple={field.max > 1}
            accept={
              field.type === "image"
                ? "image/jpeg,image/png"
                : field.type === "video"
                  ? "video/mp4,video/webm,video/quicktime"
                  : field.type === "audio"
                    ? "audio/mpeg,audio/wav,audio/mp4"
                    : "application/pdf"
            }
            disabled={disabled || files.length >= fileLimit(field)}
            style={{
              position: "absolute",
              inset: 0,
              opacity: 0,
              width: "100%",
              height: "100%",
              cursor: disabled ? "default" : "pointer",
            }}
            onChange={(e) => {
              void pick(field, e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        {pending?.key === field.key && <PendingUpload file={pending.file} />}
        <div className="gal">
          {files.map((media) => (
            <div key={media.id} className="card" style={{ padding: 12 }}>
              {field.type === "image" ? (
                <img src={media.url} alt={media.name} />
              ) : field.type === "video" ? (
                <video
                  controls
                  preload="metadata"
                  src={media.url}
                  style={{ maxWidth: "100%" }}
                />
              ) : field.type === "audio" ? (
                <audio
                  controls
                  preload="none"
                  src={media.url}
                  style={{ maxWidth: "100%" }}
                />
              ) : (
                <a href={media.url} target="_blank" rel="noopener noreferrer">
                  {media.name}
                </a>
              )}
              {!disabled && !original.some((o) => o.id === media.id) && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`حذف ${media.name}`}
                  onClick={() => {
                    setPayload((p) => ({
                      ...p,
                      files: {
                        ...p.files,
                        [field.key]: (p.files[field.key] || []).filter(
                          (m) => m.id !== media.id,
                        ),
                      },
                    }));
                    dirty.current = true;
                  }}
                >
                  <Icon name="trash-2" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }
  const payable = !!workflow?.schema.fee;
  return (
    <>
      <button className="btn btn-accent btn-lg" onClick={() => void start()}>
        <Icon name="send" />
        ارسال درخواست
      </button>
      <Dialog
        id={`reference-apply-${id}`}
        open={open}
        onClose={() => void close()}
        busy={busy}
        labelledBy={`reference-apply-title-${id}`}
        className="modal wide"
        closeAttribute="data-close-apply"
      >
        <div className="modal-head">
          <div>
            <h3 id={`reference-apply-title-${id}`}>ارسال درخواست</h3>
            {detail && <p>{detail.title}</p>}
          </div>
          <button
            className="icon-btn"
            aria-label="بستن"
            disabled={busy}
            onClick={() => void close()}
          >
            <Icon name="x" />
          </button>
        </div>
        {success ? (
          <>
            <div className="up-body">
              <div className="success" style={{ padding: "10px 0" }}>
                <div className="ring">
                  <Icon name="check" />
                </div>
              </div>
              <h3>درخواست شما ارسال شد</h3>
              <p>
                درخواست روی سرور ثبت شد. وضعیت بررسی در پنل کاربری در دسترس است.
              </p>
            </div>
            <div className="modal-foot">
              <button className="btn" onClick={() => setOpen(false)}>
                بستن
              </button>
              <Link prefetch={false} href="/my-jobs" className="btn btn-accent">
                <Icon name="bookmark-check" />
                پیگیری در پنل کاربری
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="modal-body apply-step">
              {loading ? (
                <p role="status">در حال دریافت اطلاعات…</p>
              ) : error && !detail ? (
                <>
                  <p role="alert">{error}</p>
                  <button className="btn" onClick={() => void start()}>
                    دریافت دوباره
                  </button>
                </>
              ) : locked ? (
                <>
                  <p>درخواست شما قبلاً ثبت شده است.</p>
                  <Link prefetch={false} href="/my-jobs" className="btn">
                    پیگیری درخواست
                  </Link>
                </>
              ) : workflow && !workflow.canSend ? (
                <>
                  <p>
                    ارسال درخواست ویژه اعضای نقره‌ای و طلایی است. دعوت مستقیم
                    برگزارکننده نیاز به پلن ندارد.
                  </p>
                  <Link
                    prefetch={false}
                    href="/membership"
                    className="btn btn-accent"
                  >
                    مشاهده پلن‌ها
                  </Link>
                </>
              ) : payable ? (
                <p className="notice">
                  ثبت‌نام پولی تا تنظیم درگاه پرداخت غیرفعال است.
                </p>
              ) : (
                detail &&
                workflow && (
                  <form
                    id={`public-apply-form-${id}`}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void save(true);
                    }}
                  >
                    {!workflow.schema.attendance && specialties.length > 0 && (
                      <div className="f-field">
                        <label>با کدام تخصص درخواست می‌دهید؟</label>
                        <div className="opt-list">
                          {specialties.map((s) => (
                            <button
                              type="button"
                              key={s.id}
                              className={specialty === s.id ? "on" : ""}
                              disabled={busy}
                              onClick={() => {
                                setSpecialty(s.id);
                                const title = (s.roles || []).join("، ");
                                change(
                                  "notes",
                                  `تخصص انتخاب‌شده: ${title || s.group}\n${(payload.values.notes || "").replace(/^تخصص انتخاب‌شده:.*\n/, "")}`,
                                );
                              }}
                            >
                              {s.images[0]?.url && (
                                <img src={s.images[0].url} alt="" />
                              )}
                              <span>
                                <b>
                                  {s.roles.join("، ") ||
                                    app.catalog?.groups.find(
                                      (g) => g.id === s.group,
                                    )?.label ||
                                    s.group}
                                </b>
                                <small>
                                  {siteNumber(s.images.length)} عکس ·{" "}
                                  {siteNumber(s.videos.length)} ویدئو
                                </small>
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {workflow.schema.attendance && (
                      <>
                        {["fullName", "phone"].map((key) => (
                          <div className="f-field" key={key}>
                            <label htmlFor={`public-apply-${id}-${key}`}>
                              {key === "fullName"
                                ? "نام و نام خانوادگی"
                                : "شماره موبایل"}
                            </label>
                            <input
                              id={`public-apply-${id}-${key}`}
                              className="input"
                              value={payload.values[key] || ""}
                              readOnly
                            />
                          </div>
                        ))}
                        <label className="site-consent">
                          <input
                            type="checkbox"
                            required
                            checked={payload.consent}
                            onChange={(e) => {
                              setPayload((p) => ({
                                ...p,
                                consent: e.target.checked,
                              }));
                              dirty.current = true;
                            }}
                          />
                          شرایط حضور در فراخوان را مطالعه کرده‌ام و تأیید
                          می‌کنم.
                        </label>
                      </>
                    )}
                    {fields.map(fieldInput)}
                    <div className="f-field">
                      <label htmlFor={`public-apply-${id}-notes`}>
                        توضیح کوتاه برای برگزارکننده
                      </label>
                      <textarea
                        className="textarea"
                        id={`public-apply-${id}-notes`}
                        disabled={busy}
                        placeholder="چرا برای این نقش مناسب هستید؟"
                        maxLength={2500}
                        value={payload.values.notes || ""}
                        onChange={(e) => change("notes", e.target.value)}
                      />
                    </div>
                    {workflow.schema.note && (
                      <p className="muted">{workflow.schema.note}</p>
                    )}
                    {error && <p role="alert">{error}</p>}
                  </form>
                )
              )}
            </div>
            <div className="modal-foot">
              <button
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => void close()}
              >
                انصراف
              </button>
              {workflow?.canSend && !locked && !payable && (
                <button
                  className="btn btn-accent"
                  disabled={busy || loading}
                  form={`public-apply-form-${id}`}
                  type="submit"
                >
                  <Icon name={busy ? "loader-circle" : "send"} />
                  {busy ? "در حال ارسال…" : "ثبت نهایی درخواست"}
                </button>
              )}
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}
