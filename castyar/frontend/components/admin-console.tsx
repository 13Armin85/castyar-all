"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type MouseEvent } from "react";
import { APIError, request } from "@/lib/api";
import { fa } from "@/lib/content";
import { useApp } from "./app-provider";
import { Dialog } from "./dialog";
import { Icon } from "./icon";

type Access = { role: string; sections: string[]; profileId: number };
type Item = {
  id: number;
  title: string | null;
  subtitle: string | null;
  status: string;
  version?: number;
  [key: string]: unknown;
};
type Page = { items: Item[]; total: number; page: number; pageSize: number };
type Operation = { key: string; label: string };
const sections = [
  ["users", "کاربران و مدیران", "users"],
  ["profiles", "پروفایل‌ها", "user-round"],
  ["specialties", "بررسی تخصص‌ها", "sparkles"],
  ["groups", "گروه‌های هنری", "users"],
  ["projects", "پروژه‌ها", "clapperboard"],
  ["calls", "فراخوان‌ها", "megaphone"],
  ["applications", "درخواست‌های فراخوان", "clipboard-check"],
  ["content", "مجله و کارگاه‌ها", "file-text"],
  ["categories", "دسته‌بندی‌ها", "layout-grid"],
  ["registrations", "ثبت‌نام کارگاه‌ها", "calendar"],
  ["support", "پشتیبانی و گزارش‌ها", "messages-square"],
  ["offers", "قیمت پلن‌ها", "wallet"],
  ["settings", "تنظیمات سایت", "sliders-horizontal"],
  ["audit", "تاریخچهٔ مدیریت", "list-checks"],
] as const;

const roles: Record<string, string> = {
  none: "کاربر عادی",
  owner: "مدیر کل",
  users: "مدیر کاربران",
  moderator: "ناظر سامانه",
  editor: "مدیر محتوا",
  support: "پشتیبان",
};
const labels: Record<string, string> = {
  active: "فعال",
  suspended: "تعلیق",
  approved: "تأییدشده",
  review: "در حال بررسی",
  revision: "نیازمند اصلاح",
  rejected: "ردشده",
  draft: "پیش‌نویس",
  hidden: "پنهان",
  archived: "بایگانی",
  published: "منتشرشده",
  open: "باز",
  closed: "بسته",
  new: "جدید",
  pending: "در انتظار",
  accepted: "پذیرفته",
  short: "فهرست کوتاه",
  resolved: "رسیدگی‌شده",
  recorded: "ثبت‌شده",
  reserved: "رزرو",
  confirmed: "تأییدشده",
  cancelled: "لغوشده",
  free: "رایگان",
  silver: "نقره‌ای",
  gold: "طلایی",
  article: "مقاله",
  workshop: "کارگاه",
  testimonial: "نظر کاربران",
  paid: "پرداخت‌شده",
  payment: "در انتظار پرداخت",
};
const detailLabels: Record<string, string> = {
  biography: "بیوگرافی",
  approach: "سبک و رویکرد",
  portfolio: "پورتفولیو",
  awards: "افتخارات",
  city: "شهر",
  year: "سال",
  description: "توضیحات",
  summary: "خلاصه",
  role: "سطح دسترسی",
  ownerId: "شناسهٔ حساب",
  profileId: "شناسهٔ پروفایل",
  projectId: "شناسهٔ پروژه",
  callId: "شناسهٔ فراخوان",
  createdAt: "زمان ثبت",
  expiresAt: "انقضای پلن",
  closesOn: "مهلت",
  startsAt: "زمان برگزاری",
  workflow: "وضعیت درخواست",
  email: "ایمیل",
  message: "متن پیام",
  target: "موضوع گزارش",
  plan: "پلن",
  kind: "نوع",
  price: "قیمت (تومان)",
  oldPrice: "قیمت قبلی (تومان)",
  instagram: "اینستاگرام",
  telegram: "تلگرام",
  youtube: "یوتیوب",
  capacity: "ظرفیت",
  parentId: "شناسهٔ والد",
  actorId: "شناسهٔ مدیر",
  targetId: "شناسهٔ رکورد",
  reason: "دلیل",
  visibility: "سطح انتشار",
};
const reviewOptions: Record<string, string[]> = {
  specialties: ["review", "active", "revision", "rejected"],
  groups: ["review", "approved", "revision"],
  applications: ["review", "short", "accepted", "rejected"],
  support: ["new", "review", "resolved"],
};

