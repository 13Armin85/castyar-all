"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import { request } from "@/lib/api";
import type {
  SpecialtyCategory,
  SpecialtyTaxonomy,
} from "@/lib/specialty-taxonomy";
import { Icon } from "./icon";
import { useApp } from "./app-provider";

export function SpecialtyCategoryPicker({
  value,
  onChange,
  free,
}: {
  value: SpecialtyTaxonomy;
  onChange: (v: Partial<SpecialtyTaxonomy>) => void;
  free: boolean;
}) {
  const app = useApp();
  const [categories, setCategories] = useState<SpecialtyCategory[]>([]);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0);
  const [rootId, setRootId] = useState<number | null>(
    value.categories[0]?.rootId || null,
  );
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
    const out = new Map<number | null, SpecialtyCategory[]>();
    for (const c of categories)
      out.set(c.parentId, [...(out.get(c.parentId) || []), c]);
    return out;
  }, [categories]);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const selectedCategories = value.categoryIds.flatMap((id) => {
    const c = byId.get(id) || value.categories.find((item) => item.id === id);
    return c ? [c] : [];
  });
  const selected = (c: SpecialtyCategory) =>
    selectedCategories.some((item) => item.pathIds.includes(c.id));
  function choose(c: SpecialtyCategory) {
    let next: SpecialtyCategory[];
    if (free) next = [c];
    else if (selected(c))
      next = selectedCategories.filter((item) => !item.pathIds.includes(c.id));
    else
      next = [
        ...selectedCategories.filter(
          (item) => item.rootId === c.rootId && !c.pathIds.includes(item.id),
        ),
        c,
      ];
    onChange({ categoryIds: next.map((item) => item.id), categories: next });
  }
  function related(parent: SpecialtyCategory) {
    const items = children.get(parent.id) || [];
    if (!items.length) return null;
    return (
      <Fragment key={parent.id}>
        <div
          className="job-roles"
          id={parent.parentId === null ? "jobRoles" : `jobRoles-${parent.id}`}
        >
          <h3>عنوان‌های مرتبط با {parent.nameFa}</h3>
          {free && parent.parentId === null && (
            <p>در پلن رایگان فقط یک دسته‌بندی و یک زیرمجموعه را انتخاب کنید.</p>
          )}
          <div
            className="skill-tags"
            role={free ? "radiogroup" : "group"}
            aria-label={`زیرمجموعه‌های ${parent.nameFa}`}
          >
            {items.map((c) => (
              <button
                type="button"
                key={c.id}
                className={`skill-tag ${selected(c) ? "selected" : ""}`}
                role={free ? "radio" : undefined}
                aria-checked={free ? selected(c) : undefined}
                aria-pressed={free ? undefined : selected(c)}
                data-role-tag={c.id}
                onClick={() => choose(c)}
              >
                {c.nameFa}
                <Icon name={selected(c) ? "check" : "plus"} />
              </button>
            ))}
          </div>
        </div>
        {items.filter(selected).map(related)}
      </Fragment>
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
  const root = rootId ? byId.get(rootId) : undefined;
  return (
    <>
      <div className="job-group-grid" role="radiogroup" aria-label="گروه شغلی">
        {(children.get(null) || []).map((c) => (
          <button
            type="button"
            className="job-group-card"
            key={c.id}
            role="radio"
            aria-checked={rootId === c.id}
            data-job-group={c.group}
            onClick={() => {
              if (rootId === c.id) return;
              setRootId(c.id);
              onChange({ categoryIds: [], categories: [] });
            }}
          >
            <span className="job-group-icon" aria-hidden="true">
              {c.group === "cinematography" || c.group === "writing" ? (
                <Icon
                  name={
                    c.group === "cinematography" ? "video" : "file-pen-line"
                  }
                />
              ) : (
                app.catalog?.groups.find((g) => g.id === c.group)?.icon || (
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
                )
              )}
            </span>
            <b>{c.nameFa}</b>
            <span className="job-radio" aria-hidden="true">
              {rootId === c.id && <Icon name="check" />}
            </span>
          </button>
        ))}
      </div>
      {root && related(root)}
    </>
  );
}
