"use client";
import Link from "next/link";
import {
  useEffect,
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useApp } from "./app-provider";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { ActorFields, toggle } from "./profile-fields";
import { GroupSchema } from "./catalog-fields";
import { request, upload } from "@/lib/api";
import type { SpecialtyGroup } from "@/lib/catalog";
import {
  GROUPS,
  STEPS,
  EXPERIENCES,
  DEFAULT_AVATAR,
  MAX_FILE,
  OK_TYPES,
  PLANS,
  fa,
} from "@/lib/content";
import {
  normaliseProfile,
  normaliseSpecialty,
  type Specialty,
  type Media,
} from "@/lib/types";
const GUIDES = [
  "گروه کاری و عنوان‌هایی را انتخاب کنید که شما را بهتر معرفی می‌کنند.",
  "ویژگی‌ها و مهارت‌های خود را برای معرفی به پروژه‌ها تکمیل کنید.",
  "سابقهٔ فعالیت و شرایط همکاری خود را مشخص کنید.",
  "با چند تصویر مناسب، معرفی تخصصی خود را کامل کنید.",
];
// Existing icons for groups of the catalog API; others reuse a close icon.
const GROUP_ICONS: Record<string, string> = {
  ...Object.fromEntries(GROUPS.map((g) => [g.id, g.icon])),
  image: "camera",
  lighting: "sun",
  graphic: "image-plus",
  scene: "hammer",
  voice: "mic",
  animation: "wand-sparkles",
  photo: "camera",
  movement: "activity",
  theater: "drama",
  event: "calendar-days",
  tv: "video",
  translation: "languages",
  critic: "search-check",
  support: "clipboard-list",
  puppet: "drama",
  theater_crew: "users-round",
  festival_org: "calendar-check",
  festival_submit: "upload",
  talent_agent: "contact-round",
};
function useGroups(): SpecialtyGroup[] {
  return useApp().catalog?.groups || [];
}
function valid(d: Specialty) {
  if (d.step === 1) return !!d.group && d.roles.length > 0;
  if (d.step === 2) {
    if (d.group !== "acting") return true;
    const a = d.actor;
    return (
      d.group === "acting" &&
      Object.values(a.appearance).every(Boolean) &&
      !!a.specialAppearanceStatus &&
      (a.specialAppearanceStatus !== "yes" ||
        (!!a.specialAppearance.trim() && a.profileSaved.specialAppearance)) &&
      a.langs.length > 0 &&
      (!a.langs.includes("سایر") ||
        (!!a.otherLang.trim() && a.profileSaved.otherLang)) &&
      d.abilities.length > 0
    );
  }
  if (d.step === 3)
    return (
      !!d.experience &&
      !!d.travel &&
      (d.experience !== "experienced" ||
        (d.experiences.length > 0 && !!d.resume.trim() && d.resumeSaved))
    );
  return (
    d.images.length > 0 &&
    d.images.length <= 20 &&
    d.images.every((item) => item.done) &&
    (d.experience !== "experienced" || d.videos.every((item) => item.done))
  );
}
function Experience({
  draft: d,
  patch,
}: {
  draft: Specialty;
  patch: (value: Partial<Specialty>) => void;
}) {
  const [invalid, setInvalid] = useState(false);
  return (
    <section className="wizard-section">
      <div className="activity-choice">
        <h3>وضعیت فعالیت شما</h3>
        <div
          className="experience-toggle"
          role="radiogroup"
          aria-label="وضعیت فعالیت"
        >
          {[
            {
              id: "experienced",
              icon: "briefcase-business",
              title: "دارای سابقه",
              description: "تجربهٔ فعالیت در پروژه‌های هنری دارم.",
            },
            {
              id: "interested",
              icon: "sparkles",
              title: "علاقمند",
              description: "برای شروع مسیر هنری خود آماده‌ام.",
            },
          ].map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={d.experience === option.id}
              data-experience={option.id}
              onClick={() => patch({ experience: option.id })}
            >
              <span className="experience-icon" aria-hidden="true">
                <Icon name={option.icon} />
              </span>
              <span className="experience-copy">
                <b>{option.title}</b>
                <small>{option.description}</small>
              </span>
              <span className="choice-mark" aria-hidden="true">
                <Icon name="check" />
              </span>
            </button>
          ))}
        </div>
      </div>
      <div
        className="experience-fields"
        hidden={d.experience !== "experienced"}
      >
        <h3>سابقه و توانمندی‌های خود را انتخاب کنید:</h3>
        <div className="skill-tags">
          {EXPERIENCES.map((t) => (
            <button
              type="button"
              key={t}
              className={`skill-tag ${d.experiences.includes(t) ? "selected" : ""}`}
              aria-pressed={d.experiences.includes(t)}
              data-experience-tag={t}
              onClick={() => patch({ experiences: toggle(d.experiences, t) })}
            >
              {t}
              <Icon name={d.experiences.includes(t) ? "x" : "plus"} />
            </button>
          ))}
        </div>
        <form
          className={`profile-text-form skill-resume-form${invalid ? " invalid" : ""}`}
          id="activityResumeForm"
          noValidate
          hidden={!d.experiences.length}
          onSubmit={(event) => {
            event.preventDefault();
            if (!d.resume.trim()) {
              setInvalid(true);
              return;
            }
            patch({ resume: d.resume.trim(), resumeSaved: true });
          }}
        >
          <div className="field">
            <label htmlFor="activityResume">
              رزومه‌های فعالیت خود را شرح دهید <em>*</em>
            </label>
            <textarea
              className="textarea"
              id="activityResume"
              rows={4}
              placeholder="فعالیت‌ها، نقش‌ها و تجربه‌های خود را بنویسید…"
              aria-describedby="activityResumeError"
              required={
                d.experience === "experienced" && !!d.experiences.length
              }
              aria-required={
                (d.experience === "experienced" && !!d.experiences.length) ||
                undefined
              }
              disabled={d.experience !== "experienced" || !d.experiences.length}
              aria-invalid={invalid || undefined}
              value={d.resume}
              onChange={(event) => {
                patch({ resume: event.target.value, resumeSaved: false });
                setInvalid(false);
              }}
            />
            <span className="field-err" id="activityResumeError" role="alert">
              <Icon name="circle-alert" />
              شرح رزومهٔ فعالیت الزامی است.
            </span>
          </div>
          <div className="profile-form-actions">
            <button
              type="submit"
              className={`btn ${d.resumeSaved ? "is-saved" : ""}`}
              id="activityResumeSave"
            >
              <Icon name="check" />
              <span data-save-label="">{d.resumeSaved ? "ثبت شد" : "ثبت"}</span>
            </button>
          </div>
        </form>
      </div>
      <div className="field travel-field">
        <label htmlFor="skillTravel">
          امکان سفر برای پروژه‌های سایر شهرها دارید؟
        </label>
        <span className="sel-wrap">
          <select
            className="select"
            id="skillTravel"
            value={d.travel}
            onChange={(e) => patch({ travel: e.target.value })}
          >
            <option value="">انتخاب کنید</option>
            <option value="yes">بله</option>
            <option value="no">خیر</option>
          </select>
          <Icon name="chevron-down" />
        </span>
      </div>
    </section>
  );
}
function ProjectNameEditor({
  item,
  anchor,
  onSave,
  onClose,
}: {
  item: Media;
  anchor: HTMLElement;
  onSave: (title: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(item.projectTitle || ""),
    form = useRef<HTMLFormElement>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const node = form.current;
    if (!node) return;
    node.showPopover();
    const position = () => {
      if (!anchor.isConnected) {
        onClose();
        return;
      }
      const rect =
          anchor.closest(".thumb")?.getBoundingClientRect() ||
          anchor.getBoundingClientRect(),
        body = anchor.closest(".skill-sheet-body")?.getBoundingClientRect(),
        box = node.getBoundingClientRect();
      if (body && (rect.bottom < body.top || rect.top > body.bottom)) {
        onClose();
        return;
      }
      const top = rect.top - box.height - 8;
      node.style.left =
        Math.max(
          12,
          Math.min(rect.right - box.width, window.innerWidth - box.width - 12),
        ) + "px";
      node.style.top =
        Math.max(
          12,
          Math.min(
            top >= 12 ? top : rect.bottom + 8,
            window.innerHeight - box.height - 12,
          ),
        ) + "px";
    };
    position();
    input.current?.focus();
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", onClose);
      if (node.matches(":popover-open")) node.hidePopover();
      if (anchor.isConnected) anchor.focus();
    };
  }, [anchor, onClose]);
  return (
    <form
      ref={form}
      className="skill-project-popover"
      id="skillProjectEditor"
      popover="auto"
      role="dialog"
      aria-labelledby="skillProjectLabel"
      onToggle={(e) => {
        if ((e.nativeEvent as ToggleEvent).newState === "closed") onClose();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(title.trim());
        onClose();
      }}
    >
      <div className="project-editor-head">
        <label id="skillProjectLabel" htmlFor="skillProjectName">
          نام پروژه
        </label>
        <button
          type="button"
          className="icon-btn"
          id="closeProjectEditor"
          aria-label="بستن ویرایش نام پروژه"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      <input
        ref={input}
        className="input"
        id="skillProjectName"
        placeholder="نام پروژه"
        maxLength={80}
        autoComplete="off"
        data-testid="input-project-name"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <button type="submit" className="btn" data-testid="save-project-name">
        <Icon name="check" />
        ذخیره
      </button>
    </form>
  );
}

