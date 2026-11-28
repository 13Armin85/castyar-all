"use client";
import { useEffect, useMemo, useState } from "react";
import { request } from "@/lib/api";
import {
  categoryPath,
  type SpecialtyCategory,
  type SpecialtyTaxonomy,
} from "@/lib/specialty-taxonomy";
import { CenteredSelect } from "./centered-select";
import { Icon } from "./icon";
import { fa } from "@/lib/content";

export function SpecialtyCategoryPicker({
  value,
  onChange,
}: {
  value: SpecialtyTaxonomy;
  onChange: (v: Partial<SpecialtyTaxonomy>) => void;
}) {
  const [categories, setCategories] = useState<SpecialtyCategory[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0);
  const [trail, setTrail] = useState<number[]>(
      value.categories[0]?.pathIds || [],
    ),
    [query, setQuery] = useState(""),
    [tree, setTree] = useState(false);
  useEffect(() => {
    let current = true;
    request<SpecialtyCategory[]>("/catalog/categories")
      .then((data) => {
        if (current) {
          setCategories(data);
          setError("");
        }
      })
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [attempt]);
  const children = useMemo(() => {
    const map = new Map<number | null, SpecialtyCategory[]>();
    for (const c of categories)
      map.set(c.parentId, [...(map.get(c.parentId) || []), c]);
    return map;
  }, [categories]);
  const byId = new Map(categories.map((c) => [c.id, c]));
  function add(c: SpecialtyCategory) {
    if (
      !c.parentId ||
      value.categoryIds.includes(c.id) ||
      value.categoryIds.length >= 100
    )
      return;
    onChange({
      categoryIds: [...value.categoryIds, c.id],
      categories: [...value.categories, c],
    });
  }
  function remove(id: number) {
    onChange({
      categoryIds: value.categoryIds.filter((n) => n !== id),
      categories: value.categories.filter((c) => c.id !== id),
    });
  }
  const normalize = (v: string) =>
    v
      .replace(/ي/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/\u200c/g, " ")
      .trim()
      .toLowerCase();
  const matches = categories.filter(
    (c) =>
      c.parentId &&
      normalize(categoryPath(c) + " " + c.nameEn).includes(normalize(query)),
  );
  function choice(c: SpecialtyCategory) {
    const selected = value.categoryIds.includes(c.id);
    return (
      <button
        type="button"
        className={`skill-tag${selected ? " selected" : ""}`}
        aria-pressed={selected}
        aria-label={(selected ? "حذف " : "انتخاب ") + categoryPath(c)}
        onClick={() => (selected ? remove(c.id) : add(c))}
      >
        <Icon name={selected ? "check" : "plus"} />
        {c.nameFa}
      </button>
    );
  }
  function branch(c: SpecialtyCategory) {
    const sub = children.get(c.id) || [];
    return (
      <li key={c.id}>
        {sub.length ? (
          <details>
            <summary>{c.nameFa}</summary>
            {c.parentId && choice(c)}
            <ul>{sub.map(branch)}</ul>
          </details>
        ) : (
          choice(c)
        )}
      </li>
    );
  }
  if (loading)
    return (
      <p role="status" className="sheet-lead">
        در حال دریافت دسته‌بندی‌ها…
      </p>
    );
  if (error)
    return (
      <div role="alert" className="taxonomy-error">
        <p>{error}</p>
        <button
          className="btn"
          type="button"
          onClick={() => {
            setLoading(true);
            setAttempt((v) => v + 1);
          }}
        >
          تلاش دوباره
        </button>
      </div>
    );
  if (!categories.length)
    return <p role="status">دسته‌بندی فعالی وجود ندارد.</p>;
  const selected = trail.length ? byId.get(trail[trail.length - 1]) : undefined;
  return (
    <div className="taxonomy-picker">
      <label className="field">
        <span>جست‌وجو در تمام دسته‌بندی‌ها</span>
        <input
          type="search"
          className="input"
          value={query}
          placeholder="نام تخصص یا مسیر آن…"
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {query.trim() ? (
        <div className="taxonomy-results" aria-live="polite">
          <p>{fa(matches.length)} نتیجه</p>
          {matches.map((c) => (
            <div className="taxonomy-result" key={c.id}>
              <span>{categoryPath(c)}</span>
              {choice(c)}
            </div>
          ))}
          {!matches.length && <p>دسته‌بندی مطابق جست‌وجوی شما پیدا نشد.</p>}
        </div>
      ) : (
        <>
          <div
            className="job-group-grid taxonomy-roots"
            role="radiogroup"
            aria-label="دسته‌های اصلی"
          >
            {(children.get(null) || []).map((c) => (
              <button
                type="button"
                className="job-group-card"
                key={c.id}
                role="radio"
                aria-checked={trail[0] === c.id}
                onClick={() => setTrail([c.id])}
              >
                <span className="job-group-icon">
                  <Icon
                    name={
                      c.group === "acting"
                          ? "drama"
                        : c.group === "directing"
                          ? "clapperboard"
                          : c.group === "production"
                            ? "film"
                              : "layout-grid"
                    }
                  />
                </span>
                <b>{c.nameFa}</b>
                <span className="job-radio">
                  {trail[0] === c.id && <Icon name="check" />}
                </span>
              </button>
            ))}
          </div>
          {trail.length > 0 && (
            <section className="job-roles taxonomy-cascade">
              <nav aria-label="مسیر دسته‌بندی" className="taxonomy-breadcrumb">
                {trail.map((id, i) => (
                  <button
                    type="button"
                    key={id}
                    onClick={() => setTrail(trail.slice(0, i + 1))}
                  >
                    {i > 0 && <span aria-hidden="true">← </span>}
                    {byId.get(id)?.nameFa}
                  </button>
                ))}
              </nav>
              <div className="taxonomy-selects">
                {trail.map((parentId, level) => {
                  const options = children.get(parentId) || [];
                  return options.length ? (
                    <label className="field" key={parentId}>
                      <span>زیرمجموعهٔ {byId.get(parentId)?.nameFa}</span>
                      <CenteredSelect
                        className="select"
                        id={`taxonomy-level-${level}`}
                        aria-label={`زیرمجموعهٔ ${byId.get(parentId)?.nameFa}`}
                        value={trail[level + 1] || ""}
                        onChange={(e) =>
                          setTrail([
                            ...trail.slice(0, level + 1),
                            ...(e.target.value ? [Number(e.target.value)] : []),
                          ])
                        }
                      >
                        <option value="">انتخاب کنید</option>
                        {options.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nameFa}
                          </option>
                        ))}
                      </CenteredSelect>
                    </label>
                  ) : null;
                })}
              </div>
              {selected?.parentId && (
                <button
                  className="btn btn-accent"
                  type="button"
                  disabled={value.categoryIds.includes(selected.id)}
                  onClick={() => add(selected)}
                >
                  <Icon name="plus" />
                  {value.categoryIds.includes(selected.id)
                    ? "این مسیر اضافه شده است"
                    : "افزودن این مسیر به تخصص‌ها"}
                </button>
              )}
            </section>
          )}
          <button
            className="btn taxonomy-tree-toggle"
            type="button"
            aria-expanded={tree}
            onClick={() => setTree(!tree)}
          >
        <Icon name="layout-grid" />
            {tree ? "بستن نمای درختی" : "نمایش درخت کامل دسته‌بندی‌ها"}
          </button>
          {tree && (
            <ul className="taxonomy-tree" aria-label="درخت دسته‌بندی‌ها">
              {(children.get(null) || []).map(branch)}
            </ul>
          )}
        </>
      )}
      <section className="taxonomy-selected" aria-label="تخصص‌های انتخاب‌شده">
        <h3>مسیرهای انتخاب‌شده ({fa(value.categoryIds.length)})</h3>
        {value.categoryIds.length ? (
          value.categoryIds.map((id) => {
            const c =
              byId.get(id) || value.categories.find((item) => item.id === id);
            return (
              <div className="taxonomy-result" key={id}>
                <span>
                  {c ? categoryPath(c) : "دسته‌بندی " + fa(id)}
                  {c && !c.isActive && " (غیرفعال)"}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={"حذف " + (c?.nameFa || fa(id))}
                  onClick={() => remove(id)}
                >
                  <Icon name="x" />
                </button>
              </div>
            );
          })
        ) : (
          <p className="sheet-lead">یک یا چند مسیر را انتخاب و اضافه کنید.</p>
        )}
      </section>
    </div>
  );
}
