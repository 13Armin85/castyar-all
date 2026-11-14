"use client";
import { CenteredSelect } from "./centered-select";
// Renders the catalog API (profile types, their fields, and specialty groups)
// using only the project's existing form classes.
import { Fragment, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icon";
import { PendingUpload } from "./upload-progress";
import { toggle } from "./profile-fields";
import { upload } from "@/lib/api";
import {
  LABEL_PREFIX,
  accepted,
  fieldsOf,
  isMediaField,
  mediaLimit,
  selectItems,
  type Catalog,
  type CatalogField,
  type CatalogProfile,
  type SpecialtyGroup,
} from "@/lib/catalog";
import { fa, toEn } from "@/lib/content";
import type { Media } from "@/lib/types";

type Update = Partial<CatalogProfile>;
/** Accepts a patch or an updater, so late uploads never overwrite newer edits. */
type Patch = (patch: Update | ((prev: CatalogProfile) => Update)) => void;
type Value = unknown;
type SetValue = (next: Value | ((prev: Value) => Value)) => void;

export function Select({
  id,
  value,
  onChange,
  options,
  placeholder = "انتخاب کنید",
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <span className="sel-wrap">
      <CenteredSelect
        className="select"
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </CenteredSelect>
      <Icon name="chevron-down" />
    </span>
  );
}

function Chips({
  label,
  items,
  selected,
  onToggle,
  wizard = false,
}: {
  label: string;
  items: { value: string; label: string }[];
  selected: string[];
  onToggle: (value: string) => void;
  wizard?: boolean;
}) {
  return (
    <div
      className={wizard ? "skill-tags" : "lang-chips"}
      role="group"
      aria-label={label}
    >
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          className={
            wizard
              ? `skill-tag ${selected.includes(item.value) ? "selected" : ""}`
              : "lang-chip"
          }
          role="checkbox"
          aria-checked={selected.includes(item.value)}
          onClick={() => onToggle(item.value)}
        >
          {item.label}
          {wizard && (
            <Icon name={selected.includes(item.value) ? "check" : "plus"} />
          )}
        </button>
      ))}
    </div>
  );
}

/** Profile type (single choice) and its subtypes (multiple choice). */
export function TypePicker({
  catalog,
  value,
  onChange,
  idPrefix,
  hideType = false,
  wizard = false,
}: {
  catalog: Catalog;
  value: CatalogProfile;
  onChange: Patch;
  idPrefix: string;
  hideType?: boolean;
  wizard?: boolean;
}) {
  const type = catalog.types.find((t) => t.id === value.typeId);
  return (
    <>
      <div className="field" hidden={hideType}>
        <label htmlFor={idPrefix + "-type"}>
          <span>
            نوع پروفایل <em>*</em>
          </span>
        </label>
        <Select
          id={idPrefix + "-type"}
          value={value.typeId ? String(value.typeId) : ""}
          options={catalog.types.map((t) => ({
            value: String(t.id),
            label: t.name,
          }))}
          onChange={(raw) => {
            const id = Number(raw) || 0;
            if (id === value.typeId) return;
            onChange({
              typeId: id,
              subtypeIds: [],
            });
          }}
        />
        {type?.description && <span className="hint">{type.description}</span>}
      </div>
      {!!type?.subtypes.length && (
        <div className="field full">
          <label>زیرمجموعه‌های {type.name}</label>
          <Chips
            wizard={wizard}
            label={"زیرمجموعه‌های " + type.name}
            items={type.subtypes.map((s) => ({
              value: String(s.id),
              label: s.name,
            }))}
            selected={value.subtypeIds.map(String)}
            onToggle={(raw) =>
              onChange({
                subtypeIds: toggle(value.subtypeIds.map(String), raw).map(
                  Number,
                ),
              })
            }
          />
        </div>
      )}
    </>
  );
}

const IMAGE_LIMIT = 2 * 1024 * 1024,
  PDF_LIMIT = 20 * 1024 * 1024,
  OTHER_LIMIT = 50 * 1024 * 1024;
