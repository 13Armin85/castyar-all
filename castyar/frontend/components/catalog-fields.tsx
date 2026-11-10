"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icon";
import { useApp } from "./app-provider";
import { upload, request } from "@/lib/api";
import { fa, toEn } from "@/lib/content";
import { MONTHS, calendar } from "@/lib/calendar";
import type { CatalogField, CatalogBirth } from "@/lib/profile-catalog";
import type { Media } from "@/lib/types";
function RichText({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (
      editor.current &&
      document.activeElement !== editor.current &&
      editor.current.innerHTML !== value
    )
      editor.current.innerHTML = value;
  }, [value]);
  function command(name: string) {
    editor.current?.focus();
    document.execCommand(name);
    if (editor.current) onChange(editor.current.innerHTML);
  }
  return (
    <div className="catalog-rich">
      <div className="catalog-toolbar" aria-label="قالب متن">
        <button
          type="button"
          onClick={() => command("bold")}
          aria-label="متن ضخیم"
        >
          <b>B</b>
        </button>
        <button
          type="button"
          onClick={() => command("italic")}
          aria-label="متن مورب"
        >
          <i>I</i>
        </button>
        <button type="button" onClick={() => command("insertUnorderedList")}>
          فهرست
        </button>
        <button type="button" onClick={() => command("insertOrderedList")}>
          فهرست شماره‌دار
        </button>
      </div>
      <div
        id={id}
        ref={editor}
        role="textbox"
        aria-multiline="true"
        aria-label="متن غنی"
        contentEditable
        suppressContentEditableWarning
        className="catalog-rich-editor"
        onInput={(e) => onChange(e.currentTarget.innerHTML)}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand(
            "insertText",
            false,
            e.clipboardData.getData("text/plain"),
          );
          if (editor.current) onChange(editor.current.innerHTML);
        }}
      />
    </div>
  );
}
function CatalogUpload({
  field,
  value,
  onChange,
}: {
  field: CatalogField;
  value: Media[];
  onChange: (v: Media[]) => void;
}) {
  const app = useApp(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    live = useRef(true),
    current = useRef(value);
  useEffect(() => {
    current.current = value;
  }, [value]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const accepted =
    field.type === "gallery"
      ? ["image/jpeg", "image/png"]
      : field.type === "video_gallery"
        ? ["video/*"]
        : Array.isArray(field.options?.accepted)
          ? field.options.accepted
          : [field.options?.accepted || ""];
  const max = field.options?.max || 1;
  async function add(files: File[]) {
    if (busy) return;
    setError("");
    if (value.length + files.length > max) {
      setError("حداکثر " + fa(max) + " فایل مجاز است.");
      return;
    }
    setBusy(true);
    app.setCatalogUploads((n) => n + 1);
    try {
      for (const file of files) {
        const mime =
          file.type ||
          (/\.pdf$/i.test(file.name)
            ? "application/pdf"
            : /\.(jpe?g|png)$/i.test(file.name)
              ? "image/" + (/png$/i.test(file.name) ? "png" : "jpeg")
              : "");
        if (
          !accepted.some((t) =>
            t.endsWith("/*") ? mime.startsWith(t.slice(0, -1)) : t === mime,
          )
        )
          throw Error("فرمت «" + file.name + "» مجاز نیست.");
        const image = mime.startsWith("image/"),
          video = mime.startsWith("video/"),
          audio = mime.startsWith("audio/");
        const limit = image ? 2 : video || audio ? 50 : 20;
        if (file.size > limit * 1024 * 1024)
          throw Error("حداکثر حجم این فایل " + fa(limit) + " مگابایت است.");
        const saved = await upload(
          file,
          image
            ? "profile_images"
            : video
              ? "profile_videos"
              : audio
                ? "profile_audio"
                : "profile_documents",
        );
        if (!live.current) {
          await request(saved.url.replace("/api/v1", ""), {
            method: "DELETE",
          }).catch(() => {});
          continue;
        }
        current.current = [...current.current, saved];
        onChange(current.current);
      }
    } catch (e) {
      if (live.current)
        setError(e instanceof Error ? e.message : "بارگذاری انجام نشد.");
    } finally {
      app.setCatalogUploads((n) => Math.max(0, n - 1));
      if (live.current) setBusy(false);
    }
  }
  return (
    <div className="catalog-upload">
      <label className={"dropzone " + (busy ? "disabled" : "")}>
        <span className="btn btn-file">
          <Icon name="upload" />
          {busy ? "در حال بارگذاری…" : "انتخاب فایل"}
        </span>
        <small>
          تا {fa(max)} فایل · تصویر JPG/PNG: ۲، ویدئو و صوت: ۵۰، PDF: ۲۰ مگابایت
        </small>
        <input
          type="file"
          accept={accepted.join(",")}
          multiple={max > 1}
          hidden
          disabled={busy || value.length >= max}
          data-catalog-upload={field.key}
          onChange={(e) => {
            void add([...(e.target.files || [])]);
            e.target.value = "";
          }}
        />
      </label>
      <div className="catalog-file-list">
        {value.map((m) => (
          <div key={m.id}>
            <a href={m.url} target="_blank" rel="noreferrer">
              <Icon name="file-text" />
              {m.name}
            </a>
            <button
              type="button"
              className="icon-btn"
              disabled={busy}
              aria-label={"حذف " + m.name}
              onClick={() => onChange(value.filter((x) => x.id !== m.id))}
            >
              <Icon name="trash-2" />
            </button>
          </div>
        ))}
      </div>
      {error && (
        <p className="catalog-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
function Choices({
  field,
  value,
  onChange,
}: {
  field: CatalogField;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const options = field.options?.items || [];
  return (
    <div>
      {options.length > 12 && (
        <input
          type="search"
          className="input catalog-search"
          placeholder={"جست‌وجو در " + field.label}
          aria-label={"جست‌وجو در " + field.label}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      <div className="lang-chips catalog-options">
        {options
          .filter((o) => !search || o.label.includes(search))
          .map((o) => (
            <button
              type="button"
              key={o.value}
              className="lang-chip"
              role="checkbox"
              aria-checked={value.includes(o.value)}
              data-catalog-option={o.value}
              onClick={() =>
                onChange(
                  value.includes(o.value)
                    ? value.filter((x) => x !== o.value)
                    : [...value, o.value],
                )
              }
            >
              {o.label}
            </button>
          ))}
      </div>
    </div>
  );
}
function List({
  field,
  value,
  onChange,
}: {
  field: CatalogField;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <div className="catalog-list">
      {value.map((s, i) => (
        <div key={i}>
          <input
            className="input"
            aria-label={
              (field.options?.item_label || field.label) + " " + fa(i + 1)
            }
            value={s}
            dir={field.key === "social_links" ? "ltr" : undefined}
            onChange={(e) =>
              onChange(value.map((x, j) => (i === j ? e.target.value : x)))
            }
          />
          <button
            className="icon-btn"
            type="button"
            aria-label="حذف مورد"
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            <Icon name="x" />
          </button>
        </div>
      ))}
      <button
        className="btn"
        type="button"
        onClick={() => onChange([...value, ""])}
        disabled={value.length >= 200}
      >
        <Icon name="plus" />
        افزودن {field.options?.item_label || "مورد"}
      </button>
    </div>
  );
}
function Jalali({
  id,
  value,
  onChange,
}: {
  id: string;
  value: CatalogBirth | null;
  onChange: (v: CatalogBirth | null) => void;
}) {
  const d = value || { y: 0, m: 0, d: 0 };
  return (
    <div className="catalog-date">
      <input
        id={id}
        className="input"
        aria-label="سال تولد"
        inputMode="numeric"
        placeholder="سال شمسی"
        value={d.y || ""}
        onChange={(e) =>
          onChange({
            ...d,
            y: Number(toEn(e.target.value).replace(/\D/g, "").slice(0, 4)),
          })
        }
      />
      <select
        className="select"
        aria-label="ماه تولد"
        value={d.m || ""}
        onChange={(e) => onChange({ ...d, m: Number(e.target.value) })}
      >
        <option value="">ماه</option>
        {MONTHS.map((m, i) => (
          <option key={m} value={i + 1}>
            {m}
          </option>
        ))}
      </select>
      <select
        className="select"
        aria-label="روز تولد"
        value={d.d || ""}
        onChange={(e) => onChange({ ...d, d: Number(e.target.value) })}
      >
        <option value="">روز</option>
        {Array.from(
          {
            length:
              d.y >= 1200 && d.y <= 1500 && d.m
                ? calendar.monthLen(d.y, d.m)
                : 31,
          },
          (_, i) => (
            <option key={i} value={i + 1}>
              {fa(i + 1)}
            </option>
          ),
        )}
      </select>
      {value && (
        <button
          type="button"
          className="icon-btn"
          aria-label="پاک کردن تاریخ"
          onClick={() => onChange(null)}
        >
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}
function ObjectFields({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const obj =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const rows = Object.entries(obj).map(([key, value]) => ({ key, value }));
  const [draftKey, setDraftKey] = useState(""),
    [error, setError] = useState("");
  function change(next: typeof rows) {
    onChange(Object.fromEntries(next.map((r) => [r.key, r.value])));
  }
  return (
    <div className="catalog-object">
      <div className="catalog-list">
        {rows.map((row, i) => (
          <div key={row.key}>
            <label className="catalog-object-key">{row.key}</label>
            {typeof row.value === "object" && row.value !== null ? (
              <textarea
                className="textarea"
                aria-label={row.key}
                value={JSON.stringify(row.value, null, 2)}
                onChange={(e) => {
                  try {
                    const v = JSON.parse(e.target.value);
                    change(
                      rows.map((r, j) => (j === i ? { ...r, value: v } : r)),
                    );
                  } catch {
                    setError(
                      "برای ویرایش اطلاعات تو در تو، از ویرایش پیشرفته استفاده کنید.",
                    );
                  }
                }}
              />
            ) : (
              <input
                className="input"
                aria-label={row.key}
                value={String(row.value ?? "")}
                onChange={(e) =>
                  change(
                    rows.map((r, j) =>
                      j === i ? { ...r, value: e.target.value } : r,
                    ),
                  )
                }
              />
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label={"حذف " + row.key}
              onClick={() => change(rows.filter((_, j) => j !== i))}
            >
              <Icon name="x" />
            </button>
          </div>
        ))}
      </div>
      <div className="catalog-object-add">
        <input
          className="input"
          placeholder="عنوان، مثلاً تلفن یا هزینهٔ روزانه"
          aria-label="عنوان اطلاعات"
          value={draftKey}
          onChange={(e) => {
            setDraftKey(e.target.value);
            setError("");
          }}
        />
        <button
          type="button"
          className="btn"
          onClick={() => {
            const key = draftKey.trim();
            if (!key || key in obj) {
              setError("یک عنوان جدید و غیرتکراری وارد کنید.");
              return;
            }
            change([...rows, { key, value: "" }]);
            setDraftKey("");
          }}
        >
          <Icon name="plus" />
          افزودن
        </button>
      </div>
      {error && (
        <p className="catalog-error" role="alert">
          {error}
        </p>
      )}
      <details className="catalog-json-advanced">
        <summary>ویرایش پیشرفته</summary>
        <textarea
          className="textarea"
          rows={4}
          dir="ltr"
          aria-label="اطلاعات JSON"
          value={
            typeof value === "string" ? value : JSON.stringify(obj, null, 2)
          }
          onChange={(e) => {
            try {
              onChange(e.target.value ? JSON.parse(e.target.value) : null);
            } catch {
              onChange(e.target.value);
            }
          }}
        />
        <small className="catalog-note">
          قالب شیء JSON؛ برای ساختارهای تو در تو.
        </small>
      </details>
    </div>
  );
}

export function CatalogFieldInput({
  field,
  value,
  onChange,
  prefix,
}: {
  field: CatalogField;
  value: unknown;
  onChange: (v: unknown) => void;
  prefix: string;
}) {
  const id = prefix + "-" + field.key;
  let control: React.ReactNode;
  switch (field.type) {
    case "multiselect":
      control = (
        <Choices
          field={field}
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
        />
      );
      break;
    case "select":
      control = (
        <>
          <select
            className="select"
            id={id}
            value={typeof value === "string" ? value : ""}
            disabled={!field.options?.items?.length}
            onChange={(e) => onChange(e.target.value)}
          >
            <option value="">انتخاب کنید</option>
            {field.options?.items?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {!field.options?.items?.length && (
            <small className="catalog-note">
              گزینه‌ای در اطلاعات ارسالی برای این فیلد تعریف نشده است.
            </small>
          )}
        </>
      );
      break;
    case "number":
      control = (
        <input
          id={id}
          className="input"
          type="number"
          min={0}
          max={1e12}
          step="any"
          value={typeof value === "number" ? value : ""}
          onChange={(e) =>
            onChange(e.target.value === "" ? null : Number(e.target.value))
          }
        />
      );
      break;
    case "date":
      control = (
        <Jalali
          id={id}
          value={value as CatalogBirth | null}
          onChange={onChange}
        />
      );
      break;
    case "rich_text":
      control = (
        <RichText
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={onChange}
        />
      );
      break;
    case "gallery":
    case "video_gallery":
    case "file":
      control = (
        <CatalogUpload
          field={field}
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
        />
      );
      break;
    case "list":
      control = (
        <List
          field={field}
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
        />
      );
      break;
    case "json":
      control = <ObjectFields value={value} onChange={onChange} />;
      break;
    case "textarea":
      control = (
        <textarea
          id={id}
          className="textarea"
          rows={4}
          maxLength={20000}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
      break;
    default:
      control = (
        <input
          id={id}
          className="input"
          maxLength={500}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
  return (
    <div
      className={"field catalog-field catalog-field-" + field.type}
      data-profile-field={field.key}
    >
      <label htmlFor={id}>
        {field.label}
        {field.is_required && <em> *</em>}
      </label>
      {control}
    </div>
  );
}