function MediaSection({
  kind,
  draft,
  setDraft,
  onPreview,
}: {
  kind: "images" | "videos";
  draft: Specialty;
  setDraft: Dispatch<SetStateAction<Specialty | null>>;
  onPreview: (media: Media, video: boolean) => void;
}) {
  const app = useApp(),
    [errors, setErrors] = useState<string[]>([]),
    [drag, setDrag] = useState(false),
    sequence = useRef(0),
    image = kind === "images",
    list = draft[kind],
    [editing, setEditing] = useState<{
      url: string;
      anchor: HTMLElement;
    } | null>(null);
  const closeEditor = useCallback(() => setEditing(null), []);
  function add(files: File[]) {
    const problems: string[] = [],
      accepted: { file: File; item: Media }[] = [];
    let count = list.length;
    for (const file of files) {
      const valid = image
        ? OK_TYPES.includes(file.type) ||
          (!file.type && /\.(jpe?g|png)$/i.test(file.name))
        : ["video/mp4", "video/webm", "video/quicktime"].includes(file.type) ||
          (!file.type && /\.(mp4|webm|mov)$/i.test(file.name));
      if (!valid) {
        problems.push(`فرمت «${file.name}» مجاز نیست.`);
        continue;
      }
      if (file.size > (image ? MAX_FILE : 50 * 1024 * 1024)) {
        problems.push(`حجم «${file.name}» بیش از حد مجاز است.`);
        continue;
      }
      if (count >= (image ? 20 : 5)) {
        problems.push(
          image
            ? "حداکثر ۲۰ تصویر قابل انتخاب است."
            : "حداکثر ۵ ویدئو مجاز است.",
        );
        continue;
      }
      count++;
      const url = app.preview(file);
      accepted.push({
        file,
        item: { id: --sequence.current, name: file.name, url, done: false },
      });
    }
    setErrors(problems);
    if (!accepted.length) return;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            saved: false,
            [kind]: [...prev[kind], ...accepted.map((a) => a.item)],
          }
        : prev,
    );
    for (const { file, item } of accepted)
      void upload(file, kind)
        .then((result) => {
          setDraft((prev) =>
            prev
              ? {
                  ...prev,
                  [kind]: prev[kind].map((media) =>
                    media.url === item.url
                      ? { ...result, projectTitle: media.projectTitle }
                      : media,
                  ),
                }
              : prev,
          );
          app.setSpecialtyDraft((prev) =>
            prev?.[kind].some((media) => media.url === item.url)
              ? {
                  ...prev,
                  [kind]: prev[kind].map((media) =>
                    media.url === item.url
                      ? { ...result, projectTitle: media.projectTitle }
                      : media,
                  ),
                }
              : prev,
          );
          app.revoke(item.url);
        })
        .catch((error) => {
          setDraft((prev) =>
            prev
              ? {
                  ...prev,
                  [kind]: prev[kind].filter((media) => media.url !== item.url),
                }
              : prev,
          );
          app.setSpecialtyDraft((prev) =>
            prev?.[kind].some((media) => media.url === item.url)
              ? {
                  ...prev,
                  [kind]: prev[kind].filter((media) => media.url !== item.url),
                }
              : prev,
          );
          app.revoke(item.url);
          app.report(error);
        });
  }
  return (
    <section className="wizard-section skill-media" data-skill-media={kind}>
      <div className="sec-head">
        <span className="s-ico">
          <Icon name={image ? "images" : "video"} />
        </span>
        <div className="skill-media-heading">
          <h3>{image ? "گالری تصاویر" : "ویدئوها"}</h3>
          <span className="skill-media-tag">
            {image ? "حداقل ۱ عکس" : "اختیاری"}
          </span>
          <span className="skill-media-tag">
            {image ? "تا ۲۰ عکس" : "تا ۵ ویدئو"}
          </span>
        </div>
        <span className="count">
          {fa(list.length)}
          {image ? " از ۲۰" : " از ۵"}
        </span>
      </div>
      <label
        className={`dropzone ${image && list.length >= 20 ? "disabled" : ""}${drag ? " drag" : ""}`}
        onDragEnter={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setDrag(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          add([...e.dataTransfer.files]);
        }}
      >
        <span className="btn btn-file">
          <Icon name="plus" />
          انتخاب {image ? "تصویر" : "ویدئو"}
        </span>
        <small>
          {image
            ? "JPG یا PNG · حداکثر ۲ مگابایت برای هر تصویر · تا ۲۰ تصویر"
            : "MP4، WebM یا MOV · حداکثر ۵۰ مگابایت برای هر ویدئو · اختیاری"}
        </small>
        <input
          type="file"
          accept={
            image
              ? "image/jpeg,image/png"
              : "video/mp4,video/webm,video/quicktime"
          }
          multiple
          hidden
          disabled={image && list.length >= 20}
          onChange={(e) => {
            add([...(e.target.files || [])]);
            e.target.value = "";
          }}
        />
      </label>
      <div className="up-errors" role="alert">
        {errors.map((error, i) => (
          <div className="up-err" key={i}>
            <Icon name="circle-alert" />
            <span>{error}</span>
          </div>
        ))}
      </div>
      <div className="thumbs">
        {list.map((item) => (
          <div
            key={item.url}
            className={`thumb skill-media-thumb ${item.done ? "" : "loading"}`}
            data-skill-upload-id={item.id}
          >
            {image ? (
              <img src={item.url} alt={item.name} />
            ) : (
              <video src={item.url} preload="metadata" muted playsInline />
            )}
            <span className="media-project-caption">
              <button
                type="button"
                className="media-project-edit"
                data-edit-project={kind}
                aria-label={"نام پروژه برای " + item.name}
                aria-expanded={editing?.url === item.url}
                aria-controls="skillProjectEditor"
                aria-haspopup="dialog"
                onClick={(e) =>
                  setEditing({ url: item.url, anchor: e.currentTarget })
                }
              >
                <Icon name="pencil" />
              </button>
              <span
                className="media-project-title"
                title={item.projectTitle || ""}
              >
                {item.projectTitle || ""}
              </span>
            </span>
            {!item.done && (
              <div className="skill-upload-progress">
                <span className="skill-submit-spinner" />
                <small>در حال بارگذاری…</small>
                <i />
              </div>
            )}
            <button
              type="button"
              className="media-preview-btn"
              data-preview-skill={kind}
              data-media-id={item.id}
              aria-label={"پیش‌نمایش " + item.name}
              onClick={() => onPreview(item, !image)}
            >
              <Icon name={image ? "expand" : "play"} />
            </button>
            <button
              type="button"
              className="t-del"
              data-delete-skill={kind}
              data-media-id={item.id}
              aria-label={"حذف " + item.name}
              onClick={() =>
                setDraft((prev) =>
                  prev
                    ? {
                        ...prev,
                        saved: false,
                        [kind]: prev[kind].filter(
                          (media) => media.url !== item.url,
                        ),
                      }
                    : prev,
                )
              }
            >
              <Icon name="trash-2" />
            </button>
          </div>
        ))}
      </div>
      {editing && list.some((m) => m.url === editing.url) && (
        <ProjectNameEditor
          key={editing.url}
          item={list.find((m) => m.url === editing.url)!}
          anchor={editing.anchor}
          onClose={closeEditor}
          onSave={(projectTitle) =>
            setDraft((prev) =>
              prev
                ? {
                    ...prev,
                    saved: false,
                    [kind]: prev[kind].map((m) =>
                      m.url === editing.url ? { ...m, projectTitle } : m,
                    ),
                  }
                : prev,
            )
          }
        />
      )}
    </section>
  );
}
function Wizard({ onClose }: { onClose: () => void }) {
  const app = useApp(),
    draft = app.specialtyEditor,
    setDraft = app.setSpecialtyEditor,
    [busy, setBusy] = useState(false),
    [preview, setPreview] = useState<{ media: Media; video: boolean } | null>(
      null,
    ),
    body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [draft?.step]);
  const groups = useGroups();
  if (!draft) return null;
  const d = draft,
    group = groups.find((g) => g.id === d.group),
    editing = app.specialties.some((entry) => entry.id === d.id),
    ready = !busy && valid(d);
  const patch = (value: Partial<Specialty>) =>
    setDraft((prev) => (prev ? { ...prev, ...value, saved: false } : prev));
  function close() {
    if (busy) return;
    if (!editing) app.setSpecialtyDraft(d);
    onClose();
  }
  async function next() {
    if (!ready) return;
    setBusy(true);
    const submit = d.step === 4,
      nextDraft = {
        ...d,
        actor: {
          ...d.actor,
          avatar: "",
          gallery: [],
          awards: [],
          biography: "",
          nid: "",
        },
        step: submit ? 4 : d.step + 1,
      };
    try {
      const record =
        submit || d.status !== "submitted"
          ? normaliseSpecialty(
              await request<Specialty>(
                "/specialties" +
                  (d.id ? "/" + d.id : "") +
                  (submit ? "?submit=true" : ""),
                { method: d.id ? "PUT" : "POST", body: nextDraft },
              ),
            )
          : { ...nextDraft, saved: true };
      record.saved = true;
      if (submit) {
        app.rememberSpecialty(record);
        onClose();
        app.toast(
          `درخواست شما برای ${record.experience === "experienced" ? "تخصص" : "علاقمندی"} ${group?.label || ""} ثبت شد.`,
          "circle-check-big",
        );
      } else {
        setDraft(record);
        if (record.status === "draft") app.rememberSpecialty(record);
      }
    } catch (error) {
      app.report(error);
    } finally {
      setBusy(false);
    }
  }
  const hints = ready
    ? [
        "انتخاب‌ها را تأیید و ادامه دهید.",
        "اطلاعات این مرحله آمادهٔ ذخیره است.",
        "شرایط همکاری شما مشخص شد.",
        "درخواست شما برای بررسی ارسال می‌شود.",
      ]
    : [
        "گروه شغلی و حداقل یک عنوان را انتخاب کنید.",
        "فیلدهای الزامی این مرحله را کامل کنید.",
        "سابقه و شرایط همکاری را کامل کنید.",
        "حداقل یک تصویر اضافه کنید.",
      ];
  return (
    <>
      <Dialog
        id="skillSheet"
        open
        onClose={close}
        busy={busy}
        as="section"
        step={d.step}
        wrapClass="skill-sheet-wrap"
        className="skill-sheet"
        labelledBy="skillSheetTitle"
        describedBy="skillSheetDescription"
        closeAttribute="data-close-skill"
      >
        <div className="sheet-grip" aria-hidden="true" />
        <header className="skill-sheet-header">
          <div className="skill-heading">
            <span className="skill-header-mark" aria-hidden="true">
              <Icon name="sparkles" />
            </span>
            <div>
              <h2 id="skillSheetTitle">
                {editing ? "ویرایش تخصص یا علاقمندی" : "ثبت تخصص یا علاقمندی"}
              </h2>
              <p id="skillSheetDescription">
                پروفایل تخصصی خود را در چهار مرحله تکمیل کنید.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            data-close-skill=""
            aria-label="بستن ثبت تخصص"
            disabled={busy}
            onClick={close}
          >
            <Icon name="x" />
          </button>
        </header>
        <ol
          className="skill-stepper"
          id="skillStepper"
          aria-label="مراحل ثبت تخصص"
        >
          {STEPS.map((name, i) => (
            <li
              key={name}
              className={
                i + 1 === d.step ? "current" : i + 1 < d.step ? "done" : ""
              }
              aria-current={i + 1 === d.step ? "step" : undefined}
            >
              <div className="skill-step">
                <span>
                  {i + 1 < d.step ? <Icon name="check" /> : fa(i + 1)}
                </span>
                <b>{name}</b>
              </div>
            </li>
          ))}
        </ol>
        <div
          className="skill-sheet-body"
          id="skillBody"
          ref={body}
          inert={busy}
        >
          <div className="wizard-stage-head">
            <div>
              <h3>{STEPS[d.step - 1]}</h3>
              <p>{GUIDES[d.step - 1]}</p>
            </div>
            <span className="wizard-stage-index">
              مرحلهٔ {fa(d.step)} از {fa(STEPS.length)}
            </span>
          </div>
          {d.step === 1 && (
            <>
              <div
                className="job-group-grid"
                role="radiogroup"
                aria-label="گروه شغلی"
              >
                {groups.map((g) => (
                  <button
                    type="button"
                    key={g.id}
                    className="job-group-card"
                    role="radio"
                    aria-checked={d.group === g.id}
                    data-job-group={g.id}
                    onClick={() => {
                      if (d.group !== g.id)
                        patch({ group: g.id, roles: [...g.jobs], filters: {} });
                    }}
                  >
                    <span className="job-group-icon">
                      <Icon name={GROUP_ICONS[g.id] || "sparkles"} />
                    </span>
                    <b>{g.label}</b>
                    <span className="job-radio" aria-hidden="true">
                      {d.group === g.id && <Icon name="check" />}
                    </span>
                  </button>
                ))}
              </div>
              <div className="job-roles" id="jobRoles" hidden={!group}>
                <h3>عنوان‌های مرتبط با {group?.label || "گروه شغلی"}</h3>
                <p>
                  عنوان‌های مرتبط به‌صورت پیش‌فرض فعال‌اند؛ موارد غیرمرتبط را
                  حذف کنید.
                </p>
                <div className="skill-tags">
                  {[...new Set([...(group?.jobs || []), ...d.roles])].map(
                    (role) => (
                      <button
                        type="button"
                        key={role}
                        className={`skill-tag ${d.roles.includes(role) ? "selected" : ""}`}
                        aria-pressed={d.roles.includes(role)}
                        data-role-tag={role}
                        onClick={() => patch({ roles: toggle(d.roles, role) })}
                      >
                        {role}
                        <Icon name={d.roles.includes(role) ? "x" : "plus"} />
                      </button>
                    ),
                  )}
                </div>
              </div>
            </>
          )}
          {d.step === 2 && d.group === "acting" && (
            <ActorFields
              profile={d.actor}
              onChange={(value) => patch({ actor: { ...d.actor, ...value } })}
              abilities={d.abilities}
              onAbilities={(abilities) => patch({ abilities })}
            />
          )}
          {d.step === 2 && group && (
            <GroupSchema
              wizard
              group={group}
              filters={d.filters}
              onChange={(filters) => patch({ filters })}
            />
          )}
          {d.step === 3 && <Experience draft={d} patch={patch} />}
          {d.step === 4 && (
            <>
              <p className="sheet-lead">
                {d.experience === "experienced"
                  ? "تصاویر سابقه و تجربه‌های فعالیت خود را بارگذاری کنید."
                  : "تصاویر خود را برای معرفی و نمایش علاقمندی‌تان بارگذاری کنید."}{" "}
                حداقل یک تصویر لازم است.
              </p>
              <MediaSection
                kind="images"
                draft={d}
                setDraft={setDraft}
                onPreview={(media, video) => setPreview({ media, video })}
              />
              {d.experience === "experienced" && (
                <MediaSection
                  kind="videos"
                  draft={d}
                  setDraft={setDraft}
                  onPreview={(media, video) => setPreview({ media, video })}
                />
              )}
            </>
          )}
        </div>
        <footer className="skill-sheet-footer">
          <div className="skill-footer-actions">
            <button
              type="button"
              className="btn btn-accent skill-next"
              id="skillNext"
              disabled={!ready}
              aria-busy={busy || undefined}
              aria-label={
                busy
                  ? d.step === 4
                    ? "در حال ارسال درخواست"
                    : "در حال ذخیره اطلاعات مرحله"
                  : undefined
              }
              onClick={() => void next()}
            >
              {busy ? (
                <span className="skill-submit-spinner" aria-hidden="true" />
              ) : d.step === 4 ? (
                "تکمیل و ارسال"
              ) : (
                <>
                  ادامه
                  <Icon name="arrow-left" />
                </>
              )}
            </button>
            <button
              type="button"
              className="btn"
              id="skillBack"
              hidden={d.step === 1}
              disabled={busy}
              onClick={() => patch({ step: Math.max(1, d.step - 1) })}
            >
              <Icon name="arrow-right" />
              بازگشت
            </button>
          </div>
          <div className="skill-footer-state">
            <span
              className="skill-next-hint"
              id="skillNextHint"
              role="status"
              aria-live="polite"
            >
              {busy ? "در حال ذخیره؛ چند لحظه صبر کنید…" : hints[d.step - 1]}
            </span>
            <span className="skill-saved-tag" id="skillSaved" hidden={!d.saved}>
              <Icon name="check-check" />
              پیش‌نویس ذخیره شد
            </span>
          </div>
        </footer>
      </Dialog>
      <Dialog
        id="skillPreview"
        open={!!preview}
        onClose={() => setPreview(null)}
        as="section"
        wrapClass="skill-preview-wrap"
        className="modal skill-preview"
        labelledBy="skillPreviewTitle"
        closeAttribute="data-close-media"
      >
        <div className="modal-head">
          <h3 id="skillPreviewTitle">
            {preview?.media.projectTitle || "پیش‌نمایش فایل"}
          </h3>
          <button
            type="button"
            className="icon-btn"
            data-close-media=""
            aria-label="بستن پیش‌نمایش"
            onClick={() => setPreview(null)}
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="skill-preview-content" id="skillPreviewContent">
          {preview &&
            (preview.video ? (
              <video
                key={preview.media.url}
                src={preview.media.url}
                controls
                playsInline
              />
            ) : (
              <img src={preview.media.url} alt={preview.media.name} />
            ))}
        </div>
      </Dialog>
    </>
  );
}
export function SkillsPage() {
  const app = useApp(),
    [wizardOpen, setWizardOpen] = useState(false),
    [upgrade, setUpgrade] = useState(false),
    [statusFilter, setStatusFilter] = useState("all"),
    groups = useGroups(),
    entries = app.specialties,
    empty = !entries.length,
    free = app.me?.plan === "free";
  const visible = entries.filter(
    (e) =>
      statusFilter === "all" || (e.reviewStatus || "review") === statusFilter,
  );
  function open(record?: Specialty) {
    if (!record && free && entries.length) {
      setUpgrade(true);
      return;
    }
    const draft = record
      ? { ...structuredClone(record), step: 1 }
      : (app.specialtyEditor?.status === "draft"
          ? app.specialtyEditor
          : app.specialtyDraft) || {
          id: 0,
          group: "",
          roles: [],
          filters: {},
          step: 1,
          saved: false,
          actor: normaliseProfile({
            appearance: { ...app.profile.appearance },
            langs: [...app.profile.langs],
            otherLang: app.profile.otherLang,
            personalSkills: [...app.profile.personalSkills],
            specialAppearanceStatus: app.profile.specialAppearanceStatus,
            specialAppearance: app.profile.specialAppearance,
            profileSaved: { ...app.profile.profileSaved },
          }),
          abilities: [],
          experience: "interested",
          experiences: [],
          resume: "",
          resumeSaved: false,
          travel: "no",
          images: [],
          videos: [],
          status: "draft" as const,
        };
    app.setSpecialtyEditor(draft);
    setWizardOpen(true);
  }
  return (
    <>
      <div id="skillsPage" className="page">
        <div className="page-head">
          <div>
            <h1>{empty ? "تخصص‌ها" : "تخصص‌های من"}</h1>
          </div>
          <span className="skill-plan-tag">
            {free
              ? "۱ تخصص برای پروفایل رایگان"
              : PLANS[app.me?.plan || "free"]}
          </span>
        </div>
        {empty && (
          <p className="skills-intro">
            برای نمایش پروفایل در لیست هنرمندان یا علاقمندان، لازم است تا در
            موضوع مورد نظرتان ۱ تخصص یا علاقمندی ایجاد کنید.
          </p>
        )}
        <div className="card panel-box skills-content">
          {!empty && (
            <div className="specialty-toolbar">
              <span className="sel-wrap specialty-filter">
                <select
                  className="select"
                  id="specialtyFilter"
                  aria-label="وضعیت تخصص‌ها"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  {[
                    ["all", "همه"],
                    ["active", "فعال"],
                    ["revision", "نیازمند ویرایش"],
                    ["review", "در حال بررسی"],
                  ].map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" />
              </span>
              <button
                type="button"
                className="btn btn-accent specialty-add-button"
                id="addSpecialty"
                data-testid="add-specialty"
                onClick={() => open()}
              >
                <Icon name="plus" />
                افزودن تخصص
              </button>
            </div>
          )}
          <div className="specialty-grid">
            {visible.map((entry) => {
              const g = groups.find((g) => g.id === entry.group);
              return (
                <article
                  key={entry.id}
                  className="specialty-card card"
                  data-specialty={entry.id}
                >
                  <div className="specialty-cover">
                    <img
                      src={entry.images[0]?.url || DEFAULT_AVATAR}
                      alt={"کاور " + (g?.label || "")}
                    />
                    <span className="specialty-review">
                      <Icon name="clock-3" />
                      {entry.reviewStatus === "active"
                        ? "فعال"
                        : entry.reviewStatus === "revision"
                          ? "نیازمند ویرایش"
                          : "در حال بررسی کارشناسان"}
                    </span>
                  </div>
                  <div className="specialty-info">
                    <div className="specialty-person">
                      <span className="specialty-name">
                        {(app.account.first + " " + app.account.last).trim() ||
                          "کاربر کست‌یار"}
                      </span>
                      <span className="specialty-kind">
                        {entry.experience === "experienced"
                          ? "دارای سابقه"
                          : "علاقمند"}
                      </span>
                    </div>
                    <h2>{g?.label}</h2>
                    <div className="specialty-card-foot">
                      <button
                        type="button"
                        className="btn specialty-edit"
                        data-edit-specialty={entry.id}
                        onClick={() => open(entry)}
                      >
                        <Icon name="pencil" />
                        ویرایش
                      </button>
                      <span className="specialty-image-count">
                        {fa(entry.images.length)} تصویر
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
            {!empty && !visible.length && (
              <p className="specialty-filter-empty">
                تخصصی با این وضعیت وجود ندارد.
              </p>
            )}
            {empty && (
              <button
                type="button"
                className="specialty-add"
                id="addSpecialty"
                data-testid="add-specialty"
                onClick={() => open()}
              >
                <span className="specialty-add-icon">
                  <Icon name="plus" />
                </span>
                <b>
                  {empty
                    ? "افزودن اولین تخصص یا علاقمندی"
                    : "افزودن تخصص یا علاقمندی"}
                </b>
              </button>
            )}
          </div>
        </div>
      </div>
      {wizardOpen && <Wizard onClose={() => setWizardOpen(false)} />}
      <Dialog
        id="skillUpgrade"
        open={upgrade}
        onClose={() => setUpgrade(false)}
        as="section"
        wrapClass="skill-upgrade-wrap"
        className="modal small-modal skill-upgrade"
        labelledBy="upgradeTitle"
        closeAttribute="data-close-upgrade"
      >
        <div className="modal-body">
          <span className="upgrade-icon">
            <Icon name="crown" />
          </span>
          <h2 id="upgradeTitle">تخصص‌های بیشتر با ارتقای پلن</h2>
          <p>
            شما از پروفایل رایگان با محدودیت ۱ تخصص استفاده می‌کنید. برای افزودن
            تخصص‌های بیشتر، پلن خود را ارتقا دهید.
          </p>
        </div>
        <div className="modal-foot">
          <Link
            className="btn btn-accent"
            href="/plans"
            id="skillUpgradeLink"
            onClick={() => setUpgrade(false)}
          >
            ارتقای پلن
            <Icon name="arrow-up-left" />
          </Link>
          <button
            type="button"
            className="btn"
            data-close-upgrade=""
            onClick={() => setUpgrade(false)}
          >
            بستن
          </button>
        </div>
      </Dialog>
    </>
  );
}
