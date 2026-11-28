"use client";
import { validWorkURL } from "@/lib/specialty-taxonomy";
import Link from "next/link";
import { request } from "@/lib/api";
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
  type SiteTalentProfile,
  type SiteProfileReel,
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
function ProfileImages({ profile: v }: { profile: SiteTalentProfile }) {
  const uid = useId(),
    [selected, setSelected] = useState(0),
    [lightbox, setLightbox] = useState<{
      items: SiteMedia[];
      index: number;
    } | null>(null);
  const galleries = v.galleries;
  const images = galleries[selected]?.images || [];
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
          {v.labels.gallery}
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
          <p className="pf-spec-note">{v.labels.emptyGallery}</p>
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
            {v.labels.gallery}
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
function ProfileSpecs({ profile: v }: { profile: SiteTalentProfile }) {
  const uid = useId(),
    [tab, setTab] = useState(0),
    rows = v.specifications,
    langs = v.languages,
    skills = v.skills,
    beginner = v.beginner,
    g = { name: v.groupName, icon: v.groupIcon };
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
        {beginner && <p className="pf-spec-note">{v.labels.interests}</p>}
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
        {v.labels.emptySkills}
      </p>
    ),
  ];
  return (
    <section className="card box reveal pf-spec-box">
      <h3>
        <Icon name={v.group === "acting" ? "ruler" : g.icon} />
        {v.labels.specifications}
        <span className="right pf-spec-context">{g?.name}</span>
      </h3>
      <div className="pf-spec-tabs" role="tablist" aria-label="بخش‌های مشخصات">
        {[v.labels.generalTab, v.labels.languagesTab, v.labels.skillsTab].map(
          (label, i) => (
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
          ),
        )}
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
function ProfileReel({
  reel,
  name,
  labels,
}: {
  reel: SiteProfileReel;
  name: string;
  labels: Record<string, string>;
}) {
  const app = useApp(),
    showGate = useProfileGate(),
    [open, setOpen] = useState(false),
    [resolved, setResolved] = useState<SiteProfileReel | null>(null),
    [error, setError] = useState("");
  return (
    <>
      <section className="card box reveal">
        <h3>
          <Icon name="clapperboard" />
          {labels.reel}
          {reel.headingDuration && (
            <span className="right">{reel.headingDuration}</span>
          )}
        </h3>
        <button
          className="reel"
          style={{ width: "100%" }}
          onClick={async () => {
            if (reel.requiresLogin && app.phase !== "ready") {
              showGate({ need: "login", context: "تماشای شوریل " + name });
              return;
            }
            setResolved(null);
            setError("");
            setOpen(true);
            try {
              setResolved(
                reel.resolveUrl
                  ? await request<SiteProfileReel>(reel.resolveUrl)
                  : reel,
              );
            } catch (err) {
              setError(
                err instanceof Error ? err.message : "دریافت ویدیو ممکن نشد",
              );
            }
          }}
        >
          <img src={reel.poster} alt="" />
          {reel.requiresLogin && app.phase !== "ready" && (
            <span className="lock-tag">
              <Icon name="lock" />
              {labels.reelLogin}
            </span>
          )}
          <span className="play">
            <Icon name="play" />
          </span>
          {reel.durationLabel && (
            <span className="dur">{reel.durationLabel}</span>
          )}
        </button>
      </section>
      <Dialog
        id={reel.mode === "preview" ? "reference-demo-reel" : "reel-" + reel.id}
        open={open}
        onClose={() => setOpen(false)}
        labelledBy="profile-reel-title"
        closeAttribute="data-close-reel"
        className="modal wide"
      >
        {error ? (
          <div className="modal-body">
            <h3 id="profile-reel-title">{labels.reel}</h3>
            <p role="alert">{error}</p>
          </div>
        ) : !resolved ? (
          <div className="modal-body">
            <h3 id="profile-reel-title">{labels.reel}</h3>
            <p role="status">در حال دریافت…</p>
          </div>
        ) : resolved.mode === "preview" ? (
          <>
            <div
              className="reel"
              style={{ borderRadius: 0, aspectRatio: "16/9" }}
            >
              <img
                src={resolved.poster}
                alt=""
                style={{ filter: "brightness(.8)" }}
              />
              <span className="lock-tag">
                <Icon name="circle-play" />
                {labels.demoPlaying}
              </span>
            </div>
            <div className="modal-body">
              <h3 id="profile-reel-title">
                شوریل {name} — {labels.demoReelSuffix}
              </h3>
              <div className="progress">
                <i
                  style={
                    {
                      "--w": "100%",
                      animationDuration: resolved.previewSeconds + "s",
                    } as React.CSSProperties
                  }
                />
              </div>
              <div
                className="note"
                style={{ display: "flex", justifyContent: "space-between" }}
              >
                <span>شوریل {name}</span>
                <span>{resolved.durationLabel}</span>
              </div>
            </div>
          </>
        ) : (
          <div className="modal-body">
            <h3 id="profile-reel-title">{labels.reel}</h3>
            {open && (
              <video
                src={resolved.url}
                poster={resolved.poster}
                controls
                autoPlay
                playsInline
                style={{ width: "100%" }}
              />
            )}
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
  labels,
}: {
  media: SiteMedia & { durationLabel?: string; wave?: number[] };
  reference?: boolean;
  labels: Record<string, string>;
}) {
  const audio = useRef<HTMLAudioElement>(null),
    [playing, setPlaying] = useState(false),
    [clock, setClock] = useState(0);
  return (
    <section className="card box reveal">
      <h3>
        <Icon name="audio-lines" />
        نمونه صدا
        {reference && <span className="right">{labels.demoAudio}</span>}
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
          {(media.wave || []).map((height, i) => (
            <i
              key={i}
              style={{ "--h": height + "%", "--i": i } as React.CSSProperties}
            />
          ))}
        </div>
        <small className="muted">
          {clock === 0 && media.durationLabel
            ? media.durationLabel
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
}: {
  talent: SiteTalent;
  config: SiteConfig;
}) {
  const t = rawTalent,
    v = t.profile,
    app = useApp(),
    s = t.specialties.find((item) => item.id === v.specialtyId)!,
    g = { name: v.groupName, icon: v.groupIcon },
    beginner = v.beginner,
    [photo, setPhoto] = useState(false),
    bio = v.bio,
    credits = v.credits,
    awards = v.awards;
  return (
    <div className="s-wrap talent-profile">
      <div className="pf-head">
        <button
          className="pf-photo"
          aria-label="بزرگنمایی تصویر پروفایل"
          onClick={() => {
            setPhoto(true);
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
            <Link
              prefetch={false}
              href={
                s.group === "general" ? "/talents" : "/talents?group=" + s.group
              }
            >
              {g?.name}
            </Link>
          </div>
          <div className="tags">
            <PlanTag plan={t.plan} />
            {t.verified && (
              <span className="id-badge">
                <Icon name="badge-check" />
                {v.labels.verified}
              </span>
            )}
            {t.available ? (
              <span className="chip green pf-availability">
                <span className="dot" />
                {v.labels.available}
              </span>
            ) : (
              !beginner &&
              (!t.importedProfile || t.availabilityKnown) && (
                <span className="chip">{v.labels.busy}</span>
              )
            )}
          </div>
          <h1>{t.name}</h1>
          <div className="pf-role">
            {v.roleLabel} · {v.groupName}{" "}
            <span className="chip pf-level">{v.levelLabel}</span>
          </div>
          <div className="pf-facts">
            {v.facts.map((fact, i) => (
              <span key={i}>
                <Icon name={fact.icon} />
                {fact.text}
              </span>
            ))}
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
              {v.weeklyMessage}
            </div>
            {v.metrics.length > 0 && (
              <div className="pf-stats">
                {v.metrics.map(({ icon, label, value: n }) => (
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
              {v.aboutTitle}
            </h3>
            <p className="txt">{bio}</p>
          </section>
          {v.directingStyle && (
            <section className="card box reveal">
              <h3>
                <Icon name="clapperboard" />
                سبک و رویکرد کارگردانی
              </h3>
              <p className="txt" style={{ whiteSpace: "pre-wrap" }}>
                {v.directingStyle}
              </p>
            </section>
          )}
          {!!v.workLinks?.length && (
            <section className="card box reveal">
              <h3>
                <Icon name="link" />
                لینک نمونه‌کار و سایر لینک‌ها
              </h3>
              <div className="profile-work-links">
                {v.workLinks
                  .filter((l) => validWorkURL(l.url))
                  .map((l) => (
                    <a
                      key={l.url}
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                    >
                      <Icon name="arrow-up-left" />
                      {l.title || l.url}
                    </a>
                  ))}
              </div>
            </section>
          )}
          <ProfileImages key={s.id} profile={v} />
          {v.reels.map((reel) => (
            <ProfileReel
              key={reel.id}
              reel={reel}
              name={t.name}
              labels={v.labels}
            />
          ))}
          {v.audio.map((m) => (
            <VoiceDemo
              key={m.id}
              media={m}
              reference={v.isDemo}
              labels={v.labels}
            />
          ))}
          <ProfileSpecs key={t.id + "specs"} profile={v} />
          {credits.length > 0 && (
            <section className="card box reveal pf-unboxed">
              <h3>
                <Icon name="film" />
                {v.labels.credits}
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
                        <b>{c[1]}</b>
                        {c[2] && <p>{c[2]}</p>}
                      </span>
                      {c[0] && <span className="yr">{c[0]}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {(awards.length > 0 || v.awardMedia.length > 0) && (
            <section className="card box reveal">
              <h3>
                <Icon name="award" />
                {v.labels.awards}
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
                {v.awardMedia.map((m) => (
                  <div className="tl" key={m.id}>
                    <span className="t-ico">
                      <Icon name="trophy" />
                    </span>
                    <div className="t-body">
                      <b>{m.name}</b>
                      <a href={m.url} target="_blank" rel="noopener noreferrer">
                        <img src={m.url} alt={m.name} width="100" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {!!v.memberOf.length && (
            <section className="card box reveal pf-unboxed">
              <h3>
                <Icon name="users-round" />
                {v.labels.groups}
              </h3>
              {v.memberOf.map((x) => (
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
                  ? v.labels.upgradeTitle
                  : v.labels.createTitle}
              </h3>
              <p>
                {app.me?.plan === "silver"
                  ? v.labels.upgradeCopy
                  : v.labels.createCopy}
              </p>
              {app.me?.plan === "silver" ? (
                <button
                  className="btn btn-accent"
                  disabled={!config.paymentAvailable}
                  onClick={() => location.assign("/membership")}
                >
                  <Icon name="arrow-up-left" />
                  {v.labels.upgradeLabel}
                </button>
              ) : (
                <Link
                  prefetch={false}
                  href={app.phase === "ready" ? "/membership" : "/login"}
                  className="btn btn-accent"
                >
                  <Icon name="user-round-plus" />
                  {app.phase === "ready"
                    ? v.labels.upgradeProfile
                    : v.labels.createLabel}
                </Link>
              )}
            </div>
          )}
          <section className="card box">
            <h3>
              <Icon name="users-round" />
              {v.labels.similar}
            </h3>
            <div className="sim">
              {v.similar.map((x) => {
                const match =
                  x.specialties.find((item) => item.group === x.displayGroup) ||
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
                        {x.displayRole} · {x.city}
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
        <SitePhoto src={t.img} alt={t.name} />
      </Dialog>
    </div>
  );
}