function allows(field: CatalogField, file: File) {
  const type =
    file.type ||
    (/\.pdf$/i.test(file.name)
      ? "application/pdf"
      : /\.png$/i.test(file.name)
        ? "image/png"
        : /\.jpe?g$/i.test(file.name)
          ? "image/jpeg"
          : "");
  const images = ["image/jpeg", "image/png"];
  return accepted(field).some((pattern) =>
    pattern === "image/*"
      ? images.includes(type)
      : pattern.endsWith("/*")
        ? type.startsWith(pattern.slice(0, -1))
        : pattern === type,
  );
}
function formatsOf(field: CatalogField) {
  const names: Record<string, string> = {
    "application/pdf": "PDF",
    "image/*": "JPG یا PNG",
    "image/jpeg": "JPG",
    "image/png": "PNG",
    "video/*": "ویدئو MP4، WebM یا MOV",
    "audio/*": "فایل صوتی",
  };
  return accepted(field)
    .map((a) => names[a] || a)
    .filter((v, i, all) => all.indexOf(v) === i)
    .join("، ");
}

function Preview({ field, item }: { field: CatalogField; item: Media }) {
  const name = item.name.toLowerCase();
  if (field.type === "gallery" || /\.(jpe?g|png)$/.test(name))
    return <img src={item.url} alt={item.name} />;
  if (field.type === "video_gallery" || /\.(mp4|webm|mov)$/.test(name))
    return <video src={item.url} preload="metadata" muted playsInline />;
  if (/\.(mp3|wav|ogg|oga|m4a|aac|flac)$/.test(name))
    return <audio src={item.url} controls preload="none" />;
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noreferrer"
      aria-label={"مشاهده " + item.name}
    >
      <Icon name="link" />
    </a>
  );
}

