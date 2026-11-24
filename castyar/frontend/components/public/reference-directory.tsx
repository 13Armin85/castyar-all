import { ReferenceWorkshop } from "./reference-workshop";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Icon } from "../icon";
import { getSiteConfig, publicSiteGet } from "@/lib/public-site-server";
import {
  siteDate,
  siteDetailLink,
  siteNumber,
  siteQuery,
  type SiteCall,
  type SiteConfig,
  type SiteContent,
  type SiteGroup,
  type SiteHome,
  type SitePage,
  type SiteSearchParams,
  type SiteTalent,
} from "@/lib/public-site";
import { SaveButton, SitePhoto } from "./site-actions";
import { FilterSelect, SiteEmpty, SiteUnavailable } from "./site-ui";
import { SiteReveal } from "./site-shell";

type Kind =
  "talents" | "calls" | "groups" | "producers" | "workshop" | "article";
const get = (q: SiteSearchParams, k: string) =>
  typeof q[k] === "string" ? (q[k] as string) : "";
const delay = (i: number) => ({ "--i": i % 8 }) as CSSProperties;
const paths = {
  talents: "/talents",
  calls: "/casting",
  groups: "/art-groups",
  producers: "/producers",
  workshop: "/academy",
  article: "/magazine",
};
function Crumb({ label }: { label: string }) {
  return (
    <div className="crumb">
      <Link prefetch={false} href="/">
        صفحه نخست
      </Link>
      <Icon name="chevron-left" />
      <span>{label}</span>
    </div>
  );
}
function QueryTabs({
  path,
  query,
  name,
  items,
  label,
}: {
  path: string;
  query: SiteSearchParams;
  name: string;
  items: { value: string; label: string; icon?: string; count?: number }[];
  label?: string;
}) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {items.map((item) => (
        <Link
          prefetch={false}
          key={item.value}
          className={get(query, name) === item.value ? "on" : ""}
          aria-current={get(query, name) === item.value ? "page" : undefined}
          href={
            path + "?" + siteQuery({ ...query, [name]: item.value, page: "" })
          }
        >
          {item.icon && <Icon name={item.icon} />} {item.label}
          {item.count !== undefined && <small>{siteNumber(item.count)}</small>}
        </Link>
      ))}
    </div>
  );
}
function Pager({
  path,
  query,
  page,
}: {
  path: string;
  query: SiteSearchParams;
  page: SitePage<unknown>;
}) {
  const total = Math.ceil(page.total / page.pageSize);
  return total > 1 ? (
    <div className="pager">
      {Array.from({ length: total }, (_, i) => (
        <Link
          prefetch={false}
          key={i}
          href={path + "?" + siteQuery({ ...query, page: String(i + 1) })}
          className={i + 1 === page.page ? "on" : ""}
          aria-current={i + 1 === page.page ? "page" : undefined}
        >
          {siteNumber(i + 1)}
        </Link>
      ))}
    </div>
  ) : null;
}
function Talent({
  t,
  config,
  index,
  group,
}: {
  t: SiteTalent;
  config: SiteConfig;
  index: number;
  group: string;
}) {
  const spec = t.specialties.find((s) => s.group === group) || t.specialties[0];
  const extra = new Set(t.specialties.map((s) => s.group)).size - 1;
  return (
    <article
      className={`t-card ${t.plan === "gold" ? "is-gold" : ""} reveal`}
      style={delay(index)}
    >
      <Link
        prefetch={false}
        className="t-photo"
        href={
          siteDetailLink("talent", t.publicHandle || t.id) +
          (spec ? "?group=" + encodeURIComponent(spec.group) : "")
        }
      >
        <SitePhoto src={t.img} alt={t.name} />
        {t.verified && (
          <span className="t-verified">
            <Icon name="badge-check" />
            هویت تایید شده
          </span>
        )}
        <span className="t-over">
          <span className="t-location">
            <Icon name="map-pin" />
            {t.city}
          </span>
          <b className="t-name">{t.name}</b>
          <span className="t-role-row">
            <small className="t-job" title={spec?.role}>
              {spec?.role ||
                config.groups.find((g) => g.id === spec?.group)?.name}
            </small>
            <span className="t-experience">
              {spec?.level === "experienced" ? "باتجربه" : "علاقمند"}
            </span>
            {extra > 0 && (
              <small className="t-extra">
                <bdi dir="ltr">+{siteNumber(extra)}</bdi> موضوع دیگر
              </small>
            )}
          </span>
        </span>
      </Link>
      <SaveButton kind="talent" target={t.id} name={t.name} />
    </article>
  );
}
export function ReferenceCallCard({
  c,
  config,
  index = 0,
}: {
  c: SiteCall;
  config: SiteConfig;
  index?: number;
}) {
  return (
    <Link
      prefetch={false}
      className="c-card reveal"
      style={delay(index)}
      href={siteDetailLink("call", c.id)}
    >
      <div className="c-cover">
        <img src={c.image} alt="" loading="lazy" />
        <span className="c-type">
          {config.callTypes.find((t) => t.value === c.type)?.label}
        </span>
        {c.remainingDays <= 3 && (
          <span className="c-hot">
            <Icon name="flame" />
            فوری
          </span>
        )}
        <div className="c-overlay">
          {c.remainingDays === 1 ? (
            <span className="c-deadline last">
              <i />
              امروز آخرین فرصت
            </span>
          ) : (
            <span>
              {c.remainingDays >= 60
                ? "۲ ماه"
                : c.remainingDays >= 30
                  ? "۱ ماه"
                  : siteNumber(c.remainingDays) + " روز"}{" "}
              باقیمانده
            </span>
          )}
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
function Group({ g, index }: { g: SiteGroup; index: number }) {
  return (
    <Link
      prefetch={false}
      href={siteDetailLink("group", g.publicHandle || g.id)}
      className="gr-card reveal"
      style={delay(index)}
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
        <span className="stack" />
        {siteNumber(g.memberCount)} عضو
      </div>
    </Link>
  );
}
export function ReferenceEventCard({
  e,
  index = 0,
}: {
  e: SiteContent;
  index?: number;
}) {
  return (
    <article className="card ev reveal" style={delay(index)}>
      <ReferenceWorkshop event={e}>
        <div className="ev-cover">
          <img src={e.image} alt="" loading="lazy" />
          <span className="chip">{e.data.type}</span>
          <span className="ev-date">
            <Icon name="calendar-days" />
            {siteDate(e.startsAt)}
          </span>
        </div>
        <div className="ev-body">
          <h3>{e.title}</h3>
          <div className="ev-host">
            <span>
              <Icon name="user-round" />
              {e.data.host}
            </span>
            <span>
              <Icon name="map-pin" />
              {e.data.city}
            </span>
          </div>
          <div className="ev-foot">
            <div>
              <b>
                {e.price ? (
                  <>
                    {siteNumber(e.price)}{" "}
                    <small
                      style={{ display: "inline", color: "var(--text-3)" }}
                    >
                      تومان
                    </small>
                  </>
                ) : (
                  "رایگان"
                )}
              </b>
            </div>
            <span className={`chip ${e.availableSeats < 8 ? "red" : ""}`}>
              {siteNumber(e.availableSeats)} جای خالی
            </span>
          </div>
        </div>
      </ReferenceWorkshop>
    </article>
  );
}
export function ReferenceArticleCard({
  a,
  index = 0,
  feature = false,
}: {
  a: SiteContent;
  index?: number;
  feature?: boolean;
}) {
  return (
    <Link
      prefetch={false}
      href={siteDetailLink("article", a.id)}
      className={`ar ${feature ? "ar-feature" : ""} reveal`}
      style={delay(index)}
    >
      <div className="ar-cover">
        <img src={a.image} alt="" loading="lazy" />
      </div>
      <small>
        <b>{a.data.category}</b>
        <span>{siteDate(a.createdAt)}</span>
        <span>
          {a.data.readMinutes
            ? siteNumber(a.data.readMinutes) + " دقیقه مطالعه"
            : ""}
        </span>
      </small>
      <h3>{a.title}</h3>
    </Link>
  );
}

export async function PublicReferenceDirectory({
  kind,
  query,
}: {
  kind: Kind;
  query: SiteSearchParams;
}) {
  let config: SiteConfig,
    page: SitePage<SiteTalent | SiteCall | SiteGroup | SiteContent>;
  const normalized = { ...query };
  if (get(query, "level")) normalized.experience = get(query, "level");
  if (get(query, "plan") === "verified") {
    delete normalized.plan;
    normalized.verified = "true";
  }
  if (get(query, "sort") === "rec") normalized.sort = "recommended";
  if (get(query, "sort") === "views") normalized.sort = "popular";
  if (get(query, "sort") === "new") normalized.sort = "newest";
  try {
    [config, page] = await Promise.all([
      getSiteConfig(),
      publicSiteGet<SitePage<SiteTalent | SiteCall | SiteGroup | SiteContent>>(
        (kind === "article" || kind === "workshop" ? "/content/" : "/") +
          kind +
          "?" +
          siteQuery(normalized),
      ),
    ]);
  } catch {
    return <SiteUnavailable />;
  }
  if (kind === "producers")
    return <Producers config={config} talents={page.items as SiteTalent[]} />;
  const path = paths[kind],
    talents = kind === "talents",
    calls = kind === "calls",
    groups = kind === "groups",
    academy = kind === "workshop";
  const filtered = Object.entries(query).some(
    ([key, value]) => !["page", "sort"].includes(key) && Boolean(value),
  );
  const emptyTitle = talents
    ? "هنوز پروفایل عمومی منتشر نشده"
    : calls
      ? "هنوز فراخوان عمومی فعالی منتشر نشده"
      : groups
        ? "هنوز گروه هنری منتشر نشده"
        : academy
          ? "هنوز کارگاه یا رویدادی منتشر نشده"
          : "هنوز مطلبی منتشر نشده";
  const heading = talents
    ? "لیست هنرمندان و عوامل"
    : calls
      ? "فراخوان‌ها و فرصت‌های همکاری"
      : groups
        ? "گروه‌های هنری"
        : academy
          ? "کارگاه‌ها، دوره‌ها و جشنواره‌ها"
          : "مجله کست‌یار";
  const description = talents
    ? "در گروه‌های شغلی متنوع، عوامل مورد نظرتان را مشاهده کنید"
    : calls
      ? "موقعیت‌های شغلی، دعوت به تست، مسابقه و فرصت‌های کسب تجربه؛ همه بررسی‌شده توسط کارشناسان کست‌یار."
      : groups
        ? "گروه‌های تئاتر، موسیقی، نمایش خیابانی، عروسکی و فیلم کوتاه که برای همکاری، اجرا و پروژه‌های تازه آماده‌اند."
        : academy
          ? "یادگیری از هنرمندان باتجربه و حضور در رویدادهایی که درِ همکاری‌های تازه را باز می‌کنند."
          : "راهنمای عملی تست بازیگری، پروفایل حرفه‌ای و گفتگو با برگزارکنندگان.";
  const types = academy
    ? Array.from(
        new Set(
          (page.items as SiteContent[]).map((e) => e.data.type).filter(Boolean),
        ),
      )
    : [];
  return (
    <SiteReveal>
      <div className="s-wrap">
        <div className={`pg-head ${talents ? "talents-head" : ""}`}>
          <div>
            <Crumb
              label={
                talents
                  ? "هنرمندان"
                  : calls
                    ? "فراخوان‌ها"
                    : groups
                      ? "گروه‌های هنری"
                      : academy
                        ? "کارگاه‌ها و رویدادها"
                        : "مجله"
              }
            />
            <h1>{heading}</h1>
            <p>{description}</p>
          </div>
          {talents ? (
            <div className="actions">
              <Link prefetch={false} href="/profile" className="btn btn-accent">
                <Icon name="user-round-plus" />
                پروفایل من را اضافه کن
              </Link>
            </div>
          ) : calls ? (
            <div className="actions">
              <Link prefetch={false} href="/producers" className="btn">
                <Icon name="clapperboard" />
                ثبت فراخوان برای پروژه‌تان
              </Link>
            </div>
          ) : groups ? (
            <div className="actions">
              <Link prefetch={false} href="/groups" className="btn btn-accent">
                <Icon name="plus" />
                معرفی گروه هنری من
              </Link>
            </div>
          ) : null}
        </div>
        {calls && (
          <div style={{ marginBottom: 14 }}>
            <QueryTabs
              path={path}
              query={query}
              name="type"
              items={[{ value: "", label: "همه" }, ...config.callTypes]}
            />
          </div>
        )}
        {(talents || calls) && (
          <form
            action={path}
            className="filters f5"
            data-reference-filters=""
            id={talents ? "tFilters" : "cFilters"}
          >
            {get(query, "q") && talents && (
              <input type="hidden" name="q" value={get(query, "q")} />
            )}
            {calls && (
              <div className="f-field f-search">
                <label htmlFor="cq">جستجو</label>
                <span className="in-wrap">
                  <Icon name="search" />
                  <input
                    className="input"
                    id="cq"
                    name="q"
                    placeholder="عنوان یا پروژه…"
                    defaultValue={get(query, "q")}
                  />
                </span>
              </div>
            )}
            <FilterSelect
              name="group"
              label="گروه شغلی"
              options={config.groups.map((g) => ({
                value: g.id,
                label: g.name,
              }))}
              value={get(query, "group")}
            />
            {talents && (
              <FilterSelect
                name="experience"
                label="سطح تجربه"
                options={[
                  { value: "interested", label: "علاقمند" },
                  { value: "experienced", label: "باتجربه" },
                ]}
                value={get(query, "experience") || get(query, "level")}
              />
            )}
            <FilterSelect
              name="city"
              label="شهر"
              options={config.cities.map((c) => ({ value: c, label: c }))}
              value={get(query, "city")}
            />
            <FilterSelect
              name="gender"
              label="جنسیت"
              options={[
                { value: "female", label: "زن" },
                { value: "male", label: "مرد" },
                ...(calls ? [{ value: "any", label: "فرقی ندارد" }] : []),
              ]}
              value={get(query, "gender")}
            />
            <FilterSelect
              name="age"
              label={talents ? "رده سنی" : "سن"}
              options={config.ages}
              value={get(query, "age")}
            />
            {talents ? (
              <FilterSelect
                name="plan"
                label="نوع پروفایل"
                options={[
                  { value: "gold", label: "طلایی" },
                  { value: "silver", label: "نقره‌ای" },
                  { value: "verified", label: "هویت تایید شده" },
                ]}
                value={get(query, "plan")}
              />
            ) : (
              <FilterSelect
                name="experience"
                label="تجربه"
                options={[
                  { value: "experienced", label: "نیاز به تجربه" },
                  { value: "beginner", label: "بدون تجربه" },
                ]}
                value={get(query, "experience")}
              />
            )}
            <button className="sr-only" type="submit">
              اعمال فیلتر
            </button>
          </form>
        )}
        {calls && (
          <>
            <div className="notice red">
              <Icon name="alarm-clock" />
              <div>
                <b>
                  {siteNumber(
                    (page.items as SiteCall[]).filter(
                      (c) => c.remainingDays === 1,
                    ).length,
                  )}{" "}
                  فراخوان امروز بسته می‌شود
                </b>
                <p>درخواست خود را پیش از پایان مهلت ارسال کنید.</p>
              </div>
            </div>
            <div className="res-bar">
              <span className="count">
                <b>{siteNumber(page.total)}</b> فراخوان فعال
              </span>
              <QueryTabs
                path={path}
                query={query}
                name="sort"
                items={[
                  { value: "", label: "تازه‌ترین", icon: "clock-3" },
                  {
                    value: "deadline",
                    label: "نزدیک‌ترین مهلت",
                    icon: "alarm-clock",
                  },
                  { value: "popular", label: "محبوب", icon: "flame" },
                ]}
              />
            </div>
          </>
        )}
        {talents && (
          <div className="res-bar talent-sort">
            <QueryTabs
              path={path}
              query={query}
              name="sort"
              label="مرتب‌سازی هنرمندان"
              items={[
                { value: "", label: "پیشنهادی", icon: "sparkles" },
                { value: "popular", label: "پربازدید", icon: "eye" },
                { value: "newest", label: "تازه‌ترین", icon: "clock-3" },
              ]}
            />
          </div>
        )}
        {groups && (
          <div style={{ marginBottom: 22 }}>
            <QueryTabs
              path={path}
              query={query}
              name="topic"
              items={[
                { value: "", label: "همه" },
                ...config.topics.map((t) => ({ value: t, label: t })),
              ]}
            />
          </div>
        )}
        {academy && (
          <div style={{ marginBottom: 20 }}>
            <QueryTabs
              path={path}
              query={query}
              name="type"
              items={[
                { value: "", label: "همه" },
                ...types.map((t) => ({ value: t!, label: t! })),
              ]}
            />
          </div>
        )}
        <div
          className={
            talents
              ? "t-grid"
              : calls
                ? "c-grid"
                : groups
                  ? "g-grid"
                  : academy
                    ? "ev-grid"
                    : "ar-grid"
          }
        >
          {!page.items.length ? (
            <SiteEmpty
              title={
                !filtered
                  ? emptyTitle
                  : talents
                  ? "پروفایلی با این فیلترها پیدا نشد"
                  : calls
                    ? "فراخوانی با این شرایط پیدا نشد"
                    : "موردی برای نمایش نیست"
              }
              description={filtered
                ? "فیلترها را کمتر کنید یا همهٔ فیلترها را پاک کنید."
                : "اطلاعات پس از ثبت، تأیید و انتشار در این بخش نمایش داده می‌شوند."}
              href={filtered ? path : undefined}
              label="پاک کردن فیلترها"
            />
          ) : (
            page.items.map((item, i) =>
              talents ? (
                <Talent
                  key={item.id}
                  t={item as SiteTalent}
                  config={config}
                  index={i}
                  group={get(query, "group")}
                />
              ) : calls ? (
                <ReferenceCallCard
                  key={item.id}
                  c={item as SiteCall}
                  config={config}
                  index={i}
                />
              ) : groups ? (
                <Group key={item.id} g={item as SiteGroup} index={i} />
              ) : academy ? (
                <ReferenceEventCard
                  key={item.id}
                  e={item as SiteContent}
                  index={i}
                />
              ) : (
                <ReferenceArticleCard
                  key={item.id}
                  a={item as SiteContent}
                  index={i}
                  feature={i === 0}
                />
              ),
            )
          )}
        </div>
        <Pager path={path} query={query} page={page} />
        {groups && (
          <div className="pro-band reveal" style={{ marginTop: 40 }}>
            <div>
              <span className="eyebrow">
                <Icon name="users-round" />
                ویژه پلن نقره‌ای
              </span>
              <h2>گروه خود را به برگزارکنندگان معرفی کنید</h2>
              <p>
                صفحه اختصاصی گروه با گالری، معرفی اعضا و سوابق اجرا.
                برگزارکنندگان طلایی می‌توانند گروه شما را مستقیم برای اجرا دعوت
                کنند.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn btn-accent btn-lg" disabled>
                  <Icon name="medal" />
                  فعال‌سازی پلن نقره‌ای
                </button>
                <Link
                  prefetch={false}
                  href="/membership"
                  className="btn btn-lg"
                >
                  مقایسه پلن‌ها
                </Link>
              </div>
            </div>
            <div className="pro-mock">
              <div className="pm-img">
                <img src="/site/img/group-street.webp" alt="" loading="lazy" />
              </div>
            </div>
          </div>
        )}
      </div>
    </SiteReveal>
  );
}

async function Producers({
  config,
  talents,
}: {
  config: SiteConfig;
  talents: SiteTalent[];
}) {
  let home: SiteHome | null = null;
  try {
    home = await publicSiteGet<SiteHome>("/home");
  } catch {}
  const p = config.plans.find((p) => p.key === "gold");
  const features = [
    [
      "clapperboard",
      "ثبت پروژه و فراخوان",
      "نقش‌ها، شرایط سنی و جنسیتی، شهر، تجربه و مدارک موردنیاز را دقیق مشخص کنید.",
    ],
    [
      "user-round-search",
      "جستجوی پیشرفته عوامل",
      "بر اساس تخصص، شهر، سن، قد، زبان و لهجه، مهارت و سابقه فیلتر کنید.",
    ],
    [
      "send",
      "دعوت دستی به فراخوان",
      "پروفایل‌های مناسب را مستقیم دعوت کنید؛ دعوت شما در پنل هنرمند نمایش داده می‌شود.",
    ],
    [
      "contact-round",
      "راه‌های ارتباطی",
      "موبایل و ایمیل هنرمندان را با رضایت آن‌ها ببینید و سریع هماهنگ کنید.",
    ],
    [
      "list-checks",
      "مدیریت درخواست‌ها",
      "وضعیت هر درخواست را تغییر دهید، امتیاز دهید و یادداشت بگذارید.",
    ],
    [
      "users-round",
      "کار تیمی",
      "عوامل مناسب پروژه خود را پیدا کنید و همکاری را مدیریت کنید.",
    ],
  ];
  return (
    <SiteReveal>
      <section className="pr-hero">
        <img src="/site/img/workshop.webp" alt="" />
        <div className="s-wrap">
          <span className="eyebrow" style={{ color: "#F17842" }}>
            <Icon name="clapperboard" />
            ویژه کارگردان‌ها، تهیه‌کنندگان و برگزارکنندگان
          </span>
          <h1>
            چهره مناسب نقش را <span>سریع‌تر</span> پیدا کنید
          </h1>
          <p>
            فراخوان ثبت کنید، در میان {siteNumber(home?.stats.talents || 0)}{" "}
            پروفایل تخصصی جستجو کنید، هنرمندان را مستقیم دعوت کنید و همه
            درخواست‌ها را در یک پنل مدیریت کنید.
          </p>
          <div className="btns">
            <Link
              prefetch={false}
              href="/projects"
              className="btn btn-accent btn-lg"
            >
              <Icon name="plus" />
              ثبت اولین فراخوان
            </Link>
            <Link prefetch={false} href="/talents" className="btn btn-lg">
              <Icon name="users-round" />
              مرور لیست هنرمندان
            </Link>
          </div>
          <div className="cd-stats" style={{ marginTop: 40 }}>
            {[
              [home?.stats.talents || 0, "پروفایل هنرمندان"],
              [home?.stats.calls || 0, "فراخوان فعال"],
              [home?.stats.groups || 0, "گروه هنری"],
            ].map(([n, l]) => (
              <div key={l}>
                <b>{siteNumber(Number(n))}</b>
                <small>{l}</small>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="sec">
        <div className="s-wrap">
          <div className="sec-head reveal">
            <div>
              <span className="eyebrow">
                <Icon name="crown" />
                امکانات پلن طلایی
              </span>
              <h2>هر آنچه برای انتخاب عوامل لازم دارید</h2>
            </div>
          </div>
          <div className="feat-grid">
            {features.map(([i, b, d], k) => (
              <div className="card feat reveal" key={b} style={delay(k)}>
                <span className="f-ico">
                  <Icon name={i} />
                </span>
                <b>{b}</b>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="sec sec-alt">
        <div className="s-wrap">
          <div className="sec-head reveal">
            <div>
              <span className="eyebrow">
                <Icon name="layout-dashboard" />
                نمایی از پنل برگزارکننده
              </span>
              <h2>همه درخواست‌ها، مرتب و قابل پیگیری</h2>
              <p>
                درخواست‌های فراخوان و نمونه‌کار هنرمندان را در پنل بررسی کنید.
              </p>
            </div>
            <Link prefetch={false} href="/dashboard" className="link-more more">
              مشاهده پنل کاربری
              <Icon name="arrow-left" />
            </Link>
          </div>
          <div className="card mock-pipe reveal">
            <div className="pipeline">
              {[
                "جدید",
                "در حال بررسی",
                "دعوت به تست",
                "ذخیره‌شده",
                "پذیرفته",
                "رد شده",
              ].map((l, i) => (
                <div
                  key={l}
                  className={`pipe ${i === 0 ? "on" : ""}`}
                  style={
                    {
                      "--tone": `var(--${["blue", "violet", "accent", "text-3", "green", "red"][i]})`,
                    } as CSSProperties
                  }
                >
                  <small>
                    <i />
                    {l}
                  </small>
                  <b>—</b>
                </div>
              ))}
            </div>
            <div className="apps">
              {talents.slice(0, 4).map((t) => (
                <Link
                  prefetch={false}
                  href={siteDetailLink("talent", t.id)}
                  className="card app-card"
                  key={t.id}
                >
                  <div className="app-top">
                    <span className="avatar">
                      <SitePhoto src={t.img} alt={t.name} />
                    </span>
                    <span>
                      <b>{t.name}</b>
                      <small>
                        {t.specialties[0]?.role} · {t.city}
                      </small>
                    </span>
                  </div>
                  <div className="app-thumb">
                    <SitePhoto src={t.img} alt={t.name} />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
      {p && (
        <section className="sec">
          <div
            className="s-wrap"
            style={{ display: "grid", gridTemplateColumns: "1fr", gap: 28 }}
          >
            <div
              className="sec-head reveal"
              style={{
                justifyContent: "center",
                textAlign: "center",
                flexDirection: "column",
                alignItems: "center",
              }}
            >
              <span className="eyebrow">
                <Icon name="crown" />
                یک پلن، همه امکانات
              </span>
              <h2>پلن طلایی برگزارکنندگان</h2>
            </div>
            <div style={{ maxWidth: 520, width: "100%", margin: "auto" }}>
              <section className="card plan-card plan-card-gold is-rec reveal">
                <span className="plan-rec">
                  <Icon name="sparkles" />
                  ویژه برگزارکنندگان
                </span>
                <div className="plan-top">
                  <span className="plan-ico">
                    <Icon name="crown" />
                  </span>
                  <div>
                    <h3>پلن طلایی</h3>
                    <p>{p.desc}</p>
                  </div>
                </div>
                <div className="plan-price">
                  <div className="plan-now">
                    <b>{siteNumber(p.price)}</b>
                    <span>تومان / سالانه</span>
                  </div>
                </div>
                <ul className="plan-feats">
                  {p.feats
                    .filter((f) => f[1])
                    .map(([t]) => (
                      <li key={t}>
                        <Icon name="check" />
                        <span>{t}</span>
                      </li>
                    ))}
                </ul>
                <div className="plan-cta">
                  <button className="btn btn-accent btn-lg" disabled>
                    <Icon name="arrow-up-left" />
                    خرید پلن طلایی
                  </button>
                </div>
              </section>
            </div>
            {home?.testimonials[0] && (
              <figure
                className="card tm reveal"
                style={{ maxWidth: 760, margin: "auto" }}
              >
                <Icon name="quote" />
                <p>
                  {home.testimonials[0].data.text ||
                    home.testimonials[0].summary}
                </p>
                <figcaption className="tm-who">
                  <span>
                    <b>{home.testimonials[0].data.name}</b>
                    <small>{home.testimonials[0].data.role}</small>
                  </span>
                </figcaption>
              </figure>
            )}
          </div>
        </section>
      )}
    </SiteReveal>
  );
}
