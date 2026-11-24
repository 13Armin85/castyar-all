import Link from "next/link";
import { Icon } from "../icon";
import { SaveButton, SitePhoto } from "./site-actions";
import {
  siteDate,
  siteDetailLink,
  siteNumber,
  siteQuery,
  type SiteCall,
  type SiteTalent,
  type SiteGroup,
  type SiteContent,
  type SiteConfig,
  type SiteSearchParams,
} from "@/lib/public-site";

export const stagger = (i: number) => ({ "--i": i % 8 }) as React.CSSProperties;
export function PlanTag({ plan }: { plan: string }) {
  return (
    <span className={`plan-tag plan-${plan}`}>
      {plan !== "free" && <Icon name={plan === "gold" ? "crown" : "medal"} />}
      {plan === "gold"
        ? "طلایی"
        : plan === "silver"
          ? "نقره‌ای"
          : "پروفایل رایگان"}
    </span>
  );
}
export function SiteHeading({
  title,
  description,
  actions,
  crumb = title,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  crumb?: string;
}) {
  return (
    <div className="pg-head">
      <div>
        <div className="crumb">
          <Link prefetch={false} href="/">
            صفحه نخست
          </Link>
          <Icon name="chevron-left" />
          <span>{crumb}</span>
        </div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}
export function SiteEmpty({
  title,
  description,
  href,
  label,
  icon = "search",
}: {
  title: string;
  description: string;
  href?: string;
  label?: string;
  icon?: string;
}) {
  return (
    <div className="empty site-empty">
      <div className="e-ico">
        <Icon name={icon} />
      </div>
      <b>{title}</b>
      <p>{description}</p>
      {href && (
        <Link prefetch={false} className="btn" href={href}>
          {label || "بیشتر بدانید"}
          <Icon name="arrow-left" />
        </Link>
      )}
    </div>
  );
}
export function SiteUnavailable() {
  return (
    <div className="s-wrap">
      <SiteEmpty
        title="دریافت اطلاعات سایت ممکن نشد"
        description="ارتباط با سرور برقرار نیست. کمی بعد صفحه را دوباره باز کنید."
        href="/"
        label="تلاش دوباره"
        icon="wifi-off"
      />
    </div>
  );
}
export function TalentCard({
  talent: t,
  config,
  index = 0,
}: {
  talent: SiteTalent;
  config: SiteConfig;
  index?: number;
}) {
  const spec = t.specialties[0],
    group = config.groups.find((g) => g.id === spec?.group);
  return (
    <article
      className={`t-card ${t.plan === "gold" ? "is-gold" : ""} reveal`}
      style={stagger(index)}
    >
      <Link
        prefetch={false}
        href={
          siteDetailLink("talent", t.publicHandle || t.id) +
          (spec ? "?group=" + encodeURIComponent(spec.group) : "")
        }
        className="t-photo"
      >
        <SitePhoto src={t.img} alt={t.name} />
        {t.verified && (
          <span className="t-verified">
            <Icon name="badge-check" />
            هویت تأیید شده
          </span>
        )}
        <span className="t-over">
          <span className="t-location">
            <Icon name="map-pin" />
            {t.city || "شهر ثبت نشده"}
          </span>
          <b className="t-name">{t.name}</b>
          <span className="t-role-row">
            <small className="t-job" title={spec?.role || group?.name}>
              {spec?.role || group?.name || t.headline}
            </small>
            <span className="t-experience">
              {spec?.level === "experienced" ? "باتجربه" : "علاقمند"}
            </span>
            {t.specialties.length > 1 && (
              <small className="t-extra">
                <bdi dir="ltr">+{siteNumber(t.specialties.length - 1)}</bdi>{" "}
                موضوع دیگر
              </small>
            )}
          </span>
        </span>
      </Link>
      <SaveButton kind="talent" target={t.id} name={t.name} />
    </article>
  );
}
export function CallCard({
  call: c,
  config,
  index = 0,
  minimal = false,
}: {
  call: SiteCall;
  config: SiteConfig;
  index?: number;
  minimal?: boolean;
}) {
  const type =
    config.callTypes.find((x) => x.value === c.type)?.label || "فراخوان";
  return minimal ? (
    <Link
      prefetch={false}
      href={siteDetailLink("call", c.id)}
      className="m-call reveal"
      style={stagger(index)}
    >
      <span className="m-call-img">
        <img src={c.image} alt="" loading="lazy" />
      </span>
      <span className="m-call-meta">
        <span>{type}</span>
        <span>{c.city}</span>
        {c.remainingDays <= 3 && (
          <span className="m-soon">
            {c.remainingDays === 1
              ? "امروز آخرین روز"
              : siteNumber(c.remainingDays) + " روز مانده"}
          </span>
        )}
      </span>
      <b>{c.title}</b>
    </Link>
  ) : (
    <Link
      prefetch={false}
      href={siteDetailLink("call", c.id)}
      className="c-card reveal"
      style={stagger(index)}
    >
      <div className="c-cover">
        <img src={c.image} alt="" loading="lazy" />
        <span className="c-type">{type}</span>
        {c.remainingDays <= 3 && (
          <span className="c-hot">
            <Icon name="flame" />
            فوری
          </span>
        )}
        <div className="c-overlay">
          <span>
            {c.remainingDays === 1
              ? "امروز آخرین فرصت"
              : siteNumber(c.remainingDays) + " روز باقی‌مانده"}
          </span>
          <span>
            {c.experience === "beginner"
              ? "بدون نیاز به تجربه"
              : "نیاز به تجربه"}
          </span>
        </div>
      </div>
      <div className="c-body">
        <div className="c-row">
          <span>{config.groups.find((g) => g.id === c.group)?.name}</span>
          <span>
            <Icon name="map-pin" />
            {c.city}
          </span>
        </div>
        <h3>{c.title}</h3>
        <div className="c-foot">
          <span>
            <Icon name="users-round" />
            {siteNumber(c.applicants)} درخواست
          </span>
          <span>
            <Icon name="eye" />
            {siteNumber(c.views)}
          </span>
        </div>
      </div>
    </Link>
  );
}
export function GroupCard({
  group: g,
  index = 0,
}: {
  group: SiteGroup;
  index?: number;
}) {
  return (
    <Link
      prefetch={false}
      href={siteDetailLink("group", g.id)}
      className="gr-card reveal"
      style={stagger(index)}
    >
      <img src={g.cover} alt="" loading="lazy" />
      <span className="chip">{g.topic}</span>
      <h3>{g.name}</h3>
      <div className="gr-meta">
        <span>
          <Icon name="map-pin" />
          {g.city}
        </span>
        <span>
          <Icon name="calendar" />
          از {siteNumber(g.year)}
        </span>
        {g.travel && (
          <span>
            <Icon name="plane" />
            اجرا در شهرهای دیگر
          </span>
        )}
      </div>
      <div className="gr-members">
        <Icon name="users-round" />
        {siteNumber(g.memberCount)} عضو
      </div>
    </Link>
  );
}
export function EventCard({
  event: e,
  index = 0,
}: {
  event: SiteContent;
  index?: number;
}) {
  return (
    <Link
      prefetch={false}
      className="card ev reveal"
      style={stagger(index)}
      href={siteDetailLink("workshop", e.id)}
    >
      <div className="ev-img">
        <img src={e.image || "/site/img/workshop.webp"} alt="" loading="lazy" />
        <span className="chip">{e.data.type || "کارگاه"}</span>
      </div>
      <div className="ev-body">
        <small>
          <Icon name="calendar" />
          {siteDate(e.startsAt)} · {e.data.city}
        </small>
        <h3>{e.title}</h3>
        {e.data.host && <p>با {e.data.host}</p>}
        <div className="ev-foot">
          <b>{e.price ? siteNumber(e.price) + " تومان" : "رایگان"}</b>
          {e.capacity > 0 && (
            <span>{siteNumber(e.availableSeats)} جای خالی</span>
          )}
        </div>
      </div>
    </Link>
  );
}
export function ArticleCard({
  article: a,
  index = 0,
}: {
  article: SiteContent;
  index?: number;
}) {
  return (
    <Link
      prefetch={false}
      href={siteDetailLink("article", a.id)}
      className="ar-card reveal"
      style={stagger(index)}
    >
      <img src={a.image || "/site/img/hero.webp"} alt="" loading="lazy" />
      <div className="ar-body">
        <span className="eyebrow">{a.data.category || "مجله کست‌یار"}</span>
        <h3>{a.title}</h3>
        <small>
          {a.data.readMinutes
            ? siteNumber(a.data.readMinutes) + " دقیقه مطالعه · "
            : ""}
          {siteDate(a.createdAt)}
        </small>
      </div>
    </Link>
  );
}
export function FilterSelect({
  name,
  label,
  options,
  value = "",
}: {
  name: string;
  label: string;
  options: { value: string; label: string }[];
  value?: string;
}) {
  return (
    <div className="f-field">
      <label htmlFor={`filter-${name}`}>{label}</label>
      <span className={`sel-wrap ${value ? "is-set" : ""}`}>
        <select
          className="select"
          id={`filter-${name}`}
          name={name}
          defaultValue={value}
        >
          <option value="">همه</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" />
      </span>
    </div>
  );
}
export function SitePagination({
  path,
  total,
  page,
  pageSize,
  query,
}: {
  path: string;
  total: number;
  page: number;
  pageSize: number;
  query: SiteSearchParams;
}) {
  const count = Math.ceil(total / pageSize);
  if (count <= 1) return null;
  const pages = Array.from(
    new Set([1, ...Array.from({ length: 5 }, (_, i) => page - 2 + i), count]),
  )
    .filter((n) => n >= 1 && n <= count)
    .sort((a, b) => a - b);
  const link = (n: number) =>
    path + "?" + siteQuery({ ...query, page: String(n) });
  return (
    <nav className="pager" aria-label="صفحه‌بندی">
      {page > 1 && (
        <Link prefetch={false} href={link(page - 1)} aria-label="صفحه قبل">
          <Icon name="chevron-right" />
        </Link>
      )}
      {pages.map((n, i) => (
        <span key={n}>
          {i > 0 && n > pages[i - 1] + 1 && <span aria-hidden="true">…</span>}
          <Link
            prefetch={false}
            href={link(n)}
            className={n === page ? "on" : ""}
            aria-current={n === page ? "page" : undefined}
          >
            {siteNumber(n)}
          </Link>
        </span>
      ))}
      {page < count && (
        <Link prefetch={false} href={link(page + 1)} aria-label="صفحه بعد">
          <Icon name="chevron-left" />
        </Link>
      )}
    </nav>
  );
}
export function SiteFAQ({ items }: { items: string[][] }) {
  return (
    <div className="faq">
      {items.map(([q, a], i) => (
        <details key={q} className="reveal" open={i === 0}>
          <summary>
            {q}
            <Icon name="plus" />
          </summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}