function MediaField({
  field,
  id,
  value,
  onChange,
  onBusy,
}: {
  field: CatalogField;
  id: string;
  value: Media[];
  onChange: SetValue;
  onBusy: (delta: number) => void;
}) {
  const [pending, setPending] = useState<Media[]>([]),
    [errors, setErrors] = useState<string[]>([]),
    [drag, setDrag] = useState(false),
    sequence = useRef(0),
    limit = mediaLimit(field),
    count = value.length + pending.length;
  function add(files: File[]) {
    const problems: string[] = [];
    let room = limit - count;
    for (const file of files) {
      if (!allows(field, file)) {
        problems.push(`فرمت «${file.name}» برای این بخش مجاز نیست.`);
        continue;
      }
      const max = file.type.startsWith("image/")
        ? IMAGE_LIMIT
        : file.type === "application/pdf"
          ? PDF_LIMIT
          : OTHER_LIMIT;
      if (file.size > max) {
        problems.push(`حجم «${file.name}» بیش از حد مجاز است.`);
        continue;
      }
      if (room <= 0) {
        problems.push(`حداکثر ${fa(limit)} فایل مجاز است.`);
        continue;
      }
      room--;
      const placeholder: Media = {
        id: --sequence.current,
        name: file.name,
        url: "",
        done: false,
        file,
      };
      setPending((prev) => [...prev, placeholder]);
      onBusy(1);
      void upload(file, "catalog")
        .then((saved) =>
          onChange((prev: Value) => [
            ...(Array.isArray(prev) ? prev : []),
            saved,
          ]),
        )
        .catch((error) =>
          setErrors((prev) => [
            ...prev,
            `«${file.name}» بارگذاری نشد: ${error instanceof Error ? error.message : ""}`,
          ]),
        )
        .finally(() => {
          setPending((prev) => prev.filter((p) => p.id !== placeholder.id));
          onBusy(-1);
        });
    }
    setErrors(problems);
  }
  return (
    <>
      <label
        className={`dropzone${drag ? " drag" : ""}${count >= limit ? " disabled" : ""}`}
        onDragEnter={(event) => {
          event.preventDefault();
          setDrag(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDrag(false);
          add([...event.dataTransfer.files]);
        }}
      >
        <span className="btn btn-file">
          <Icon name="plus" />
          انتخاب فایل
        </span>
        <small>
          {formatsOf(field)} · {fa(count)}
          {Number.isFinite(limit) ? ` از ${fa(limit)}` : " فایل"}
        </small>
        <input
          id={id}
          type="file"
          accept={accepted(field).join(",")}
          multiple={limit > 1}
          hidden
          disabled={count >= limit}
          onChange={(event) => {
            add([...(event.target.files || [])]);
            event.target.value = "";
          }}
        />
      </label>
      <div className="up-errors" role="alert">
        {errors.map((error, index) => (
          <div className="up-err" key={index}>
            <Icon name="circle-alert" />
            <span>{error}</span>
          </div>
        ))}
      </div>
      <div className="thumbs">
        {pending.map((item) => <PendingUpload key={item.id} file={item.file!} />)}
        {value.map((item) => (
          <div
            key={item.id}
            className={`thumb ${item.done ? "" : "loading"}`}
            data-id={item.id}
          >
            {item.done && <Preview field={field} item={item} />}
            {item.done && (
              <button
                type="button"
                className="t-del"
                aria-label={"حذف " + item.name}
                onClick={() =>
                  onChange((prev: Value) =>
                    (Array.isArray(prev) ? (prev as Media[]) : []).filter(
                      (media) => media.id !== item.id,
                    ),
                  )
                }
              >
                <Icon name="trash-2" />
              </button>
            )}
            <span className="t-badge">{item.name}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function ListField({
  id,
  itemLabel,
  values,
  onAdd,
  onRemove,
  pair,
}: {
  id: string;
  itemLabel: string;
  values: string[];
  onAdd: (value: string, extra: string) => void;
  onRemove: (index: number) => void;
  pair?: boolean;
}) {
  const [text, setText] = useState(""),
    [extra, setExtra] = useState("");
  function add() {
    if (!text.trim() || (pair && !extra.trim())) return;
    onAdd(text.trim(), extra.trim());
    setText("");
    setExtra("");
  }
  return (
    <>
      <div className="other-row">
        <input
          className="input"
          id={id}
          placeholder={pair ? "عنوان (مثلاً تلفن)" : itemLabel}
          value={text}
          maxLength={pair ? 100 : 300}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        {pair && (
          <input
            className="input"
            placeholder="مقدار"
            aria-label="مقدار"
            value={extra}
            maxLength={500}
            onChange={(event) => setExtra(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
          />
        )}
        <button type="button" className="btn btn-accent" onClick={add}>
          <Icon name="plus" />
          افزودن
        </button>
      </div>
      {!!values.length && (
        <div className="lang-chips" role="group" aria-label={itemLabel}>
          {values.map((item, index) => (
            <button
              key={item + index}
              type="button"
              className="lang-chip"
              role="checkbox"
              aria-checked="true"
              aria-label={"حذف " + item}
              onClick={() => onRemove(index)}
            >
              {item} ×
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function FieldInput({
  field: f,
  id,
  value,
  onChange,
  onBusy,
  wizard = false,
}: {
  field: CatalogField;
  id: string;
  value: Value;
  onChange: SetValue;
  onBusy: (delta: number) => void;
  wizard?: boolean;
}) {
  const text = typeof value === "string" ? value : "",
    list = Array.isArray(value) ? (value as string[]) : [];
  switch (f.type) {
    case "textarea":
    case "rich_text":
      return (
        <textarea
          className="textarea"
          id={id}
          rows={f.type === "rich_text" ? 5 : 3}
          maxLength={f.type === "rich_text" ? 20000 : 5000}
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case "date":
      return (
        <input
          className="input"
          id={id}
          dir="ltr"
          inputMode="numeric"
          placeholder="۱۳۷۵/۰۶/۲۱"
          maxLength={10}
          value={fa(text)}
          onChange={(event) =>
            onChange(toEn(event.target.value).replace(/[^\d/]/g, ""))
          }
        />
      );
    case "number":
      return (
        <input
          className="input"
          id={id}
          dir="ltr"
          inputMode="decimal"
          maxLength={16}
          value={fa(text)}
          onChange={(event) =>
            onChange(toEn(event.target.value).replace(/[^\d.]/g, ""))
          }
        />
      );
    case "select":
      return (
        <Select
          id={id}
          value={text}
          options={selectItems(f)}
          disabled={!selectItems(f).length}
          onChange={onChange}
        />
      );
    case "multiselect":
      return (
        <Chips
          wizard={wizard}
          label={f.label}
          items={selectItems(f)}
          selected={list}
          onToggle={(item) => onChange(toggle(list, item))}
        />
      );
    case "list":
      return (
        <ListField
          id={id}
          itemLabel={f.options?.item_label || f.label}
          values={list}
          onAdd={(item) => !list.includes(item) && onChange([...list, item])}
          onRemove={(index) => onChange(list.filter((_, i) => i !== index))}
        />
      );
    case "json": {
      const map =
        value && typeof value === "object" && !Array.isArray(value)
          ? (value as Record<string, string>)
          : {};
      const keys = Object.keys(map);
      return (
        <ListField
          id={id}
          pair
          itemLabel={f.label}
          values={keys.map((key) => key + ": " + map[key])}
          onAdd={(key, item) => onChange({ ...map, [key]: item })}
          onRemove={(index) =>
            onChange(
              Object.fromEntries(
                keys.filter((_, i) => i !== index).map((k) => [k, map[k]]),
              ),
            )
          }
        />
      );
    }
    case "gallery":
    case "video_gallery":
    case "file":
      return (
        <MediaField
          field={f}
          id={id}
          value={Array.isArray(value) ? (value as Media[]) : []}
          onChange={onChange}
          onBusy={onBusy}
        />
      );
    default:
      return (
        <input
          className="input"
          id={id}
          maxLength={300}
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
      );
  }
}

const WIDE = new Set([
  "textarea",
  "rich_text",
  "multiselect",
  "list",
  "json",
  "gallery",
  "video_gallery",
  "file",
]);

/** Every field the chosen profile type (and subtypes) defines. */
export function TypeFields({
  catalog,
  value,
  onChange,
  onBusy,
  idPrefix,
  empty,
  media,
  wizard = false,
}: {
  catalog: Catalog;
  value: CatalogProfile;
  onChange: Patch;
  onBusy: (delta: number) => void;
  idPrefix: string;
  empty?: ReactNode;
  /** Split the unchanged API fields across wizard steps. */
  media?: boolean;
  wizard?: boolean;
}) {
  const type = catalog.types.find((t) => t.id === value.typeId),
    fields = fieldsOf(type, value.subtypeIds).filter(
      (f) => media === undefined || isMediaField(f) === media,
    );
  if (!fields.length) return <>{empty}</>;
  return (
    <>
      {fields.map((f) => (
        <div
          className={`field${WIDE.has(f.type) ? " full" : ""}`}
          key={f.key}
          data-catalog-field={f.key}
        >
          <label
            htmlFor={
              f.type === "multiselect" ? undefined : idPrefix + "-" + f.key
            }
          >
            <span>
              {f.label}
              {f.is_required && (
                <>
                  {" "}
                  <em>*</em>
                </>
              )}
            </span>
          </label>
          <FieldInput
            wizard={wizard}
            field={f}
            id={idPrefix + "-" + f.key}
            value={value.fields[f.key]}
            onBusy={onBusy}
            onChange={(next) =>
              onChange((prev) => ({
                fields: {
                  ...prev.fields,
                  [f.key]:
                    typeof next === "function"
                      ? next(prev.fields[f.key])
                      : next,
                },
              }))
            }
          />
          {f.type === "date" && (
            <span className="hint">سال/ماه/روز به تاریخ شمسی</span>
          )}
        </div>
      ))}
    </>
  );
}

/** Schema sections split at "__LABEL__:" headings into choice blocks. */
export function schemaBlocks(items: string[]) {
  const blocks: { label: string; items: string[] }[] = [];
  for (const item of items) {
    if (item.startsWith(LABEL_PREFIX))
      blocks.push({ label: item.slice(LABEL_PREFIX.length), items: [] });
    else {
      if (!blocks.length) blocks.push({ label: "", items: [] });
      blocks[blocks.length - 1].items.push(item);
    }
  }
  return blocks.filter((b) => b.label || b.items.length);
}

/** The group's schema as choice chips; `wizard` uses the wizard's tag style. */
export function GroupSchema({
  group,
  filters,
  onChange,
  wizard,
}: {
  group: SpecialtyGroup;
  filters: Record<string, string[]>;
  onChange: (filters: Record<string, string[]>) => void;
  wizard?: boolean;
}) {
  return (
    <>
      {group.schema.map((section, index) => {
        const key = String(index),
          chosen = filters[key] || [],
          pick = (item: string) =>
            onChange({ ...filters, [key]: toggle(chosen, item) }),
          blocks = schemaBlocks(section.items);
        return wizard ? (
          <div className="job-roles" key={key} data-schema-section={key}>
            <h3>{section.title}</h3>
            {blocks.map((block, i) => (
              <Fragment key={i}>
                {block.label && <p>{block.label}</p>}
                {!!block.items.length && (
                  <div className="skill-tags">
                    {block.items.map((item) => (
                      <button
                        type="button"
                        key={item}
                        className={`skill-tag ${chosen.includes(item) ? "selected" : ""}`}
                        aria-pressed={chosen.includes(item)}
                        onClick={() => pick(item)}
                      >
                        {item}
                        <Icon name={chosen.includes(item) ? "x" : "plus"} />
                      </button>
                    ))}
                  </div>
                )}
              </Fragment>
            ))}
          </div>
        ) : (
          <div className="field full" key={key} data-schema-section={key}>
            <label>{section.title}</label>
            {blocks.map((block, i) => (
              <Fragment key={i}>
                {block.label && <span className="hint">{block.label}</span>}
                {!!block.items.length && (
                  <Chips
                    label={section.title}
                    items={block.items.map((item) => ({
                      value: item,
                      label: item,
                    }))}
                    selected={chosen}
                    onToggle={pick}
                  />
                )}
              </Fragment>
            ))}
          </div>
        );
      })}
    </>
  );
}

/** Specialty group (single choice), its jobs and its schema choices. */
export function GroupPicker({
  catalog,
  value,
  onChange,
  idPrefix,
}: {
  catalog: Catalog;
  value: CatalogProfile;
  onChange: Patch;
  idPrefix: string;
}) {
  const group = catalog.groups.find((g) => g.id === value.groupId);
  return (
    <>
      <div className="field">
        <label htmlFor={idPrefix + "-group"}>گروه تخصصی</label>
        <Select
          id={idPrefix + "-group"}
          value={value.groupId}
          options={catalog.groups.map((g) => ({
            value: g.id,
            label: g.icon + " " + g.label,
          }))}
          onChange={(groupId) =>
            groupId !== value.groupId &&
            onChange({ groupId, jobs: [], filters: {} })
          }
        />
      </div>
      {group && (
        <>
          <div className="field full">
            <label>عنوان‌های شغلی {group.label}</label>
            <Chips
              label={"عنوان‌های شغلی " + group.label}
              items={group.jobs.map((job) => ({ value: job, label: job }))}
              selected={value.jobs}
              onToggle={(job) => onChange({ jobs: toggle(value.jobs, job) })}
            />
          </div>
          <GroupSchema
            group={group}
            filters={value.filters}
            onChange={(filters) => onChange({ filters })}
          />
        </>
      )}
    </>
  );
}
