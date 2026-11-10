"use client";
import { useState } from "react";
import { useApp } from "./app-provider";
import { CatalogFieldInput } from "./catalog-fields";
import { Icon } from "./icon";
import { emptyProfessional, missingRequired } from "@/lib/profile-catalog";
import { fa } from "@/lib/content";
export function ProfessionalProfileFields() {
  const app = useApp(),
    p = app.profile.professional || emptyProfessional(),
    type = app.catalog?.profileTypes.find((t) => t.id === p.typeId),
    [subtypeSearch, setSubtypeSearch] = useState("");
  const missing = type ? missingRequired(type, p) : [];
  function choose(id: number) {
    if (id === p.typeId) return;
    const next = emptyProfessional(id);
    if (id === 2) {
      next.fields.first_name = app.account.first;
      next.fields.last_name = app.account.last;
    }
    app.editProfile({ professional: next });
    setSubtypeSearch("");
  }
  return (
    <section className="p-section catalog-profile">
      <div className="sec-head">
        <span className="s-ico">
          <Icon name="id-card" />
        </span>
        <div>
          <h2>نوع و اطلاعات پروفایل</h2>
          <p className="catalog-note">
            فرم متناسب با نوع فعالیت شما نمایش داده می‌شود.
          </p>
        </div>
        <span className="count">
          {p.status === "complete" ? "تکمیل‌شده" : "در حال تکمیل"}
        </span>
      </div>
      <div className="field">
        <label htmlFor="profileType">نوع پروفایل</label>
        <select
          id="profileType"
          className="select"
          value={p.typeId}
          disabled={!app.catalog || app.catalogUploads > 0}
          onChange={(e) => choose(Number(e.target.value))}
        >
          {app.catalog?.profileTypes.map((t) => (
            <option value={t.id} key={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        {type?.description && (
          <p className="catalog-note">{type.description}</p>
        )}
      </div>
      {type && type.subtypes.length > 0 && (
        <div className="field">
          <label htmlFor="profileSubtypeSearch">زیرنوع‌های {type.name}</label>
          {type.subtypes.length > 12 && (
            <input
              className="input catalog-search"
              type="search"
              id="profileSubtypeSearch"
              placeholder="جست‌وجوی زیرنوع…"
              value={subtypeSearch}
              onChange={(e) => setSubtypeSearch(e.target.value)}
            />
          )}
          <div className="lang-chips catalog-subtypes">
            {type.subtypes
              .filter((s) => !subtypeSearch || s.name.includes(subtypeSearch))
              .map((s) => (
                <button
                  className="lang-chip"
                  type="button"
                  role="checkbox"
                  aria-checked={p.subtypeIds.includes(s.id)}
                  key={s.id}
                  data-profile-subtype={s.id}
                  onClick={() =>
                    app.editProfile({
                      professional: {
                        ...p,
                        status: "draft",
                        subtypeIds: p.subtypeIds.includes(s.id)
                          ? p.subtypeIds.filter((id) => id !== s.id)
                          : [...p.subtypeIds, s.id],
                      },
                    })
                  }
                >
                  {s.name}
                </button>
              ))}
          </div>
          <small className="catalog-note">
            {fa(p.subtypeIds.length)} مورد انتخاب شده
          </small>
        </div>
      )}
      <div className="catalog-fields">
        {type?.fields
          .map((field, index) => ({ field, index }))
          .sort(
            (a, b) =>
              a.field.sort_order - b.field.sort_order || a.index - b.index,
          )
          .map(({ field }) => (
            <CatalogFieldInput
              key={type.id + "-" + field.key}
              prefix={"profile-" + type.id}
              field={field}
              value={p.fields[field.key]}
              onChange={(v) => app.editProfessionalField(field.key, v)}
            />
          ))}
      </div>
      {type && !type.fields.length && (
        <p className="catalog-note">
          برای این نوع پروفایل فیلد تکمیلی تعریف نشده است؛ اطلاعات عمومی و
          زیرنوع‌های انتخابی ذخیره می‌شوند.
        </p>
      )}
      {missing.length > 0 && (
        <p className="catalog-note">
          {fa(missing.length)} فیلد الزامی باقی مانده است. می‌توانید پیش‌نویس را
          ذخیره کنید.
        </p>
      )}
    </section>
  );
}
