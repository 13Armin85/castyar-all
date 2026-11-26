"use client";
import { CenteredSelect } from "./centered-select";
import Link from "next/link";
import { useState } from "react";
import { useApp } from "./app-provider";
import { ExpiredBanner } from "./expired-banner";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { SpecialtyWizard } from "./specialty-wizard";
import { DEFAULT_AVATAR, PLANS, fa } from "@/lib/content";
import { emptyCatalogProfile, catalogMedia } from "@/lib/catalog";
import { normaliseProfile, type Specialty } from "@/lib/types";
export function SkillsPage() {
  const app = useApp(),
    [wizardOpen, setWizardOpen] = useState(false),
    [upgrade, setUpgrade] = useState(false),
    [statusFilter, setStatusFilter] = useState("all"),
    groups = app.catalog?.groups || [],
    entries = [...app.specialties].sort((a, b) => a.id - b.id),
    empty = !entries.length,
    free = app.entitlements.id === "free";
  const visible = entries.filter(
    (e) =>
      statusFilter === "all" || (e.reviewStatus || "review") === statusFilter,
  );
  const locked = (entry: Specialty) =>
    free && entries.length > 1 && entry.id !== entries[0].id;
  function open(record?: Specialty) {
    if (record && locked(record)) return;
    if (!record && free && entries.length) {
      setUpgrade(true);
      return;
    }
    const draft = record
      ? { ...structuredClone(record), step: 1 }
      : structuredClone(
          app.specialtyEditor?.status === "draft"
            ? app.specialtyEditor
            : app.specialtyDraft,
        ) || {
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
          experience: "",
          experiences: [],
          resume: "",
          resumeSaved: false,
          travel: "",
          images: [],
          videos: [],
          status: "draft" as const,
        };
    const definition = app.catalog?.types.find(
      (t) =>
        t.slug === groups.find((g) => g.id === draft.group)?.profile_type_slug,
    );
    if (definition && !draft.catalog) {
      const previous = app.profile.catalog;
      draft.catalog =
        previous?.typeId === definition.id
          ? {
              ...structuredClone(previous),
              groupId: draft.group,
              jobs: draft.roles,
              filters: draft.filters,
            }
          : {
              ...emptyCatalogProfile(),
              typeId: definition.id,
              groupId: draft.group,
            };
      for (const [key, value] of [
        ["first_name", app.account.first],
        ["last_name", app.account.last],
      ])
        if (
          value &&
          definition.fields.some((f) => f.key === key) &&
          !draft.catalog.fields[key]
        )
          draft.catalog.fields[key] = value;
    }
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
        <ExpiredBanner />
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
                <CenteredSelect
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
                    ["rejected", "رد شده"],
                    ["review", "در حال بررسی"],
                  ].map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </CenteredSelect>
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
                  className={`specialty-card card${locked(entry) ? " is-plan-locked" : ""}`}
                  data-specialty={entry.id}
                >
                  <div className="specialty-cover">
                    <img
                      src={
                        catalogMedia(entry.catalog).find((m) =>
                          /\.(png|jpe?g)$/i.test(m.name),
                        )?.url ||
                        entry.images[0]?.url ||
                        DEFAULT_AVATAR
                      }
                      alt={"کاور " + (g?.label || "")}
                    />
                    <span className="specialty-review">
                      <Icon name="clock-3" />
                      {entry.reviewStatus === "active"
                        ? "فعال"
                        : entry.reviewStatus === "rejected"
                          ? "رد شده"
                        : entry.reviewStatus === "revision"
                          ? "نیازمند ویرایش"
                          : "در حال بررسی کارشناسان"}
                    </span>
                  </div>
                  {locked(entry) && (
                    <div className="plan-lock-overlay">
                      <Icon name="lock" />
                      <b>اتمام اعتبار پلن</b>
                    </div>
                  )}
                  <div className="specialty-info">
                    <div className="specialty-person">
                      <span className="specialty-name">
                        {(app.account.first + " " + app.account.last).trim() ||
                          "کاربر کست‌یار"}
                      </span>
                      <span className="specialty-kind">
                        {entry.catalog
                          ? entry.roles.join("، ")
                          : entry.experience === "experienced"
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
                        disabled={locked(entry)}
                        onClick={() => open(entry)}
                      >
                        <Icon name="pencil" />
                        ویرایش
                      </button>
                      <span className="specialty-image-count">
                        {fa(
                          entry.catalog
                            ? catalogMedia(entry.catalog).length
                            : entry.images.length,
                        )}{" "}
                        {entry.catalog ? "فایل" : "تصویر"}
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
      {wizardOpen && <SpecialtyWizard onClose={() => setWizardOpen(false)} />}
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
          <h2 id="upgradeTitle">
            {app.me?.plan === "expired"
              ? "تمدید پلن برای تخصص‌های بیشتر"
              : "تخصص‌های بیشتر با ارتقای پلن"}
          </h2>
          <p>
            {app.me?.plan === "expired"
              ? "اعتبار پلن شما به پایان رسیده و پروفایل در حالت رایگان با محدودیت ۱ تخصص قرار دارد. برای فعال‌سازی دوباره تخصص‌ها، پلن خود را تمدید کنید."
              : "شما از پروفایل رایگان با محدودیت ۱ تخصص استفاده می‌کنید. برای افزودن تخصص‌های بیشتر، پلن خود را ارتقا دهید."}
          </p>
        </div>
        <div className="modal-foot">
          <Link
            className="btn btn-accent"
            href="/plans"
            id="skillUpgradeLink"
            onClick={() => setUpgrade(false)}
          >
            {app.me?.plan === "expired" ? "تمدید پلن" : "ارتقای پلن"}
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
