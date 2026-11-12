"use client";
import { useEffect, useRef, useState } from "react";
import { useApp } from "./app-provider";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { ExpiredBanner } from "./expired-banner";
import { DashboardPage } from "./dashboard-page";
import { request, upload } from "@/lib/api";
import { fa, PROVINCES } from "@/lib/content";
import type { Media } from "@/lib/types";
interface Member {
  name: string;
  pid: string;
}
interface Group {
  name: string;
  year: number;
  topic: string;
  city: string;
  instagram: string;
  travel: boolean;
  cover: Media[];
  images: Media[];
  videos: Media[];
  members: Member[];
  agreed: boolean;
  status: string;
  version: number;
}
const topics = [
  "تئاتر",
  "موسیقی",
  "نمایش خیابانی",
  "رقص و حرکات موزون",
  "فیلم کوتاه",
  "عروسکی",
  "نقالی و نمایش سنتی",
  "کمدی و استندآپ",
];
const steps = [
  "اطلاعات گروه هنری",
  "نمونه کارها",
  "معرفی اعضا",
  "وضعیت انتشار",
];
const blank = (): Group => ({
  name: "",
  year: 0,
  topic: "",
  city: "",
  instagram: "",
  travel: false,
  cover: [],
  images: [],
  videos: [],
  members: [],
  agreed: false,
  status: "",
  version: 0,
});
export function GroupsPage() {
  const app = useApp(),
    [group, setGroup] = useState<Group | null>(null),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(false),
    [draft, setDraft] = useState<Group | null>(null),
    [step, setStep] = useState(1),
    [maxStep, setMaxStep] = useState(1),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [member, setMember] = useState<Member | null>(null),
    [memberIndex, setMemberIndex] = useState<number | null>(null);
  const fileBusy = useRef(false),
    expired = app.me?.plan === "expired",
    allowed = app.entitlements.canManageGroups;
  const leader = (app.account.first + " " + app.account.last).trim(),
    year = Number(
      new Intl.DateTimeFormat("en-US-u-ca-persian", {
        year: "numeric",
        timeZone: "Asia/Tehran",
      })
        .formatToParts(new Date())
        .find((part) => part.type === "year")?.value || "1405",
    );
  useEffect(() => {
    if (app.phase !== "ready" || (!allowed && !expired)) return;
    let active = true;
    request<Group | null>("/groups")
      .then((data) => {
        if (active) {
          setGroup(data);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) {
          setError(true);
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [app.phase, allowed, expired]);
  const edit = (patch: Partial<Group>) =>
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  function open() {
    setDraft(group ? { ...structuredClone(group), agreed: false } : blank());
    setStep(1);
    setMaxStep(1);
    setMember(null);
    setMemberIndex(null);
  }
  async function addFiles(key: "cover" | "images" | "videos", files: File[]) {
    if (!draft || fileBusy.current) return;
    const limit = key === "cover" ? 1 : key === "images" ? 20 : 10;
    if (files.length + draft[key].length > limit) {
      app.toast(`حداکثر ${fa(limit)} فایل مجاز است.`);
      return;
    }
    fileBusy.current = true;
    setUploading(true);
    try {
      for (const file of files) {
        const video = key === "videos",
          types = video
            ? ["video/mp4", "video/webm", "video/quicktime"]
            : ["image/jpeg", "image/png"];
        if (
          !types.includes(file.type) ||
          file.size > (video ? 50 : 2) * 1024 * 1024
        ) {
          app.toast(`نوع یا حجم فایل ${file.name} مجاز نیست.`);
          continue;
        }
        const media = await upload(file, video ? "videos" : "images");
        setDraft((prev) =>
          prev ? { ...prev, [key]: [...prev[key], media] } : prev,
        );
      }
    } catch (e) {
      app.report(e);
    } finally {
      fileBusy.current = false;
      setUploading(false);
    }
  }
  function canContinue() {
    if (!draft || busy || uploading) return false;
    if (step === 1)
      return !!(draft.name.trim() && draft.year && draft.topic && draft.city);
    if (step === 2) return draft.cover.length === 1 && draft.images.length > 0;
    if (step === 3) return member === null;
    return draft.agreed;
  }
  async function next() {
    if (!draft || !canContinue()) return;
    if (step < 4) {
      setStep(step + 1);
      setMaxStep(Math.max(maxStep, step + 1));
      return;
    }
    setBusy(true);
    try {
      const saved = await request<Group>("/groups", {
        method: "PUT",
        body: draft,
      });
      setGroup(saved);
      setDraft(null);
      app.toast(
        "اطلاعات گروه هنری ارسال شد و در انتظار بررسی کارشناسان است.",
        "circle-check-big",
      );
    } catch (e) {
      app.report(e);
    } finally {
      setBusy(false);
    }
  }
  function mediaBlock(
    key: "cover" | "images" | "videos",
    title: string,
    tag: string,
  ) {
    if (!draft) return null;
    const video = key === "videos",
      limit = key === "cover" ? 1 : video ? 10 : 20;
    return (
      <section className="wizard-section skill-media">
        <div className="sec-head">
          <span className="s-ico">
            <Icon name={video ? "video" : "images"} />
          </span>
          <div className="skill-media-heading">
            <h3>{title}</h3>
            <span className="skill-media-tag">{tag}</span>
          </div>
          <span className="count">
            {fa(draft[key].length)} از {fa(limit)}
          </span>
        </div>
        <label
          className={`dropzone${draft[key].length >= limit ? " disabled" : ""}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!uploading)
              void addFiles(key, Array.from(e.dataTransfer.files));
          }}
        >
          <span className="btn btn-file">
            <Icon name="plus" />
            انتخاب {video ? "ویدئو" : "تصویر"}
          </span>
          <small>
            {video
              ? "MP4، WebM یا MOV · حداکثر ۵۰ مگابایت"
              : "JPG یا PNG · حداکثر ۲ مگابایت"}
          </small>
          <input
            type="file"
            aria-label={title}
            accept={
              video
                ? "video/mp4,video/webm,video/quicktime"
                : "image/jpeg,image/png"
            }
            multiple={key !== "cover"}
            hidden
            disabled={uploading || draft[key].length >= limit}
            onChange={(e) => {
              void addFiles(key, Array.from(e.target.files || []));
              e.target.value = "";
            }}
          />
        </label>
        <div
          className={`thumbs${key === "cover" ? " group-cover-thumbs" : ""}`}
        >
          {draft[key].map((m) => (
            <div key={m.id} className="thumb skill-media-thumb">
              {video ? (
                <video src={m.url} preload="metadata" controls playsInline />
              ) : (
                <img src={m.url} alt={m.name} />
              )}
              <button
                type="button"
                className="t-del"
                aria-label={`حذف ${m.name}`}
                disabled={uploading}
                onClick={() =>
                  edit({ [key]: draft[key].filter((x) => x.id !== m.id) })
                }
              >
                <Icon name="trash-2" />
              </button>
            </div>
          ))}
        </div>
      </section>
    );
  }
  if (!allowed && !expired) return <DashboardPage />;
  return (
    <>
      <div className="page">
        <div className="page-head">
          <div>
            <h1>گروه هنری</h1>
          </div>
        </div>
        <ExpiredBanner extra="گروه هنری شما از بخش گروه‌های هنری سایت خارج شده و امکان ویرایش آن تا زمان تمدید پلن غیرفعال است." />
        {!group && (
          <p className="skills-intro">
            گروه هنری خود را ثبت کنید تا پس از بررسی کارشناسان، در بخش گروه‌های
            هنری سایت معرفی شود. برای هر حساب کاربری ۱ گروه هنری قابل ثبت است.
          </p>
        )}
        <div className="card panel-box skills-content">
          {!loaded ? (
            <p role="status">در حال دریافت اطلاعات…</p>
          ) : error ? (
            <p role="alert">دریافت گروه ممکن نشد؛ صفحه را تازه کنید.</p>
          ) : (
            <div className="specialty-grid">
              {group ? (
                <article
                  className={`specialty-card card${expired ? " is-plan-locked" : ""}`}
                  data-testid="group-card"
                >
                  <div className="specialty-cover">
                    <img
                      src={group.cover[0]?.url || group.images[0]?.url}
                      alt={`کاور ${group.name}`}
                    />
                    <span className="cover-topic">{group.topic}</span>
                    <span className="specialty-review">
                      <Icon
                        name={
                          group.status === "approved"
                            ? "badge-check"
                            : "clock-3"
                        }
                      />
                      {group.status === "approved"
                        ? "تایید و منتشر شده"
                        : group.status === "revision"
                          ? "نیازمند ویرایش"
                          : "در انتظار بررسی کارشناسان"}
                    </span>
                  </div>
                  {expired && (
                    <div className="plan-lock-overlay">
                      <Icon name="lock" />
                      <b>اتمام اعتبار پلن</b>
                    </div>
                  )}
                  <div className="specialty-info">
                    <div className="specialty-person">
                      <span className="specialty-name">{group.name}</span>
                      <span className="specialty-kind group-count">
                        <Icon name="users-round" />
                        {fa(group.members.length + 1)} عضو
                      </span>
                    </div>
                    <h2>سرپرست: {leader}</h2>
                    <div className="specialty-card-foot">
                      <button
                        className="btn specialty-edit"
                        disabled={expired}
                        onClick={open}
                      >
                        <Icon name={expired ? "lock" : "pencil"} />
                        ویرایش
                      </button>
                      <span className="specialty-image-count">
                        <Icon name="image" />
                        {fa(group.images.length)}
                        {group.videos.length > 0 && (
                          <>
                            <Icon name="video" />
                            {fa(group.videos.length)}
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </article>
              ) : (
                <button
                  className="specialty-add"
                  data-testid="add-group"
                  disabled={expired}
                  onClick={open}
                >
                  <span className="specialty-add-icon">
                    <Icon name={expired ? "lock" : "plus"} />
                  </span>
                  <b>ساخت گروه هنری</b>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <Dialog
        id="groupSheet"
        open={!!draft && allowed}
        onClose={() => setDraft(null)}
        busy={busy || uploading}
        labelledBy="groupSheetTitle"
        closeAttribute="data-close-group"
        wrapClass="skill-sheet-wrap"
        className="skill-sheet"
        as="section"
        step={step}
      >
        {draft && (
          <>
            <div className="sheet-grip" aria-hidden="true" />
            <header className="skill-sheet-header">
              <h2 id="groupSheetTitle">
                {group ? "گروه هنری من" : "ساخت گروه هنری"}
              </h2>
              <button
                className="icon-btn"
                aria-label="بستن"
                disabled={busy || uploading}
                onClick={() => setDraft(null)}
              >
                <Icon name="x" />
              </button>
            </header>
            <ol className="skill-stepper">
              {steps.map((label, i) => (
                <li
                  key={label}
                  className={
                    step === i + 1 ? "current" : i + 1 < maxStep ? "done" : ""
                  }
                >
                  <button
                    className="skill-step"
                    disabled={
                      busy ||
                      uploading ||
                      i + 1 > maxStep ||
                      (i + 1 > step && !canContinue())
                    }
                    onClick={() => setStep(i + 1)}
                  >
                    <span>
                      {i + 1 < step ? <Icon name="check" /> : fa(i + 1)}
                    </span>
                    <b>{label}</b>
                  </button>
                </li>
              ))}
            </ol>
            <div className="skill-sheet-body" inert={busy}>
              {step === 1 && (
                <section className="wizard-section">
                  <p className="sheet-lead">
                    اطلاعات اصلی گروه هنری خود را وارد کنید.
                  </p>
                  <div className="form group-form">
                    <div className="field group-span">
                      <label htmlFor="g-name">
                        نام گروه <em>*</em>
                      </label>
                      <input
                        className="input"
                        id="g-name"
                        maxLength={80}
                        placeholder="مثلاً گروه تئاتر آینه"
                        value={draft.name}
                        onChange={(e) => edit({ name: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="g-leader">سرپرست و مدیر هماهنگی</label>
                      <div className="locked-input">
                        <input
                          id="g-leader"
                          className="input"
                          value={leader}
                          readOnly
                        />
                        <Icon name="lock" />
                      </div>
                      <span className="hint">از اطلاعات حساب کاربری شما</span>
                    </div>
                    <div className="field">
                      <label htmlFor="g-phone">تلفن هماهنگی</label>
                      <div className="locked-input">
                        <input
                          id="g-phone"
                          className="input"
                          dir="ltr"
                          value={app.me?.loginPhone || "ثبت نشده"}
                          readOnly
                        />
                        <Icon name="lock" />
                      </div>
                      <span className="hint">
                        شماره موبایل ثبت‌شده در حساب کاربری
                      </span>
                    </div>
                    {(
                      [
                        [
                          "year",
                          "سال تأسیس",
                          Array.from({ length: year - 1339 }, (_, i) =>
                            String(year - i),
                          ),
                        ],
                        ["topic", "موضوع فعالیت", topics],
                        [
                          "city",
                          "شهر فعالیت",
                          Array.from(
                            new Set([
                              ...Object.values(PROVINCES).flat(),
                              draft.city,
                            ]),
                          ).filter(Boolean),
                        ],
                      ] as const
                    ).map(([key, label, values]) => (
                      <div className="field" key={key}>
                        <label htmlFor={`g-${key}`}>
                          {label} <em>*</em>
                        </label>
                        <span className="sel-wrap">
                          <select
                            className="select"
                            id={`g-${key}`}
                            value={draft[key] || ""}
                            onChange={(e) =>
                              edit({
                                [key]:
                                  key === "year"
                                    ? Number(e.target.value)
                                    : e.target.value,
                              })
                            }
                          >
                            <option value="">انتخاب {label}</option>
                            {values.map((v) => (
                              <option key={v} value={v}>
                                {fa(v)}
                              </option>
                            ))}
                          </select>
                          <Icon name="chevron-down" />
                        </span>
                      </div>
                    ))}
                    <div className="field">
                      <label htmlFor="g-insta">آدرس اینستاگرام</label>
                      <input
                        className="input"
                        id="g-insta"
                        dir="ltr"
                        maxLength={200}
                        placeholder="instagram.com/your.group"
                        value={draft.instagram}
                        onChange={(e) => edit({ instagram: e.target.value })}
                      />
                    </div>
                    <label className="cf-consent group-span">
                      <input
                        type="checkbox"
                        checked={draft.travel}
                        onChange={(e) => edit({ travel: e.target.checked })}
                      />
                      <span>امکان حضور و اجرا در سایر شهرها را داریم.</span>
                    </label>
                  </div>
                </section>
              )}
              {step === 2 && (
                <>
                  {mediaBlock("cover", "کاور گروه", "الزامی · ۱ تصویر")}
                  {mediaBlock(
                    "images",
                    "عکس‌های نمونه کار",
                    "حداقل ۱ عکس · تا ۲۰ عکس",
                  )}
                  {mediaBlock(
                    "videos",
                    "ویدئوهای نمونه کار",
                    "اختیاری · تا ۱۰ ویدئو",
                  )}
                  {uploading && <p role="status">در حال بارگذاری…</p>}
                </>
              )}
              {step === 3 && (
                <section className="wizard-section">
                  <div className="sec-head">
                    <span className="s-ico">
                      <Icon name="users-round" />
                    </span>
                    <h3>معرفی اعضای گروه</h3>
                    <span className="count">
                      {fa(draft.members.length + 1)} از ۵۰
                    </span>
                  </div>
                  <p className="sheet-lead members-help">
                    <Icon name="info" />
                    نام عضو الزامی و آی‌دی پروفایل اختیاری است.
                  </p>
                  <div className="members-list">
                    <div className="member-row is-saved is-leader">
                      <span className="member-num">۱</span>
                      <div className="member-info">
                        <b>{leader}</b>
                      </div>
                      <span className="leader-tag">
                        <Icon name="crown" />
                        سرپرست گروه
                      </span>
                    </div>
                    {draft.members.map((m, i) => (
                      <div className="member-row is-saved" key={i}>
                        <span className="member-num">{fa(i + 2)}</span>
                        <div className="member-info">
                          <b>{m.name}</b>
                          <span className="member-pid" dir="ltr">
                            {m.pid ? "@" + m.pid : "بدون پروفایل کست‌یار"}
                          </span>
                        </div>
                        <button
                          className="icon-btn"
                          aria-label={`ویرایش ${m.name}`}
                          onClick={() => {
                            setMember({ ...m });
                            setMemberIndex(i);
                          }}
                        >
                          <Icon name="pencil" />
                        </button>
                        <button
                          className="icon-btn"
                          aria-label={`حذف ${m.name}`}
                          onClick={() => {
                            edit({
                              members: draft.members.filter((_, j) => j !== i),
                            });
                            setMember(null);
                            setMemberIndex(null);
                          }}
                        >
                          <Icon name="trash-2" />
                        </button>
                      </div>
                    ))}
                  </div>
                  {member ? (
                    <form
                      className="member-row member-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!member.name.trim()) return;
                        const members = [...draft.members];
                        if (memberIndex === null)
                          members.push({ ...member, name: member.name.trim() });
                        else
                          members[memberIndex] = {
                            ...member,
                            name: member.name.trim(),
                          };
                        edit({ members });
                        setMember(null);
                        setMemberIndex(null);
                      }}
                    >
                      <div className="field">
                        <label htmlFor="member-name">
                          نام و نام خانوادگی *
                        </label>
                        <input
                          className="input"
                          id="member-name"
                          maxLength={60}
                          required
                          value={member.name}
                          onChange={(e) =>
                            setMember({ ...member, name: e.target.value })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="member-pid">
                          آی‌دی پروفایل کست‌یار (اختیاری)
                        </label>
                        <input
                          className="input"
                          id="member-pid"
                          dir="ltr"
                          maxLength={40}
                          value={member.pid}
                          onChange={(e) =>
                            setMember({
                              ...member,
                              pid: e.target.value.replace(/^@/, "").trim(),
                            })
                          }
                        />
                      </div>
                      <button className="btn btn-accent" type="submit">
                        <Icon name="check" />
                        ثبت
                      </button>
                      <button
                        className="icon-btn"
                        type="button"
                        aria-label="انصراف"
                        onClick={() => {
                          setMember(null);
                          setMemberIndex(null);
                        }}
                      >
                        <Icon name="x" />
                      </button>
                    </form>
                  ) : (
                    draft.members.length < 49 && (
                      <button
                        className="btn member-add"
                        onClick={() => {
                          setMember({ name: "", pid: "" });
                          setMemberIndex(null);
                        }}
                      >
                        <Icon name="user-round-plus" />
                        افزودن عضو جدید
                      </button>
                    )
                  )}
                </section>
              )}
              {step === 4 && (
                <section className="wizard-section">
                  {group && (
                    <div className="group-status-box">
                      <Icon name="clock-3" />
                      <div>
                        <h3>
                          {group.status === "approved"
                            ? "گروه هنری شما تایید و منتشر شده است"
                            : "در انتظار بررسی کارشناسان"}
                        </h3>
                        <p>تغییرات جدید دوباره توسط کارشناسان بررسی می‌شوند.</p>
                      </div>
                    </div>
                  )}
                  <div className="group-pledge">
                    <h3>
                      <Icon name="file-signature" />
                      تعهدنامه
                    </h3>
                    <p>
                      اینجانب <b>{leader}</b>، به عنوان سرپرست و مدیر هماهنگی «
                      {draft.name}»، تمام اطلاعات، تصاویر و ویدئوهای فوق را با
                      مسئولیت خودم ثبت کرده و صحت آن‌ها را تایید می‌کنم. همچنین
                      متعهد می‌شوم حقوق مادی و معنوی آثار ارسالی متعلق به گروه
                      بوده یا مجوز انتشار آن‌ها را در اختیار دارم.
                    </p>
                    <label className="cf-consent">
                      <input
                        type="checkbox"
                        checked={draft.agreed}
                        onChange={(e) => edit({ agreed: e.target.checked })}
                      />
                      <span>
                        متن تعهدنامه را مطالعه کردم و آن را تایید می‌کنم.
                      </span>
                    </label>
                  </div>
                  <div className="cf-notice group-review-note">
                    <Icon name="shield-check" />
                    اطلاعات گروه هنری پس از ارسال، توسط کارشناسان کست‌یار بررسی
                    و سپس منتشر می‌شود.
                  </div>
                </section>
              )}
            </div>
            <footer className="skill-sheet-footer">
              <button
                className="btn btn-accent"
                disabled={!canContinue()}
                onClick={() => void next()}
              >
                {busy
                  ? "در حال ارسال…"
                  : step === 4
                    ? group
                      ? "ارسال تغییرات"
                      : "ارسال درخواست"
                    : "ادامه"}
                <Icon name={step === 4 ? "send" : "arrow-left"} />
              </button>
              <button
                className="btn"
                hidden={step === 1}
                disabled={busy || uploading}
                onClick={() => setStep(step - 1)}
              >
                <Icon name="arrow-right" />
                بازگشت
              </button>
              <span className="skill-footer-spacer" />
            </footer>
          </>
        )}
      </Dialog>
    </>
  );
}
