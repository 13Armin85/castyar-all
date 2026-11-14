"use client";
import { CenteredSelect } from "./centered-select";
import { useState, type CSSProperties } from "react";
import { Icon } from "./icon";
import { LANGS } from "@/lib/content";
import type { Appearance, Profile } from "@/lib/types";
export const toggle = (items: string[], value: string) =>
  items.includes(value)
    ? items.filter((item) => item !== value)
    : [...items, value];
const OPTIONS: Record<keyof Appearance, { label: string; values: string[] }> = {
  height: {
    label: "قد (متر)",
    values: [
      "زیر ۱ متر",
      "۱ تا ۱٫۳ متر",
      "۱٫۳ تا ۱٫۶ متر",
      "۱٫۶ تا ۱٫۸ متر",
      "۱٫۸ تا ۲ متر",
      "بالاتر از ۲ متر",
    ],
  },
  weight: {
    label: "تناسب وزن و قد",
    values: ["لاغر", "متوسط", "نیمه چاق", "کاملاً چاق", "درشت اندام"],
  },
  hair: {
    label: "رنگ مو",
    values: [
      "مشکی",
      "قهوه‌ای تیره",
      "قهوه‌ای روشن",
      "بلوند",
      "قرمز",
      "خاکستری",
      "سفید",
      "بدون مو",
      "سایر",
    ],
  },
  eyes: {
    label: "رنگ چشم",
    values: ["مشکی", "قهوه‌ای", "عسلی", "سبز", "آبی", "خاکستری", "سایر"],
  },
};
export function ActorFields({
  profile: p,
  onChange,
  abilities,
  onAbilities,
}: {
  profile: Profile;
  onChange: (patch: Partial<Profile>) => void;
  abilities: string[];
  onAbilities: (items: string[]) => void;
}) {
  const [invalidSpecial, setInvalidSpecial] = useState(false),
    [invalidOther, setInvalidOther] = useState(false);
  return (
    <div id="profilePage" className="actor-fields">
      <div className="panel-box">
        <section className="p-section" style={{ "--i": 1 } as CSSProperties}>
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="ruler" />
            </span>
            <div>
              <h2>ویژگی‌های ظاهری</h2>
            </div>
          </div>
          <div className="appearance-grid">
            {(
              Object.entries(OPTIONS) as [
                keyof Appearance,
                { label: string; values: string[] },
              ][]
            ).map(([key, option]) => (
              <div className="field" key={key}>
                <label htmlFor={"appearance-" + key}>{option.label}</label>
                <span className="sel-wrap">
                  <CenteredSelect
                    className="select"
                    id={"appearance-" + key}
                    data-appearance={key}
                    data-testid={"select-appearance-" + key}
                    value={p.appearance[key]}
                    onChange={(event) =>
                      onChange({
                        appearance: {
                          ...p.appearance,
                          [key]: event.target.value,
                        },
                      })
                    }
                  >
                    <option value="">انتخاب کنید</option>
                    {option.values.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </CenteredSelect>
                  <Icon name="chevron-down" />
                </span>
              </div>
            ))}
            <div className="field">
              <label htmlFor="specialAppearanceStatus">
                مشخصات ظاهری خاص دارید؟
              </label>
              <span className="sel-wrap">
                <CenteredSelect
                  className="select"
                  id="specialAppearanceStatus"
                  data-testid="select-special-appearance-status"
                  value={p.specialAppearanceStatus}
                  onChange={(event) => {
                    onChange({ specialAppearanceStatus: event.target.value });
                    setInvalidSpecial(false);
                  }}
                >
                  <option value="">انتخاب کنید</option>
                  <option value="no">خیر</option>
                  <option value="yes">بله</option>
                </CenteredSelect>
                <Icon name="chevron-down" />
              </span>
            </div>
            <form
              className={`profile-text-form full${invalidSpecial ? " invalid" : ""}`}
              id="specialAppearanceForm"
              noValidate
              hidden={p.specialAppearanceStatus !== "yes"}
              onSubmit={(event) => {
                event.preventDefault();
                if (!p.specialAppearance.trim()) {
                  setInvalidSpecial(true);
                  return;
                }
                onChange({
                  specialAppearance: p.specialAppearance.trim(),
                  profileSaved: { ...p.profileSaved, specialAppearance: true },
                });
              }}
            >
              <div className="field">
                <label htmlFor="specialAppearance">
                  اگر مشخصات ظاهری خاص دارید ذکر کنید.
                </label>
                <textarea
                  className="textarea"
                  id="specialAppearance"
                  data-testid="input-special-appearance"
                  rows={3}
                  aria-describedby="specialAppearanceError"
                  placeholder="مشخصات ظاهری خاص خود را بنویسید…"
                  disabled={p.specialAppearanceStatus !== "yes"}
                  required={p.specialAppearanceStatus === "yes"}
                  aria-required={p.specialAppearanceStatus === "yes"}
                  aria-invalid={invalidSpecial || undefined}
                  value={p.specialAppearance}
                  onChange={(event) => {
                    onChange({
                      specialAppearance: event.target.value,
                      profileSaved: {
                        ...p.profileSaved,
                        specialAppearance: false,
                      },
                    });
                    setInvalidSpecial(false);
                  }}
                />
                <span
                  className="field-err"
                  id="specialAppearanceError"
                  role="alert"
                >
                  <Icon name="circle-alert" />
                  مشخصات ظاهری خاص خود را بنویسید.
                </span>
              </div>
              <div className="profile-form-actions">
                <button
                  type="submit"
                  className={`btn btn-accent${p.profileSaved.specialAppearance ? " is-saved" : ""}`}
                  data-testid="save-special-appearance"
                  aria-label="ثبت مشخصات ظاهری خاص"
                >
                  <Icon name="check" />
                  <span data-save-label="">
                    {p.profileSaved.specialAppearance ? "ثبت شد" : "ثبت"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </section>
        <section className="p-section" style={{ "--i": 3 } as CSSProperties}>
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="activity" />
            </span>
            <div>
              <h2>مهارت‌های فردی</h2>
            </div>
          </div>
          <div className="lang-chips" role="group" aria-label="مهارت‌های فردی">
            {[
              "شنا",
              "سوارکاری",
              "موتورسواری",
              "رانندگی",
              "بدلکاری",
              "اسکیت",
              "رقص",
              "آکروباتیک",
            ].map((skill, i) => (
              <button
                key={skill}
                type="button"
                className="lang-chip personal-skill-chip"
                role="checkbox"
                aria-checked={p.personalSkills.includes(skill)}
                data-personal-skill={skill}
                data-testid={"toggle-personal-skill-" + i}
                onClick={() =>
                  onChange({ personalSkills: toggle(p.personalSkills, skill) })
                }
              >
                {skill}
              </button>
            ))}
          </div>
        </section>
        <section className="p-section" style={{ "--i": 5 } as CSSProperties}>
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="languages" />
            </span>
            <div>
              <h2>زبان و گویش</h2>
            </div>
          </div>
          <div className="lang-chips" role="group" aria-label="زبان و گویش">
            {LANGS.map((language) => (
              <button
                key={language}
                type="button"
                className="lang-chip"
                role="checkbox"
                aria-checked={p.langs.includes(language)}
                data-lang={language}
                onClick={() => {
                  onChange({ langs: toggle(p.langs, language) });
                  setInvalidOther(false);
                }}
              >
                {language}
              </button>
            ))}
          </div>
          <div
            className={`other-wrap ${p.langs.includes("سایر") ? "open" : ""}`}
            id="otherWrap"
          >
            <div>
              <div
                className={`other-field${invalidOther ? " invalid" : ""}`}
                id="otherField"
              >
                <label htmlFor="otherInput">
                  زبان یا گویش دیگر <em>*</em>
                </label>
                <div className="other-row">
                  <input
                    className="input"
                    id="otherInput"
                    placeholder="مثلاً بلوچی، عربی خوزستانی…"
                    value={p.otherLang}
                    autoComplete="off"
                    onChange={(event) => {
                      onChange({
                        otherLang: event.target.value,
                        profileSaved: { ...p.profileSaved, otherLang: false },
                      });
                      setInvalidOther(false);
                    }}
                    onBlur={() => {
                      if (p.langs.includes("سایر") && !p.otherLang.trim())
                        setInvalidOther(true);
                    }}
                  />
                  <button
                    type="button"
                    className={`btn btn-accent${p.profileSaved.otherLang ? " is-saved" : ""}`}
                    id="otherSave"
                    onClick={() => {
                      if (!p.otherLang.trim()) {
                        setInvalidOther(true);
                        return;
                      }
                      onChange({
                        otherLang: p.otherLang.trim(),
                        profileSaved: { ...p.profileSaved, otherLang: true },
                      });
                    }}
                  >
                    <span data-save-label="">
                      {p.profileSaved.otherLang ? "ثبت شد" : "ثبت"}
                    </span>
                  </button>
                </div>
                <span className="field-err">
                  <Icon name="circle-alert" />
                  پر کردن این فیلد الزامی است؛ یا «سایر» را از انتخاب‌ها حذف
                  کنید.
                </span>
              </div>
            </div>
          </div>
        </section>
        <section className="p-section">
          <div className="sec-head">
            <span className="s-ico">
              <Icon name="drama" />
            </span>
            <h2>توانایی بازیگری</h2>
          </div>
          <div className="lang-chips" role="group" aria-label="توانایی بازیگری">
            {["مونولوگ", "کمدی", "درام", "اکشن", "تبلیغاتی", "جلوی دوربین"].map(
              (ability, i) => (
                <button
                  key={ability}
                  type="button"
                  className="lang-chip acting-ability-chip"
                  role="checkbox"
                  aria-checked={abilities.includes(ability)}
                  data-ability={ability}
                  data-testid={"toggle-acting-ability-" + i}
                  onClick={() => onAbilities(toggle(abilities, ability))}
                >
                  {ability}
                </button>
              ),
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
