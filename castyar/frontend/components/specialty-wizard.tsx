"use client";
import { useState } from "react";
import { useApp } from "./app-provider";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { TypePicker, TypeFields, GroupSchema } from "./catalog-fields";
import { request } from "@/lib/api";
import { fa } from "@/lib/content";
import { toggle } from "./profile-fields";
import {
  cleanCatalogProfile,
  emptyCatalogProfile,
  fieldsOf,
  isMediaField,
  missingRequired,
  type CatalogProfile,
} from "@/lib/catalog";
import { normaliseSpecialty, type Specialty } from "@/lib/types";

const STEPS = [
  "گروه و عنوان شغلی",
  "اطلاعات تخصص",
  "ویژگی‌ها و مهارت‌ها",
  "فایل‌ها و ثبت نهایی",
];

export function SpecialtyWizard({ onClose }: { onClose: () => void }) {
  const app = useApp(),
    [busy, setBusy] = useState(false);
  const d = app.specialtyEditor,
    catalog = app.catalog;
  if (!d || !catalog) return null;
  const group = catalog.groups.find((g) => g.id === d.group),
    type = catalog.types.find((t) => t.slug === group?.profile_type_slug),
    answers = d.catalog || emptyCatalogProfile(),
    hasMedia = fieldsOf(type, answers.subtypeIds).some(isMediaField),
    steps = hasMedia ? STEPS : STEPS.slice(0, 3),
    step = hasMedia ? d.step : Math.min(d.step, 3),
    isFinal = step === steps.length,
    editing = app.specialties.some((s) => s.id === d.id),
    free = app.entitlements.id === "free",
    working = busy || app.catalogUploads > 0,
    missing = missingRequired(catalog, answers),
    stageMissing = missing.filter((f) =>
      step === 2 ? !isMediaField(f) : true,
    ),
    ready =
      !working &&
      !!group &&
      !!type &&
      answers.typeId === type.id &&
      !!d.roles.length &&
      (!free || d.roles.length === 1) &&
      (step === 1 || (step === 3 && !isFinal) || !stageMissing.length);
  function patch(update: Partial<Specialty>) {
    app.setSpecialtyEditor((prev) =>
      prev ? { ...prev, ...update, saved: false } : prev,
    );
  }
  function patchCatalog(
    update:
      | Partial<CatalogProfile>
      | ((prev: CatalogProfile) => Partial<CatalogProfile>),
  ) {
    app.setSpecialtyEditor((prev) => {
      if (!prev) return prev;
      const current = prev.catalog || emptyCatalogProfile();
      return {
        ...prev,
        saved: false,
        catalog: {
          ...current,
          ...(typeof update === "function" ? update(current) : update),
        },
      };
    });
  }
  function close() {
    if (working) return;
    if (!editing) app.setSpecialtyDraft(d);
    onClose();
  }
  async function next() {
    if (!ready || !d) return;
    const submit = isFinal;
    setBusy(true);
    const snapshot = {
      ...d,
      catalog: cleanCatalogProfile(catalog, {
        ...answers,
        groupId: d.group,
        jobs: d.roles,
        filters: d.filters,
      }),
      step: submit ? 4 : step + 1,
      actor: { ...d.actor, avatar: "", gallery: [], awards: [], nid: "" },
    };
    try {
      const saved =
        submit || d.status !== "submitted"
          ? normaliseSpecialty(
              await request<Specialty>(
                "/specialties" +
                  (d.id ? "/" + d.id : "") +
                  (submit ? "?submit=true" : ""),
                { method: d.id ? "PUT" : "POST", body: snapshot },
              ),
            )
          : { ...snapshot, saved: true };
      if (submit) {
        app.rememberSpecialty(saved);
        app.toast("تخصص شما برای بررسی ثبت شد.", "circle-check-big");
        onClose();
      } else {
        app.setSpecialtyEditor(saved);
        if (saved.status === "draft") app.rememberSpecialty(saved);
      }
      document.getElementById("skillBody")?.scrollTo(0, 0);
    } catch (e) {
      app.report(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      id="skillSheet"
      open
      onClose={close}
      busy={working}
      as="section"
      step={step}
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
              {editing ? "ویرایش تخصص" : "ثبت تخصص یا علاقمندی"}
            </h2>
            <p id="skillSheetDescription">
              اطلاعات تخصص خود را در {fa(steps.length)} مرحله تکمیل کنید.
            </p>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          data-close-skill=""
          aria-label="بستن ثبت تخصص"
          disabled={working}
          onClick={close}
        >
          <Icon name="x" />
        </button>
      </header>
      <ol
        className="skill-stepper"
        aria-label="مراحل ثبت تخصص"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
      >
        {steps.map((name, i) => (
          <li
            key={name}
            className={i + 1 === step ? "current" : i + 1 < step ? "done" : ""}
            aria-current={i + 1 === step ? "step" : undefined}
          >
            <div className="skill-step">
              <span>{i + 1 < step ? <Icon name="check" /> : fa(i + 1)}</span>
              <b>{name}</b>
            </div>
          </li>
        ))}
      </ol>
      <div id="skillBody" className="skill-sheet-body" inert={working}>
        <div className="wizard-stage-head">
          <div>
            <h3>{STEPS[step - 1]}</h3>
            <p>{group?.label || "گروه کاری خود را انتخاب کنید."}</p>
          </div>
          <span className="wizard-stage-index">
            مرحلهٔ {fa(step)} از {fa(steps.length)}
          </span>
        </div>
        {step === 1 && (
          <>
            <div
              className="job-group-grid"
              role="radiogroup"
              aria-label="گروه شغلی"
            >
              {catalog.groups.map((g) => (
                <button
                  type="button"
                  className="job-group-card"
                  key={g.id}
                  role="radio"
                  aria-checked={d.group === g.id}
                  data-job-group={g.id}
                  onClick={() => {
                    if (d.group === g.id) return;
                    const selectedType = catalog.types.find(
                      (t) => t.slug === g.profile_type_slug,
                    );
                    const fields: Record<string, unknown> = {};
                    for (const [key, value] of [
                      ["first_name", app.account.first],
                      ["last_name", app.account.last],
                      [
                        "display_name",
                        (app.account.first + " " + app.account.last).trim(),
                      ],
                    ])
                      if (
                        value &&
                        selectedType?.fields.some((f) => f.key === key)
                      )
                        fields[key] = value;
                    patch({
                      group: g.id,
                      roles: [],
                      filters: {},
                      catalog: {
                        ...emptyCatalogProfile(),
                        typeId: selectedType?.id || 0,
                        fields,
                        groupId: g.id,
                      },
                    });
                  }}
                >
                  <span className="job-group-icon" aria-hidden="true">
                    {g.icon}
                  </span>
                  <b>{g.label}</b>
                  <span className="job-radio" aria-hidden="true">
                    {d.group === g.id && <Icon name="check" />}
                  </span>
                </button>
              ))}
            </div>
            {group && (
              <div className="job-roles" id="jobRoles">
                <h3>عنوان‌های مرتبط با {group.label}</h3>
                {free && <p>در پلن رایگان فقط یک عنوان شغلی را انتخاب کنید.</p>}
                <div
                  className="skill-tags"
                  role={free ? "radiogroup" : "group"}
                  aria-label="عنوان‌های شغلی"
                >
                  {group.jobs.map((role) => (
                    <button
                      type="button"
                      key={role}
                      className={`skill-tag ${d.roles.includes(role) ? "selected" : ""}`}
                      role={free ? "radio" : undefined}
                      aria-checked={free ? d.roles.includes(role) : undefined}
                      aria-pressed={free ? undefined : d.roles.includes(role)}
                      data-role-tag={role}
                      onClick={() =>
                        patch({ roles: free ? [role] : toggle(d.roles, role) })
                      }
                    >
                      {role}
                      <Icon name={d.roles.includes(role) ? "check" : "plus"} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {step === 2 && type && (
          <section className="wizard-section">
            <div className="appearance-grid">
              <div className="field full">
                <h3>{type.name}</h3>
              </div>
              <TypePicker
                hideType
                wizard
                catalog={{ ...catalog, types: [type] }}
                value={answers}
                onChange={patchCatalog}
                idPrefix="specialty"
              />
              <TypeFields
                wizard
                catalog={catalog}
                value={answers}
                onChange={patchCatalog}
                onBusy={app.trackUpload}
                idPrefix="specialty"
                media={false}
                empty={<p>برای این نوع تخصص فیلد دیگری تعریف نشده است.</p>}
              />
            </div>
          </section>
        )}
        {step === 3 && group && (
          <section className="wizard-section">
            <GroupSchema
              wizard
              group={group}
              filters={d.filters}
              onChange={(filters) => patch({ filters })}
            />
            {!group.schema.length && (
              <p>برای این گروه ویژگی دیگری تعریف نشده است؛ ادامه دهید.</p>
            )}
          </section>
        )}
        {step === 4 && (
          <section className="wizard-section">
            <div className="appearance-grid">
              <TypeFields
                wizard
                catalog={catalog}
                value={answers}
                onChange={patchCatalog}
                onBusy={app.trackUpload}
                idPrefix="specialty"
                media
              />
            </div>
            <p className="sheet-lead">{d.roles.join("، ")}</p>
          </section>
        )}
      </div>
      <footer className="skill-sheet-footer">
        <div className="skill-footer-actions">
          <button
            type="button"
            className="btn btn-accent skill-next"
            id="skillNext"
            disabled={!ready}
            aria-busy={working}
            onClick={() => void next()}
          >
            {working ? (
              "در حال ذخیره…"
            ) : isFinal ? (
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
            hidden={step === 1}
            disabled={working}
            onClick={() => patch({ step: Math.max(1, step - 1) })}
          >
            <Icon name="arrow-right" />
            بازگشت
          </button>
        </div>
        <span className="skill-next-hint" role="status">
          {app.catalogUploads
            ? "تا پایان بارگذاری فایل‌ها صبر کنید."
            : stageMissing.length && (step === 2 || isFinal)
              ? `تکمیل «${stageMissing[0].label}» الزامی است.`
              : "انتخاب‌ها را تأیید و ادامه دهید."}
        </span>
      </footer>
    </Dialog>
  );
}