function actions(section: string, item: Item, access: Access): Operation[] {
  const result: Operation[] = [];
  if (section === "offers" && item.id !== 1)
    result.push({ key: "pricing", label: "ویرایش قیمت و تخفیف" });
  if (section === "settings")
    result.push({ key: "links", label: "ویرایش پیوندها" });
  if (section === "users") {
    if (access.role === "owner" || item.role === "none")
      result.push({ key: "plan", label: "تغییر پلن" });
    if (
      access.role === "owner" &&
      item.id !== access.profileId &&
      item.eligible &&
      item.status !== "suspended"
    )
      result.push({ key: "role", label: "تعیین سطح دسترسی" });
    if (item.role === "none" && item.id !== access.profileId)
      result.push(
        item.status === "suspended"
          ? { key: "restore", label: "رفع تعلیق" }
          : { key: "suspend", label: "تعلیق حساب" },
      );
  }
  if (section === "profiles" && item.status === "published")
    result.push({ key: "hide", label: "توقف انتشار" });
  if (
    reviewOptions[section] &&
    !["payment", "paid"].includes(String(item.workflow))
  )
    result.push({ key: "review", label: "تغییر وضعیت" });
  if (section === "projects" && item.status !== "archived")
    result.push({ key: "archive", label: "بایگانی پروژه" });
  if (section === "calls" && item.status === "open")
    result.push({ key: "close", label: "بستن فراخوان" });
  if (
    section === "registrations" &&
    access.role !== "support" &&
    item.status !== "cancelled"
  )
    result.push({ key: "cancel", label: "لغو ثبت‌نام" });
  if (section === "categories" || section === "content")
    result.push({ key: "save", label: "ویرایش" });
  return result;
}

function display(key: string, value: unknown) {
  if (typeof value === "number") return fa(value);
  if (typeof value !== "string") return "";
  if (key.endsWith("At") || key === "closesOn")
    return new Date(value).toLocaleString("fa-IR", {
      dateStyle: "medium",
      timeZone: "Asia/Tehran",
    });
  if (key === "role") return roles[value] || value;
  return labels[value] || value;
}

export function AdminNavLink({
  active,
  onClick,
}: {
  active: boolean;
  onClick: (e: MouseEvent) => void;
}) {
  const app = useApp();
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    let current = true;
    if (app.phase !== "ready") return;
    request<Access>("/admin/access", { timeout: 8000 })
      .then(() => {
        if (current) setAllowed(true);
      })
      .catch(() => {
        if (current) setAllowed(false);
      });
    return () => {
      current = false;
    };
  }, [app.phase, app.me?.ownerProfileId, active]);
  return allowed && app.phase === "ready" ? (
    <Link
      href="/admin"
      prefetch={false}
      onClick={onClick}
      className={active ? "active" : ""}
      title="مدیریت سامانه"
    >
      <Icon name="shield-check" />
      <span>مدیریت سامانه</span>
    </Link>
  ) : null;
}

