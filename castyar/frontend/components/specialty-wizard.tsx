"use client";
import { useState } from "react";
import { useApp } from "./app-provider";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { SpecialtyCategoryPicker } from "./specialty-category-picker";
import { request } from "@/lib/api";
import { fa } from "@/lib/content";
import {
  emptyTaxonomy,
  validWorkURL,
  categoryPath,
  type SpecialtyTaxonomy,
} from "@/lib/specialty-taxonomy";
import { normaliseSpecialty, type Specialty } from "@/lib/types";

const STEPS = [
  "گروه و عنوان شغلی",
  "بیوگرافی و رویکرد",
  "پورتفولیو و افتخارات",
  "لینک‌ها و ثبت نهایی",
];
export function SpecialtyWizard({ onClose }: { onClose: () => void }) {
  const app = useApp(),
    [busy, setBusy] = useState(false);
  const d = app.specialtyEditor;
  if (!d) return null;
  const answers = d.taxonomy || emptyTaxonomy(),
    step = Math.max(1, Math.min(4, d.step)),
    isFinal = step === 4;
  const editing = app.specialties.some((s) => s.id === d.id);
  const linkError = answers.workLinks.some((l) => !validWorkURL(l.url.trim()))
    ? "لینک کامل با http یا https وارد کنید، یا ردیف خالی را حذف کنید."
    : new Set(answers.workLinks.map((l) => l.url.trim())).size !==
        answers.workLinks.length
      ? "لینک تکراری را حذف کنید."
      : "";
  const ready =
    !busy &&
    answers.categoryIds.length > 0 &&
    (app.entitlements.id !== "free" || answers.categoryIds.length === 1) &&
    (!isFinal || !linkError);
  function patch(update: Partial<Specialty>) {
    app.setSpecialtyEditor((prev) =>
      prev ? { ...prev, ...update, saved: false } : prev,
    );
  }
  function patchTaxonomy(update: Partial<SpecialtyTaxonomy>) {
    app.setSpecialtyEditor((prev) =>
      prev
        ? {
            ...prev,
            saved: false,
            taxonomy: { ...(prev.taxonomy || emptyTaxonomy()), ...update },
          }
        : prev,
    );
  }
  function close() {
    if (busy) return;
    if (!editing) app.setSpecialtyDraft(d);
    onClose();
  }
  function back() {
    if (busy) return;
    if (step === 1) {
      close();
      return;
    }
    patch({ step: step - 1 });
    document.getElementById("skillBody")?.scrollTo(0, 0);
  }
  async function next() {
    if (!ready || !d) return;
    setBusy(true);
    const snapshot = {
      ...d,
      taxonomy: {
        ...answers,
        workLinks: answers.workLinks.map((l) => ({
          title: l.title.trim(),
          url: l.url.trim(),
        })),
      },
      step: isFinal ? 4 : step + 1,
    };
    try {
      // Submitted specialties are saved atomically after the final step.
      const saved =
        isFinal || (d.status !== "submitted" && !linkError)
          ? normaliseSpecialty(
              await request<Specialty>(
                "/specialties" +
                  (d.id ? "/" + d.id : "") +
                  (isFinal ? "?submit=true" : ""),
                { method: d.id ? "PUT" : "POST", body: snapshot },
              ),
            )
          : snapshot;
      if (isFinal) {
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
  function textField(
    key: "artisticBio" | "directingStyle" | "portfolio" | "awards",
    label: string,
  ) {
    return (
      <label className="field full" key={key}>
        <span>{label}</span>
        <textarea
          id={`specialty-${key}`}
          className="textarea"
          rows={6}
          maxLength={20000}
          value={answers[key]}
          onChange={(e) => patchTaxonomy({ [key]: e.target.value })}
        />
        <small>
          {fa(answers[key].length)} از {fa(20000)} حرف
        </small>
      </label>
    );
  }
  return (
    <Dialog
      id="skillSheet"
      open
      onClose={close}
      busy={busy}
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
              اطلاعات تخصص خود را در ۴ مرحله تکمیل کنید.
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
      <ol className="skill-stepper" aria-label="مراحل ثبت تخصص">
        {STEPS.map((name, i) => (
          <li
            key={name}
            aria-label={`مرحلهٔ ${fa(i + 1)}: ${name}`}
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
      <div id="skillBody" className="skill-sheet-body" inert={busy}>
        <div className="wizard-stage-head">
          <div>
            <h3>{STEPS[step - 1]}</h3>
            <p>
              {step === 1
                ? "گروه کاری خود را انتخاب کنید."
                : "اطلاعات این بخش اختیاری است."}
            </p>
          </div>
          <span className="wizard-stage-index">مرحلهٔ {fa(step)} از ۴</span>
        </div>
        {step === 1 && (
          <SpecialtyCategoryPicker
            value={answers}
            onChange={patchTaxonomy}
            free={app.entitlements.id === "free"}
          />
        )}
        {step === 2 && (
          <section className="wizard-section taxonomy-text-fields">
            {textField("artisticBio", "بیوگرافی هنری")}
            {textField("directingStyle", "سبک و رویکرد کارگردانی")}
          </section>
        )}
        {step === 3 && (
          <section className="wizard-section taxonomy-text-fields">
            {textField("portfolio", "پورتفولیو پروژه‌ها")}
            {textField("awards", "جوایز و افتخارات")}
          </section>
        )}
        {step === 4 && (
          <>
            <section className="wizard-section taxonomy-links">
              <h3>لینک نمونه‌کار و سایر لینک‌ها</h3>
              <p className="sheet-lead">
                تا ۲۰ لینک برای نمونه‌کار، وب‌سایت یا صفحهٔ کاری خود اضافه کنید.
              </p>
              {answers.workLinks.map((link, i) => (
                <div className="taxonomy-link-row" key={i}>
                  <label className="field">
                    <span>عنوان لینک {fa(i + 1)}</span>
                    <input
                      className="input"
                      maxLength={200}
                      value={link.title}
                      placeholder="مثلاً نمونه‌کار فیلم کوتاه"
                      onChange={(e) =>
                        patchTaxonomy({
                          workLinks: answers.workLinks.map((l, n) =>
                            n === i ? { ...l, title: e.target.value } : l,
                          ),
                        })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>آدرس لینک</span>
                    <input
                      className="input"
                      dir="ltr"
                      type="url"
                      maxLength={2000}
                      value={link.url}
                      placeholder="https://…"
                      aria-invalid={!validWorkURL(link.url.trim())}
                      onChange={(e) =>
                        patchTaxonomy({
                          workLinks: answers.workLinks.map((l, n) =>
                            n === i ? { ...l, url: e.target.value } : l,
                          ),
                        })
                      }
                    />
                  </label>
                  <button
                    className="icon-btn"
                    type="button"
                    aria-label={`حذف لینک ${fa(i + 1)}`}
                    onClick={() =>
                      patchTaxonomy({
                        workLinks: answers.workLinks.filter((_, n) => n !== i),
                      })
                    }
                  >
                    <Icon name="trash-2" />
                  </button>
                </div>
              ))}
              <button
                className="btn"
                type="button"
                disabled={answers.workLinks.length >= 20}
                onClick={() =>
                  patchTaxonomy({
                    workLinks: [...answers.workLinks, { title: "", url: "" }],
                  })
                }
              >
                <Icon name="plus" />
                افزودن لینک
              </button>
              {linkError && (
                <p className="taxonomy-error" role="alert">
                  {linkError}
                </p>
              )}
            </section>
            <section className="wizard-section">
              <h3>تخصص‌های انتخاب‌شده</h3>
              <ul className="taxonomy-review">
                {answers.categories.map((c) => (
                  <li key={c.id}>{categoryPath(c)}</li>
                ))}
              </ul>
            </section>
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
            aria-busy={busy}
            onClick={() => void next()}
          >
            {busy ? (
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
            disabled={busy}
            aria-label={
              step === 1 ? "بازگشت به تخصص‌ها" : "بازگشت به مرحلهٔ قبل"
            }
            onClick={back}
          >
            <Icon name="arrow-right" />
            بازگشت
          </button>
        </div>
        <span className="skill-next-hint" role="status">
          {app.entitlements.id === "free" && answers.categoryIds.length > 1
            ? "در پلن رایگان فقط یک دسته‌بندی و یک زیرمجموعه انتخاب کنید."
            : !answers.categoryIds.length
              ? "حداقل یک مسیر تخصصی اضافه کنید."
              : isFinal && linkError
                ? linkError
                : "انتخاب‌ها را تأیید و ادامه دهید."}
        </span>
      </footer>
    </Dialog>
  );
}
