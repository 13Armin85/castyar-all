"use client";
import { useState } from "react";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { fa } from "@/lib/content";
export function SpecialtySchema({
  group,
  answers,
  onChange,
}: {
  group: string;
  answers: Record<string, string[]>;
  onChange: (v: Record<string, string[]>) => void;
}) {
  const app = useApp(),
    schema = app.catalog?.groups.find((g) => g.id === group)?.schema || [],
    [search, setSearch] = useState("");
  if (!schema.length)
    return (
      <p className="sheet-lead">
        برای این گروه، فرم جزئی دیگری در اطلاعات ارسالی تعریف نشده است. عنوان
        شغلی و شرایط همکاری شما ذخیره می‌شود.
      </p>
    );
  return (
    <section className="catalog-schema">
      <input
        type="search"
        className="input catalog-search"
        placeholder="جست‌وجو در ویژگی‌ها و مهارت‌ها…"
        aria-label="جست‌وجو در فرم تخصص"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <p className="catalog-note">
        ویژگی‌های مرتبط با فعالیت خود را انتخاب کنید. تکمیل این گزینه‌ها اختیاری
        است.
      </p>
      {schema
        .map((s, i) => ({ s, i }))
        .filter(
          ({ s }) =>
            !search ||
            s.title.includes(search) ||
            s.items.some((v) => v.includes(search)),
        )
        .map(({ s, i }) => (
          <details
            className="catalog-section"
            key={i}
            open={search ? true : undefined}
          >
            <summary>
              <span>{s.title}</span>
              <span className="catalog-answer-count">
                {fa((answers[String(i)] || []).length)} انتخاب{" "}
                <Icon name="chevron-down" />
              </span>
            </summary>
            <div className="skill-tags">
              {s.items.map((value, j) =>
                value.startsWith("__LABEL__:") ? (
                  <h4 className="catalog-item-heading" key={j}>
                    {value.slice(10)}
                  </h4>
                ) : (
                  (!search ||
                    s.title.includes(search) ||
                    value.includes(search)) && (
                    <button
                      key={j}
                      type="button"
                      className={
                        "skill-tag " +
                        ((answers[String(i)] || []).includes(value)
                          ? "selected"
                          : "")
                      }
                      aria-pressed={(answers[String(i)] || []).includes(value)}
                      data-schema-section={i}
                      data-schema-value={value}
                      onClick={() => {
                        const old = answers[String(i)] || [];
                        onChange({
                          ...answers,
                          [String(i)]: old.includes(value)
                            ? old.filter((x) => x !== value)
                            : [...old, value],
                        });
                      }}
                    >
                      {value}
                      <Icon
                        name={
                          (answers[String(i)] || []).includes(value)
                            ? "x"
                            : "plus"
                        }
                      />
                    </button>
                  )
                ),
              )}
            </div>
          </details>
        ))}
    </section>
  );
}