export function AdminConsole() {
  const { phase } = useApp();
  const [access, setAccess] = useState<Access>();
  const [accessError, setAccessError] = useState("");
  const [section, setSection] = useState("");
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [admins, setAdmins] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Page>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Item>();
  const [operation, setOperation] = useState<Operation>();

  useEffect(() => {
    if (phase !== "ready") return;
    let current = true;
    request<Access>("/admin/access", { timeout: 10000 })
      .then((data) => {
        if (!current) return;
        setAccess(data);
        setAccessError("");
        setSection(
          sections.find(([key]) => data.sections.includes(key))?.[0] || "",
        );
      })
      .catch((e: Error) => {
        if (current) setAccessError(e.message);
      });
    return () => {
      current = false;
    };
  }, [phase]);
  useEffect(() => {
    if (!access || !section) return;
    let current = true;
    const params = new URLSearchParams({
      q: query,
      status,
      page: String(page),
      limit: "20",
      admins: String(section === "users" && admins),
    });
    request<Page>(`/admin/${section}?${params}`, { timeout: 12000 })
      .then((data) => {
        if (current) setResult(data);
      })
      .catch((e: Error) => {
        if (!current) return;
        if (e instanceof APIError && (e.status === 401 || e.status === 403)) {
          setAccess(undefined);
          setAccessError(e.message);
        } else setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [access, section, query, status, page, revision, admins]);

  const refresh = () => {
    setResult(undefined);
    setError("");
    setRevision((n) => n + 1);
  };
  const close = () => {
    setSelected(undefined);
    setOperation(undefined);
  };
  const filters =
    section === "users"
      ? ["active", "suspended"]
      : reviewOptions[section] || [];
  const currentTitle = sections.find(([key]) => key === section)?.[1];
  if (!access)
    return (
      <div className="page">
        <section className="card panel-box">
          <h1>مدیریت سامانه</h1>
          <p role={accessError ? "alert" : "status"}>
            {accessError || "در حال بررسی دسترسی مدیریت…"}
          </p>
        </section>
      </div>
    );

  return (
    <div className="page admin-page">
      <header className="admin-heading">
        <span className="admin-symbol">
          <Icon name="shield-check" />
        </span>
        <div>
          <h1>مدیریت سامانه</h1>
          <p>{roles[access.role]}</p>
        </div>
      </header>
      <div className="admin-layout">
        <nav className="admin-nav card" aria-label="بخش‌های مدیریت">
          {sections
            .filter(([key]) => access.sections.includes(key))
            .map(([key, title, icon]) => (
              <button
                type="button"
                className={section === key ? "active" : ""}
                aria-current={section === key ? "page" : undefined}
                key={key}
                onClick={() => {
                  if (section === key) return;
                  setSection(key);
                  setQueryInput("");
                  setQuery("");
                  setStatus("");
                  setPage(1);
                  setResult(undefined);
                  setError("");
                  setNotice("");
                }}
              >
                <Icon name={icon} />
                {title}
              </button>
            ))}
        </nav>
        <section
          className="card admin-workspace"
          aria-labelledby="admin-section-title"
        >
          <div className="admin-section-heading">
            <div>
              <h2 id="admin-section-title">{currentTitle}</h2>
              <p>{result ? `${fa(result.total)} رکورد` : ""}</p>
            </div>
            {(section === "content" || section === "categories") && (
              <button
                className="btn btn-accent"
                type="button"
                onClick={() => {
                  setSelected({
                    id: 0,
                    title: "",
                    subtitle: "",
                    status: "draft",
                  });
                  setOperation({
                    key: "save",
                    label:
                      section === "content" ? "محتوای جدید" : "زیرمجموعهٔ جدید",
                  });
                }}
              >
                <Icon name="plus" />
                افزودن
              </button>
            )}
          </div>
          <form
            className="admin-filters"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setQuery(queryInput.trim());
              refresh();
            }}
          >
            <input
              className="input"
              type="search"
              aria-label="جست‌وجوی عنوان یا شناسه"
              placeholder="جست‌وجوی عنوان یا شناسه"
              maxLength={80}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
            />
            {!!filters.length && (
              <select
                className="select"
                aria-label="فیلتر وضعیت"
                value={status}
                onChange={(e) => {
                  setPage(1);
                  setStatus(e.target.value);
                  setResult(undefined);
                  setError("");
                }}
              >
                <option value="">همهٔ وضعیت‌ها</option>
                {filters.map((value) => (
                  <option key={value} value={value}>
                    {labels[value]}
                  </option>
                ))}
              </select>
            )}
            <button className="btn" type="submit">
              <Icon name="search" />
              جست‌وجو
            </button>
            {section === "users" && (
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={admins}
                  onChange={(e) => {
                    setAdmins(e.target.checked);
                    setPage(1);
                    setResult(undefined);
                    setError("");
                  }}
                />
                فقط مدیران
              </label>
            )}
          </form>
          {notice && (
            <p className="admin-notice" role="status">
              {notice}
            </p>
          )}
          {error ? (
            <div role="alert" className="admin-empty">
              {error}{" "}
              <button type="button" className="btn" onClick={refresh}>
                تلاش دوباره
              </button>
            </div>
          ) : !result ? (
            <p role="status" className="admin-empty">
              در حال دریافت اطلاعات…
            </p>
          ) : !result.items.length ? (
            <p className="admin-empty">رکوردی پیدا نشد.</p>
          ) : (
            <ul className="admin-records">
              {result.items.map((item) => (
                <li key={item.id}>
                  <div className="admin-record-title">
                    <b>{item.title || "بدون عنوان"}</b>
                    <small>
                      {item.subtitle} · {fa(item.id)}
                    </small>
                  </div>
                  <span className="admin-status" data-status={item.status}>
                    {labels[item.status] || item.status}
                  </span>
                  {section === "users" && (
                    <span className="admin-role">
                      {display("role", item.role)}
                    </span>
                  )}
                  <button
                    className="btn"
                    type="button"
                    onClick={() => {
                      setSelected(item);
                      setOperation(undefined);
                    }}
                  >
                    مشاهده
                  </button>
                </li>
              ))}
            </ul>
          )}
          {result && result.total > result.pageSize && (
            <nav className="admin-pager" aria-label="صفحه‌بندی">
              <button
                className="btn"
                type="button"
                disabled={page === 1}
                onClick={() => {
                  setPage(page - 1);
                  setResult(undefined);
                }}
              >
                قبلی
              </button>
              <span>
                {fa(page)} از {fa(Math.ceil(result.total / result.pageSize))}
              </span>
              <button
                className="btn"
                type="button"
                disabled={page * result.pageSize >= result.total}
                onClick={() => {
                  setPage(page + 1);
                  setResult(undefined);
                }}
              >
                بعدی
              </button>
            </nav>
          )}
        </section>
      </div>
      {selected &&
        (operation ? (
          <AdminEdit
            key={operation.key}
            section={section}
            item={selected}
            operation={operation}
            onClose={close}
            onSaved={() => {
              close();
              refresh();
              setNotice("تغییر ثبت شد.");
            }}
          />
        ) : (
          <Dialog
            id="admin-record"
            open
            onClose={close}
            labelledBy="admin-record-title"
            closeAttribute="data-close-admin"
          >
            <div className="modal-head">
              <h3 id="admin-record-title">
                {selected.title || "جزئیات رکورد"}
              </h3>
              <button
                className="icon-btn"
                type="button"
                onClick={close}
                aria-label="بستن"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="modal-body">
              <p>{selected.subtitle}</p>
              <dl className="admin-details">
                {Object.entries(detailLabels)
                  .filter(
                    ([key]) =>
                      selected[key] !== undefined &&
                      selected[key] !== null &&
                      selected[key] !== "",
                  )
                  .map(([key, label]) => (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>{display(key, selected[key])}</dd>
                    </div>
                  ))}
              </dl>
              {Array.isArray(selected.workLinks) &&
                selected.workLinks.map((link, index) => (
                  <p key={index} className="admin-link-text" dir="ltr">
                    {String(link.url)}
                  </p>
                ))}
            </div>
            <div className="modal-foot admin-actions">
              {actions(section, selected, access).map((action) => (
                <button
                  key={action.key}
                  type="button"
                  className="btn"
                  onClick={() => setOperation(action)}
                >
                  {action.label}
                </button>
              ))}
            </div>
          </Dialog>
        ))}
    </div>
  );
}

function AdminEdit({
  section,
  item,
  operation,
  onClose,
  onSaved,
}: {
  section: string;
  item: Item;
  operation: Operation;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const data = (item.data || {}) as Record<string, string>;
  const editingCategory = operation.key === "save" && section === "categories";
  const editingContent = operation.key === "save" && section === "content";
  const options =
    operation.key === "role"
      ? Object.keys(roles)
      : operation.key === "plan"
        ? ["free", "silver", "gold"]
        : operation.key === "review"
          ? reviewOptions[section]
          : [];
  const [status, setStatus] = useState(
    String(
      operation.key === "role"
        ? item.role
        : operation.key === "plan"
          ? item.plan
          : options.includes(item.status)
            ? item.status
            : options[0] || "",
    ),
  );
  const [kind, setKind] = useState(String(item.kind || "article"));
  function field(
    name: string,
    label: string,
    value: unknown = "",
    extra: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) {
    return (
      <label className="field">
        <span>{label}</span>
        <input
          className="input"
          name={name}
          defaultValue={String(value ?? "")}
          {...extra}
        />
      </label>
    );
  }
  function area(name: string, label: string, value: unknown, limit: number) {
    return (
      <label className="field">
        <span>{label}</span>
        <textarea
          className="textarea"
          name={name}
          defaultValue={String(value ?? "")}
          maxLength={limit}
          rows={4}
        />
      </label>
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) || "").trim();
    const fields: Record<string, unknown> = {};
    if (options.length) fields.status = status;
    if (operation.key === "role") fields.previousRole = item.role;
    if (operation.key === "plan") fields.days = Number(value("days"));
    if (operation.key === "review" || operation.key === "cancel")
      fields.previousStatus = item.status;
    if (editingCategory)
      Object.assign(fields, {
        name: value("name"),
        nameEn: value("nameEn"),
        slug: value("slug"),
        parentId: Number(value("parentId")),
        order: Number(value("order")),
        active: form.has("active"),
      });
    if (editingContent) {
      const start = value("startsAt");
      Object.assign(fields, {
        kind,
        slug: value("slug"),
        title: value("title"),
        summary: value("summary"),
        image: value("image"),
        published: form.has("published"),
        startsAt: start ? new Date(start).toISOString() : null,
        capacity: Number(value("capacity")),
        price: Number(value("price")),
        data: Object.fromEntries(
          ["text", "category", "host", "city", "type", "name", "role", "quote"]
            .filter((k) => form.has(k))
            .map((k) => [k, value(k)]),
        ),
      });
    }
    if (operation.key === "pricing")
      Object.assign(fields, {
        price: Number(value("price")),
        oldPrice: Number(value("oldPrice")),
        previousPrice: item.price,
        previousOldPrice: item.oldPrice,
      });
    if (operation.key === "links")
      fields.links = Object.fromEntries(
        ["instagram", "telegram", "youtube"].map((key) => [key, value(key)]),
      );
    setBusy(true);
    setError("");
    try {
      await request(`/admin/${section}/${item.id}`, {
        method: "PATCH",
        body: {
          action: operation.key,
          reason: value("reason"),
          version: item.version || 0,
          value: fields,
        },
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ذخیره ممکن نشد.");
    } finally {
      setBusy(false);
    }
  }
  const start =
    typeof item.startsAt === "string" ? new Date(item.startsAt) : null;
  const localStart = start
    ? new Date(start.getTime() - start.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";
  return (
    <Dialog
      id="admin-edit"
      open
      onClose={onClose}
      busy={busy}
      labelledBy="admin-edit-title"
      closeAttribute="data-close-admin"
    >
      <form onSubmit={submit}>
        <div className="modal-head">
          <h3 id="admin-edit-title">{operation.label}</h3>
          <button
            className="icon-btn"
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="بستن"
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body admin-fields">
          {item.title && <p>{item.title}</p>}
          {!!options.length && (
            <label className="field">
              <span>
                {operation.key === "role"
                  ? "سطح دسترسی"
                  : operation.key === "plan"
                    ? "پلن"
                    : "وضعیت"}
              </span>
              <select
                className="select"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {options.map((option) => (
                  <option key={option} value={option}>
                    {operation.key === "role" ? roles[option] : labels[option]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {operation.key === "plan" &&
            status !== "free" &&
            field("days", "مدت اعتبار از امروز (روز)", 365, {
              type: "number",
              min: 1,
              max: 3650,
              required: true,
            })}
          {editingCategory && (
            <>
              {field("name", "نام فارسی", item.title, {
                required: true,
                maxLength: 200,
              })}
              {field("nameEn", "نام انگلیسی", item.nameEn, { maxLength: 200 })}
              {!item.id && (
                <>
                  {field("slug", "نامک انگلیسی", "", {
                    required: true,
                    pattern: "[a-z0-9][a-z0-9_\\-]{0,99}",
                    dir: "ltr",
                  })}
                  {field("parentId", "شناسهٔ دستهٔ والد", "", {
                    required: true,
                    type: "number",
                    min: 1,
                  })}
                </>
              )}
              {field("order", "ترتیب نمایش", item.order ?? 0, {
                required: true,
                type: "number",
                min: 0,
                max: 100000,
              })}
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  name="active"
                  defaultChecked={item.id ? !!item.active : true}
                />
                فعال
              </label>
            </>
          )}
          {operation.key === "pricing" && (
            <>
              {field("price", "قیمت (تومان)", item.price, {
                type: "number",
                min: 1,
                max: 1000000000,
                required: true,
              })}
              {field(
                "oldPrice",
                "قیمت قبل از تخفیف (صفر برای بدون تخفیف)",
                item.oldPrice,
                { type: "number", min: 0, max: 1000000000, required: true },
              )}
            </>
          )}
          {operation.key === "links" && (
            <>
              {field("instagram", "اینستاگرام", item.instagram, {
                type: "url",
                dir: "ltr",
                maxLength: 500,
              })}
              {field("telegram", "تلگرام", item.telegram, {
                type: "url",
                dir: "ltr",
                maxLength: 500,
              })}
              {field("youtube", "یوتیوب", item.youtube, {
                type: "url",
                dir: "ltr",
                maxLength: 500,
              })}
            </>
          )}
          {editingContent && (
            <>
              {!item.id && (
                <>
                  <label className="field">
                    <span>نوع محتوا</span>
                    <select
                      className="select"
                      value={kind}
                      onChange={(e) => setKind(e.target.value)}
                    >
                      {["article", "workshop", "testimonial"].map((k) => (
                        <option value={k} key={k}>
                          {labels[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {field("slug", "نامک انگلیسی", "", {
                    required: true,
                    pattern: "[a-z0-9][a-z0-9_\\-]{0,99}",
                    dir: "ltr",
                  })}
                </>
              )}
              {field("title", "عنوان", item.title, {
                required: true,
                maxLength: 200,
              })}
              {area("summary", "خلاصه", item.summary, 3000)}
              {field("image", "مسیر تصویر در سایت", item.image, {
                maxLength: 300,
                dir: "ltr",
                placeholder: "/site/img/hero.webp",
              })}
              {kind === "testimonial" ? (
                <>
                  {field("name", "نام", data.name, { maxLength: 100 })}
                  {field("role", "عنوان شغلی", data.role, { maxLength: 100 })}
                  {area("quote", "نظر", data.quote, 1800)}
                </>
              ) : (
                area("text", "متن", data.text, 10000)
              )}
              {kind === "article" &&
                field("category", "موضوع مقاله", data.category, {
                  maxLength: 100,
                })}
              {kind === "workshop" && (
                <>
                  {field("type", "نوع کارگاه", data.type, { maxLength: 100 })}
                  {field("host", "برگزارکننده", data.host, { maxLength: 100 })}
                  {field("city", "شهر", data.city, { maxLength: 100 })}
                  {field(
                    "startsAt",
                    "زمان برگزاری (به وقت دستگاه)",
                    localStart,
                    { type: "datetime-local" },
                  )}
                  {field("capacity", "ظرفیت", item.capacity ?? 0, {
                    type: "number",
                    min: 0,
                    max: 10000,
                  })}
                  {field("price", "قیمت (تومان)", item.price ?? 0, {
                    type: "number",
                    min: 0,
                    max: 1000000000,
                  })}
                </>
              )}
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  name="published"
                  defaultChecked={!!item.published}
                />
                انتشار عمومی
              </label>
            </>
          )}
          <label className="field">
            <span>دلیل تغییر</span>
            <textarea
              className="textarea"
              name="reason"
              required
              minLength={3}
              maxLength={500}
              rows={2}
            />
          </label>
          {error && (
            <p role="alert" className="admin-error">
              {error}
            </p>
          )}
        </div>
        <div className="modal-foot admin-actions">
          <button
            className="btn"
            type="button"
            onClick={onClose}
            disabled={busy}
          >
            انصراف
          </button>
          <button className="btn btn-accent" type="submit" disabled={busy}>
            {busy ? "در حال ذخیره…" : "ثبت تغییر"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
