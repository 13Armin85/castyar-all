"use client";
import Link from "next/link";
import { fa } from "@/lib/content";
import { usePathname } from "next/navigation";
import {
  completeReferencePortfolio,
  canonicalReferenceGroup,
} from "@/lib/reference-portfolio";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "../icon";
import { useApp } from "../app-provider";
import { Dialog } from "../dialog";
import {
  InviteButton,
  SaveButton,
  ShareButton,
  SitePhoto,
  useProfileGate,
} from "./site-actions";
import { PlanTag } from "./site-ui";
import {
  siteDate,
  siteNumber,
  type SiteConfig,
  type SiteMedia,
  type SiteSpecialty,
  type SiteTalent,
} from "@/lib/public-site";

function tabsKey(
  e: KeyboardEvent,
  index: number,
  count: number,
  select: (n: number) => void,
) {
  const next = (
    {
      ArrowLeft: (index + 1) % count,
      ArrowRight: (index + count - 1) % count,
      Home: 0,
      End: count - 1,
    } as Record<string, number>
  )[e.key];
  if (next !== undefined) {
    e.preventDefault();
    select(next);
    const root = e.currentTarget.parentElement;
    root?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }
}
function ProfileImages({
  talent: t,
  specialty: s,
}: {
  talent: SiteTalent;
  specialty: SiteSpecialty;
}) {
  const uid = useId(),
    [selected, setSelected] = useState(0),
    [lightbox, setLightbox] = useState<{
      items: SiteMedia[];
      index: number;
    } | null>(null);
  const general = (t.gallery || []).filter(
    (m) => m.type.startsWith("image/") && m.category === "general",
  );
  const personal = (t.gallery || []).filter(
    (m) =>
      m.type.startsWith("image/") &&
      !["general", "awards", "actor_awards"].includes(m.category || "") &&
      (!m.specialtyId || m.specialtyId === s.id),
  );
  const named = new Map<string, SiteMedia[]>();
  for (const image of personal) {
    const name = image.galleryName || "گالری تخصصی";
    named.set(name, [...(named.get(name) || []), image]);
  }
  const galleries = [
    { name: "گالری عمومی", images: general },
    ...(s.level === "interested" ||
    (t.referencePortfolio && personal.length === 0)
      ? []
      : named.size
        ? Array.from(named, ([name, images]) => ({ name, images }))
        : [{ name: "گالری تخصصی", images: personal }]),
  ];
  const images = galleries[selected].images;
  const show = (delta: number) =>
    setLightbox((p) =>
      p
        ? { ...p, index: (p.index + delta + p.items.length) % p.items.length }
        : null,
    );
  useEffect(() => {
    if (!lightbox) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        setLightbox((p) =>
          p
            ? {
                ...p,
                index:
                  (p.index +
                    (e.key === "ArrowLeft" ? 1 : -1) +
                    p.items.length) %
                  p.items.length,
              }
            : null,
        );
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [lightbox]);
  return (
    <>
      <section className="card box reveal pf-gallery">
        <h3>
          <Icon name="images" />
          گالری تصاویر
          <span className="right">{siteNumber(images.length)} تصویر</span>
        </h3>
        <div
          className="gallery-tabs"
          role="tablist"
          aria-label="دسته‌بندی تصاویر"
        >
          {galleries.map((g, i) => (
            <button
              type="button"
              key={g.name}
              role="tab"
              id={uid + "-tab" + i}
              aria-selected={selected === i}
              aria-controls={uid + "-photos"}
              tabIndex={selected === i ? 0 : -1}
              onClick={() => setSelected(i)}
              onKeyDown={(e) => tabsKey(e, i, galleries.length, setSelected)}
            >
              {g.name}
            </button>
          ))}
        </div>
        <div
          className="gal"
          id={uid + "-photos"}
          role="tabpanel"
          aria-labelledby={uid + "-tab" + selected}
        >
          {images.map((m, i) => (
            <button
              type="button"
              key={m.id}
              aria-label={"بزرگنمایی تصویر " + siteNumber(i + 1)}
              onClick={() => setLightbox({ items: images, index: i })}
            >
              <img src={m.url} alt={m.name} loading="lazy" />
            </button>
          ))}
        </div>
        {!images.length && (
          <p className="pf-spec-note">تصویری در این دسته ثبت نشده است.</p>
        )}
      </section>
      <Dialog
        id={uid + "-lightbox"}
        open={lightbox !== null}
        onClose={() => setLightbox(null)}
        labelledBy={uid + "-title"}
        closeAttribute="data-close-gallery"
        wrapClass="lightbox"
        className="reference-lightbox-content"
      >
        <div className="reference-lightbox-tools">
          <h3 className="sr-only" id={uid + "-title"}>
            گالری تصاویر
          </h3>
          <button
            className="icon-btn lb-close"
            aria-label="بستن"
            onClick={() => setLightbox(null)}
          >
            <Icon name="x" />
          </button>
        </div>
        {lightbox && (
          <img
            src={lightbox.items[lightbox.index].url}
            alt={lightbox.items[lightbox.index].name}
          />
        )}
        <div className="reference-lightbox-tools">
          <button
            className="icon-btn lb-nav lb-prev"
            aria-label="قبلی"
            onClick={() => show(-1)}
          >
            <Icon name="chevron-right" />
          </button>
          <button
            className="icon-btn lb-nav lb-next"
            aria-label="بعدی"
            onClick={() => show(1)}
          >
            <Icon name="chevron-left" />
          </button>
          <span className="lb-count">
            {siteNumber((lightbox?.index || 0) + 1)} /{" "}
            {siteNumber(lightbox?.items.length || 0)}
          </span>
        </div>
      </Dialog>
    </>
  );
}
function ProfileSpecs({
  talent: t,
  specialty: s,
  config,
}: {
  talent: SiteTalent;
  specialty: SiteSpecialty;
  config: SiteConfig;
}) {
  const uid = useId(),
    [tab, setTab] = useState(0),
    g = config.groups.find((g) => g.id === s.group),
    beginner = s.level === "interested";
  const rows: [string, string][] = [
    ["نقش", s.roles?.join("، ") || s.role || g?.name || "—"],
    ["شهر فعالیت", t.city || "—"],
    ["سطح تجربه", beginner ? "علاقمند" : "باتجربه"],
  ];
  if (t.referencePortfolio) {
    const fields: Record<string, [string, string]> = {
      acting: [
        "نوع اجرا",
        s.role === "مجری" ? "اجرا و گفت‌وگو" : "جلوی دوربین و صحنه",
      ],
      directing: ["حوزهٔ کارگردانی", "فیلم کوتاه و مستند"],
      production: ["حوزهٔ تولید", "سینما و سریال"],
      writing: ["قالب نوشتاری", "فیلمنامه و نمایشنامه"],
      image: ["حوزهٔ تصویربرداری", "داستانی و مستند"],
      editing: ["زمینهٔ تدوین", "مستند و فیلم کوتاه"],
      sound: ["زمینهٔ کار صوتی", "ضبط صحنه و پس‌تولید"],
      vfx: ["حوزهٔ جلوه‌های ویژه", "کامپوزیت و موشن‌گرافیک"],
      costume: ["حوزهٔ طراحی", "لباس صحنه و تصویر"],
      music: ["حوزهٔ موسیقی", "موسیقی متن و تنظیم"],
      makeup: ["سبک گریم", "گریم شخصیت و تئاتر"],
      talent_agent: ["حوزهٔ مدیریت", "برنامه‌ریزی و هماهنگی اجرا"],
      voice: ["نوع اجرا", "دوبله و روایت داستان"],
    };
    const first = beginner
      ? (["زمینهٔ مورد علاقه", s.interests?.[0] || s.role || ""] as [
          string,
          string,
        ])
      : fields[s.group];
    if (first) rows.unshift(first);
    if (s.group === "voice")
      rows.push(
        ["نوع صدا", t.gender === "female" ? "زنانه" : "مردانه"],
        ["بازهٔ صدا", t.gender === "female" ? "میانه تا زیر" : "بم تا میانه"],
        ["زبان اجرا", t.languages?.[0] || ""],
      );
  }
  if (s.group === "acting")
    rows.push(
      [
        "قد",
        t.appearance?.height ? fa(t.appearance.height) + " سانتی‌متر" : "—",
      ],
      ["رنگ مو", t.appearance?.hair || "—"],
      ["رنگ چشم", t.appearance?.eyes || "—"],
      [
        "جنسیت",
        t.gender === "female" ? "زن" : t.gender === "male" ? "مرد" : "—",
      ],
    );
  for (const [key, values] of Object.entries(s.filters || {}))
    if (values.length) rows.push([key, values.join("، ")]);
  const langs = s.languages?.length ? s.languages : t.languages || [],
    skills =
      beginner && s.interests?.length
        ? s.interests
        : s.skills?.length
          ? s.skills
          : t.skills || [];
  const panels = [
    <dl className="pf-spec-rows" key="general">
      {rows.map(([label, text]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>,
    <ul className="pf-spec-tags" key="languages">
      {langs.map((l) => (
        <li className="chip" key={l}>
          <Icon name="languages" />
          {l}
        </li>
      ))}
    </ul>,
    skills.length ? (
      <div key="skills">
        {beginner && <p className="pf-spec-note">زمینه‌های مورد علاقه</p>}
        <ul className="pf-spec-tags">
          {skills.map((l) => (
            <li className="chip" key={l}>
              {l}
            </li>
          ))}
        </ul>
      </div>
    ) : (
      <p className="pf-spec-note" key="empty">
        مهارتی برای این تخصص ثبت نشده است.
      </p>
    ),
  ];
  return (
    <section className="card box reveal pf-spec-box">
      <h3>
        <Icon name={s.group === "acting" ? "ruler" : g?.icon || "sparkles"} />
        مشخصات<span className="right pf-spec-context">{g?.name}</span>
      </h3>
      <div className="pf-spec-tabs" role="tablist" aria-label="بخش‌های مشخصات">
        {["مشخصات عمومی", "زبان و لهجه", "مهارت‌ها"].map((label, i) => (
          <button
            key={label}
            type="button"
            role="tab"
            id={uid + "-tab" + i}
            aria-selected={tab === i}
            aria-controls={uid + "-panel" + i}
            tabIndex={tab === i ? 0 : -1}
            onClick={() => setTab(i)}
            onKeyDown={(e) => tabsKey(e, i, 3, setTab)}
          >
            {label}
          </button>
        ))}
      </div>
      {panels.map((p, i) => (
        <div
          key={i}
          className="pf-spec-panel"
          role="tabpanel"
          id={uid + "-panel" + i}
          aria-labelledby={uid + "-tab" + i}
          tabIndex={0}
          hidden={tab !== i}
        >
          {p}
        </div>
      ))}
    </section>
  );
}
function ProfileReel({ media }: { media: SiteMedia }) {
  const app = useApp(),
    [open, setOpen] = useState(false);
  return (
    <>
      <section className="card box reveal">
        <h3>
          <Icon name="clapperboard" />
          ویدیوی معرفی (شوریل)
        </h3>
        <button
          className="reel"
          style={{ width: "100%" }}
          onClick={() => setOpen(true)}
        >
          <video src={media.url} preload="metadata" muted aria-hidden="true" />
          {app.phase !== "ready" && (
            <span className="lock-tag">
              <Icon name="lock" />
              برای تماشا وارد شوید
            </span>
          )}
          <span className="play">
            <Icon name="play" />
          </span>
        </button>
      </section>
      <Dialog
        id={"reel-" + media.id}
        open={open}
        onClose={() => setOpen(false)}
        labelledBy="profile-reel-title"
        closeAttribute="data-close-reel"
        className="modal wide"
      >
        <div className="modal-head">
          <h3 id="profile-reel-title">ویدیوی معرفی (شوریل)</h3>
          <button
            className="icon-btn"
            aria-label="بستن"
            onClick={() => setOpen(false)}
          >
            <Icon name="x" />
          </button>
        </div>
        {open &&
          (app.phase === "ready" ? (
            <video controls autoPlay className="site-player" src={media.url} />
          ) : (
            <div className="modal-body">
              <Link
                prefetch={false}
                href={"/login?next=" + encodeURIComponent(location.pathname)}
                className="btn btn-accent"
              >
                برای تماشا وارد شوید
              </Link>
            </div>
          ))}
      </Dialog>
    </>
  );
}
function ReferenceDemoReel({ image, name }: { image: string; name: string }) {
  const app = useApp(),
    path = usePathname(),
    [open, setOpen] = useState(false);
  const showGate = useProfileGate();
  return (
    <>
      <section className="card box reveal">
        <h3>
          <Icon name="clapperboard" />
          ویدیوی معرفی (شوریل)<span className="right">۱:۴۲</span>
        </h3>
        <button
          className="reel"
          style={{ width: "100%" }}
          onClick={() => {
            if (app.phase !== "ready") {
              showGate({ need: "login", context: "تماشای شوریل " + name });
              return;
            }
            setOpen(true);
          }}
        >
          <img src={image} alt="" />
          {app.phase !== "ready" && (
            <span className="lock-tag">
              <Icon name="lock" />
              برای تماشا وارد شوید
            </span>
          )}
          <span className="play">
            <Icon name="play" />
          </span>
          <span className="dur">۰۱:۴۲</span>
        </button>
      </section>
      <Dialog
        id="reference-demo-reel"
        open={open}
        onClose={() => setOpen(false)}
        labelledBy="reference-demo-reel-title"
        closeAttribute="data-close-demo-reel"
        className="modal wide"
      >
        {app.phase === "ready" ? (
          <>
            <div
              className="reel"
              style={{ borderRadius: 0, aspectRatio: "16/9" }}
            >
              <img src={image} alt="" style={{ filter: "brightness(.8)" }} />
              <span className="lock-tag">
                <Icon name="circle-play" />
                در حال پخش · نسخه نمایشی
              </span>
            </div>
            <div className="modal-body">
              <h3 id="reference-demo-reel-title">شوریل {name} — نسخه نمایشی</h3>
              <div className="progress">
                <i
                  style={
                    {
                      "--w": "100%",
                      animationDuration: "12s",
                    } as React.CSSProperties
                  }
                />
              </div>
              <div
                className="note"
                style={{ display: "flex", justifyContent: "space-between" }}
              >
                <span>شوریل {name}</span>
                <span>۰۱:۴۲</span>
              </div>
            </div>
          </>
        ) : (
          <div className="modal-body">
            <h3 id="reference-demo-reel-title">برای تماشا وارد شوید</h3>
            <Link
              prefetch={false}
              className="btn btn-accent"
              href={"/login?next=" + encodeURIComponent(path)}
            >
              ورود / ثبت‌نام
            </Link>
          </div>
        )}
        <div className="modal-foot">
          <button className="btn" onClick={() => setOpen(false)}>
            بستن
          </button>
        </div>
      </Dialog>
    </>
  );
}
function VoiceDemo({
  media,
  reference = false,
}: {
  media: SiteMedia;
  reference?: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null),
    [playing, setPlaying] = useState(false),
    [clock, setClock] = useState(0);
  return (
    <section className="card box reveal">
      <h3>
        <Icon name="audio-lines" />
        نمونه صدا
        {reference && <span className="right">صدای ساختگی</span>}
      </h3>
      <div className="voice">
        <button
          className="icon-btn"
          aria-label={playing ? "مکث نمونه صدا" : "پخش نمونه صدا"}
          aria-pressed={playing}
          onClick={() => {
            if (audio.current) {
              if (playing) audio.current.pause();
              else void audio.current.play().catch(() => setPlaying(false));
            }
          }}
        >
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <div
          className={"wave" + (playing ? " playing" : "")}
          aria-hidden="true"
        >
          {Array.from({ length: 64 }, (_, i) => (
            <i
              key={i}
              style={
                {
                  "--h":
                    18 +
                    Math.abs(Math.sin(i * 1.7) * 60 + Math.cos(i * 0.6) * 20) +
                    "%",
                  "--i": i,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
        <small className="muted">
          {clock === 0 && reference
            ? "۰:۱۲"
            : siteNumber(Math.floor(clock / 60)) +
              ":" +
              siteNumber(Math.floor(clock) % 60).padStart(2, "۰")}
        </small>
        <audio
          ref={audio}
          src={media.url}
          preload="none"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={() => setClock(audio.current?.currentTime || 0)}
        />
      </div>
    </section>
  );
}
export function ReferenceProfile({
  talent: rawTalent,
  config,
  similar,
  selectedGroup,
}: {
  talent: SiteTalent;
  config: SiteConfig;
  similar: SiteTalent[];
  selectedGroup?: string;
}) {
  const t = completeReferencePortfolio(rawTalent);
  const app = useApp(),
    s =
      t.specialties.find((s) => s.group === selectedGroup) || t.specialties[0],
    g = config.groups.find((g) => g.id === s.group),
    beginner = s.level === "interested",
    [photo, setPhoto] = useState(false);
  const gallery = (t.gallery || []).filter(
      (m) => !m.specialtyId || m.specialtyId === s.id,
    ),
    videos = gallery.filter((m) => m.type.startsWith("video/")),
    audios = gallery.filter((m) => m.type.startsWith("audio/"));
  const bio =
      s.bio ||
      (t.referencePortfolio
        ? beginner
          ? `به ${g?.name || "این تخصص"} علاقه دارم و برای نخستین همکاری در این زمینه تمرین می‌کنم.`
          : `در کنار تخصص اصلی، در زمینهٔ ${g?.name || "این تخصص"} هم فعالیت می‌کنم.`
        : t.bio) ||
      "",
    credits = s.credits?.length ? s.credits : s.resume ? [s.resume] : [];
  const awards =
    !beginner &&
    s.group === canonicalReferenceGroup(t.referencePortfolio?.group || "")
      ? t.referencePortfolio?.awards || []
      : [];
  return (
    <div className="s-wrap talent-profile">
      <div className="pf-head">
        <button
          className="pf-photo"
          aria-label="بزرگنمایی تصویر پروفایل"
          onClick={() => {
            if (t.img) setPhoto(true);
          }}
        >
          <SitePhoto src={t.img} alt={t.name} priority />
        </button>
        <div className="pf-id">
          <div className="crumb">
            <Link prefetch={false} href="/talents">
              هنرمندان
            </Link>
            <Icon name="chevron-left" />
            <Link prefetch={false} href={"/talents?group=" + s.group}>
              {g?.name}
            </Link>
          </div>
          <div className="tags">
            <PlanTag plan={t.plan} />
            {t.verified && (
              <span className="id-badge">
                <Icon name="badge-check" />
                هویت تایید شده
              </span>
            )}
            {t.available ? (
              <span className="chip green pf-availability">
                <span className="dot" />
                آماده همکاری
              </span>
            ) : (
              !beginner && <span className="chip">مشغول پروژه</span>
            )}
          </div>
          <h1>{t.name}</h1>
          <div className="pf-role">
            {s.roles?.join("، ") || s.role || g?.name} · {g?.name}{" "}
            <span className="chip pf-level">
              {beginner ? "علاقمند" : "باتجربه"}
            </span>
          </div>
          <div className="pf-facts">
            <span>
              <Icon name="map-pin" />
              {t.city}
            </span>
            {s.group === "acting" && t.age != null && (
              <span>
                <Icon name="cake" />
                {t.age < 12
                  ? "کودک"
                  : t.age < 18
                    ? "نوجوان"
                    : t.age < 36
                      ? "جوان"
                      : t.age < 60
                        ? "میانسال"
                        : "مسن"}{" "}
                ({siteNumber(t.age)} سال)
              </span>
            )}
            {!beginner && !!s.years && (
              <span>
                <Icon name="briefcase-business" />
                {siteNumber(s.years)} سال سابقه
              </span>
            )}
            <span>
              <Icon name="calendar" />
              عضو از {t.referencePortfolio?.joined || siteDate(t.joined)}
            </span>
          </div>
          {t.specialties.length > 1 && (
            <div
              className="pf-other-specialties"
              role="group"
              aria-label="گروه‌های شغلی دیگر"
            >
              <span>گروه‌های شغلی دیگر</span>
              <div className="pf-specialties">
                {t.specialties
                  .filter((x) => x.group !== s.group)
                  .map((x) => (
                    <Link
                      prefetch={false}
                      className="chip"
                      key={x.id}
                      href={
                        "/talent/" +
                        (t.publicHandle || t.id) +
                        "?group=" +
                        x.group
                      }
                    >
                      {x.roles?.[0] ||
                        x.role ||
                        config.groups.find((g) => g.id === x.group)?.name}
                    </Link>
                  ))}
              </div>
            </div>
          )}
        </div>
        <div className="pf-acts">
          <InviteButton handle={t.id} name={t.name} />
          <SaveButton kind="talent" target={t.id} name={t.name} full />
          <ShareButton title={t.name} />
        </div>
      </div>
      <div className="pf-layout">
        <div className="pf-main">
          <div className="pf-metrics">
            <div className="views-note">
              <Icon name="trending-up" />
              این پروفایل هفته گذشته {siteNumber(t.weeklyViews || 0)} بار دیده
              شده است
            </div>
            {!beginner && (
              <div className="pf-stats">
                {[
                  ["eye", "بازدید ۳۰ روز", t.views],
                  ["mail", "دعوت دریافتی", t.invites || 0],
                  [
                    "images",
                    "عکس گالری",
                    gallery.filter((m) => m.type.startsWith("image/")).length,
                  ],
                  [
                    "award",
                    "جوایز",
                    awards.length ||
                      gallery.filter(
                        (m) =>
                          m.category === "awards" ||
                          m.category === "actor_awards",
                      ).length,
                  ],
                ].map(([icon, label, n]) => (
                  <div className="reveal" key={label}>
                    <small>
                      <Icon name={String(icon)} />
                      {label}
                    </small>
                    <b>{siteNumber(Number(n))}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
          <section className="card box reveal">
            <h3>
              <Icon name="text" />
              درباره {t.name.split(" ")[0]}
            </h3>
            <p className="txt">{bio || "معرفی ثبت نشده است."}</p>
          </section>
          <ProfileImages key={s.id} talent={t} specialty={s} />
          {!beginner && s.group !== "voice" && t.referencePortfolio && (
            <ReferenceDemoReel
              image={t.referencePortfolio.reelImage}
              name={t.name}
            />
          )}
          {!beginner &&
            s.group !== "voice" &&
            videos.map((m) => <ProfileReel key={m.id} media={m} />)}
          {(s.group === "voice" ? audios : []).map((m) => (
            <VoiceDemo
              key={m.id}
              media={m}
              reference={!!t.referencePortfolio}
            />
          ))}
          <ProfileSpecs
            key={t.id + "specs"}
            talent={t}
            specialty={s}
            config={config}
          />
          {credits.length > 0 && (
            <section className="card box reveal pf-unboxed">
              <h3>
                <Icon name="film" />
                سوابق کاری
              </h3>
              <div className="timeline">
                {credits.map((c, i) => (
                  <div className="tl" key={i}>
                    <span
                      className="t-ico"
                      style={
                        {
                          "--tone": "var(--accent)",
                          "--tone-soft": "var(--accent-soft)",
                        } as React.CSSProperties
                      }
                    >
                      <Icon name="clapperboard" />
                    </span>
                    <div className="t-body">
                      <span>
                        <b>{s.structuredCredits?.[i]?.[1] || c}</b>
                        {s.structuredCredits?.[i]?.[2] && (
                          <p>{s.structuredCredits[i][2]}</p>
                        )}
                      </span>
                      {s.structuredCredits?.[i]?.[0] && (
                        <span className="yr">{s.structuredCredits[i][0]}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {!beginner &&
            (awards.length > 0 ||
              gallery.some(
                (m) => m.category === "awards" || m.category === "actor_awards",
              )) && (
              <section className="card box reveal">
                <h3>
                  <Icon name="award" />
                  جوایز و افتخارات
                </h3>
                <div className="timeline">
                  {awards.map((a) => (
                    <div className="tl" key={a}>
                      <span
                        className="t-ico"
                        style={
                          {
                            "--tone": "var(--violet)",
                            "--tone-soft": "var(--violet-soft)",
                          } as React.CSSProperties
                        }
                      >
                        <Icon name="trophy" />
                      </span>
                      <div className="t-body">
                        <b>{a}</b>
                      </div>
                    </div>
                  ))}
                  {gallery
                    .filter(
                      (m) =>
                        m.category === "awards" ||
                        m.category === "actor_awards",
                    )
                    .map((m) => (
                      <div className="tl" key={m.id}>
                        <span className="t-ico">
                          <Icon name="trophy" />
                        </span>
                        <div className="t-body">
                          <b>{m.name}</b>
                          <a
                            href={m.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <img src={m.url} alt={m.name} width="100" />
                          </a>
                        </div>
                      </div>
                    ))}
                </div>
              </section>
            )}
          {!beginner && !!t.memberOf?.length && (
            <section className="card box reveal pf-unboxed">
              <h3>
                <Icon name="users-round" />
                عضو گروه هنری
              </h3>
              {t.memberOf.map((x) => (
                <Link
                  prefetch={false}
                  key={x.id}
                  href={"/art-group/" + (x.publicHandle || x.id)}
                  className="mem"
                >
                  <img src={x.cover} alt="" />
                  <span>
                    <b>{x.name}</b>
                    <small>
                      {x.topic} · {x.city}
                    </small>
                  </span>
                </Link>
              ))}
            </section>
          )}
        </div>
        <aside className="pf-side">
          {app.me?.plan !== "gold" && (
            <div className="upsell-side">
              <h3 className="pf-upsell-title">
                <Icon name={app.me?.plan === "silver" ? "crown" : "sparkles"} />
                {app.me?.plan === "silver"
                  ? "شما هم برگزارکننده هستید؟"
                  : "پروفایل خودتان را بسازید"}
              </h3>
              <p>
                {app.me?.plan === "silver"
                  ? "با پلن طلایی فراخوان ثبت کنید و هنرمندان را مستقیم دعوت کنید."
                  : "تخصص‌ها و تصاویرتان را اضافه کنید تا در لیست هنرمندان دیده شوید."}
              </p>
              {app.me?.plan === "silver" ? (
                <button
                  className="btn btn-accent"
                  disabled={!config.paymentAvailable}
                  onClick={() => location.assign("/membership")}
                >
                  <Icon name="arrow-up-left" />
                  ارتقا به طلایی
                </button>
              ) : (
                <Link
                  prefetch={false}
                  href={app.phase === "ready" ? "/membership" : "/login"}
                  className="btn btn-accent"
                >
                  <Icon name="user-round-plus" />
                  {app.phase === "ready"
                    ? "ارتقای پروفایل"
                    : "ساخت پروفایل رایگان"}
                </Link>
              )}
            </div>
          )}
          <section className="card box">
            <h3>
              <Icon name="users-round" />
              پروفایل‌های مشابه
            </h3>
            <div className="sim">
              {similar.map((x) => {
                const match =
                  x.specialties.find((item) => item.group === s.group) ||
                  x.specialties[0];
                return (
                  <Link
                    prefetch={false}
                    href={
                      "/talent/" +
                      (x.publicHandle || x.id) +
                      (match ? "?group=" + match.group : "")
                    }
                    key={x.id}
                  >
                    <SitePhoto src={x.img} alt={x.name} />
                    <span>
                      <b>{x.name}</b>
                      <small>
                        {match?.role} · {x.city}
                      </small>
                    </span>
                    {x.plan !== "free" && <PlanTag plan={x.plan} />}
                  </Link>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
      <Dialog
        id="profile-photo"
        open={photo}
        onClose={() => setPhoto(false)}
        labelledBy="profile-photo-title"
        closeAttribute="data-close-photo"
        wrapClass="lightbox"
        className="reference-lightbox-content"
      >
        <div className="reference-lightbox-tools">
          <h3 className="sr-only" id="profile-photo-title">
            {t.name}
          </h3>
          <button
            className="icon-btn lb-close"
            aria-label="بستن"
            onClick={() => setPhoto(false)}
          >
            <Icon name="x" />
          </button>
        </div>
        <img src={t.img || undefined} alt={t.name} />
      </Dialog>
    </div>
  );
}
