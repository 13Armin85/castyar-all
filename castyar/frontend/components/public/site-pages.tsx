import Link from "next/link";
import { notFound } from "next/navigation";
import {
  publicSiteGet,
  getSiteConfig,
  PublicSiteError,
} from "@/lib/public-site-server";
import {
  SITE_FAQ,
  siteDate,
  siteNumber,
  siteQuery,
  type SiteHome,
  type SitePage,
  type SiteTalent,
  type SiteCall,
  type SiteGroup,
  type SiteContent,
  type SiteSearchParams,
} from "@/lib/public-site";
import { Icon } from "../icon";
import { AuthScreen } from "../auth-screen";
import { HeroSlider, LiveSiteSearch, SiteReveal } from "./site-shell";
import {
  CallCountdown,
  ContactButton,
  InviteButton,
  LoginRedirect,
  RegisterWorkshop,
  SaveButton,
  ShareButton,
  SiteGallery,
  SitePhoto,
  SupportForm,
} from "./site-actions";
import {
  ArticleCard,
  CallCard,
  EventCard,
  FilterSelect,
  GroupCard,
  PlanTag,
  SiteEmpty,
  SiteFAQ,
  SiteHeading,
  SitePagination,
  SiteUnavailable,
  TalentCard,
} from "./site-ui";

const value = (q: SiteSearchParams, k: string) =>
  typeof q[k] === "string" ? (q[k] as string) : "";
export async function PublicHome() {
  let home: SiteHome, config;
  try {
    [home, config] = await Promise.all([
      publicSiteGet<SiteHome>("/home"),
      getSiteConfig(),
    ]);
  } catch {
    return <SiteUnavailable />;
  }
  return (
    <SiteReveal>
      <section className="m-hero">
        <div className="s-wrap m-hero-in">
          <h1 className="m-title" aria-label="پروفایل حرفه‌ای خودت را بساز">
            {[
              "پروفایل حرفه‌ای خودت را بساز",
              "استعدادت رو به صحنه برسان",
              "با حرفه‌ای‌ها همکاری کن",
            ].map((t) => (
              <span className="m-title-text" key={t} aria-hidden="true">
                {t}
              </span>
            ))}
          </h1>
          <p className="m-lead m-in">پروفایل بساز، فراخوان ببین و دعوت بگیر.</p>
          <LiveSiteSearch />
          <div className="m-hero-links m-in">
            <Link prefetch={false} className="m-btn m-btn-ink" href="/login">
              ساخت پروفایل رایگان
            </Link>
            <Link prefetch={false} className="m-link" href="/casting">
              دیدن فراخوان‌ها
              <Icon name="arrow-left" />
            </Link>
          </div>
        </div>
        <HeroSlider slides={config.heroSlides} />
      </section>
      <section className="m-marquee" aria-hidden="true">
        <div className="m-track">
          {[0, 1].map((copy) => (
            <div className="m-strip-set" key={copy}>
              {[
                "p-actress",
                "p-director",
                "call-02",
                "p-producer",
                "call-04",
                "p-composer",
                "call-06",
                "call-09",
                "call-10",
                "call-16",
                "call-18",
                "call-30",
              ].map((name) => (
                <img
                  key={name}
                  src={`/site/img/strip/${name}.webp`}
                  alt=""
                  width="240"
                  height="300"
                  loading="lazy"
                />
              ))}
            </div>
          ))}
        </div>
      </section>
      <section className="m-sec">
        <div className="s-wrap">
          <div className="m-head">
            <h2>هر نقشی که در قاب باشد</h2>
          </div>
          <div className="m-cats">
            {config.groups.map((g) => (
              <Link
                prefetch={false}
                className="m-cat reveal"
                href={"/talents?group=" + g.id}
                key={g.id}
              >
                {g.name}
                <sup>{siteNumber(g.count)}</sup>
              </Link>
            ))}
          </div>
        </div>
      </section>
      <section className="m-sec">
        <div className="s-wrap">
          <div className="m-head">
            <h2>فراخوان‌های تازه</h2>
            <Link prefetch={false} className="m-link" href="/casting">
              همه
              <Icon name="arrow-left" />
            </Link>
          </div>
          {home.calls.length ? (
            <div className="m-calls">
              {home.calls.map((c, i) => (
                <CallCard
                  key={c.id}
                  call={c}
                  config={config}
                  index={i}
                  minimal
                />
              ))}
            </div>
          ) : (
            <SiteEmpty
              title="هنوز فراخوان عمومی فعالی منتشر نشده"
              description="فراخوان‌های واقعی پس از انتشار توسط برگزارکننده اینجا نمایش داده می‌شوند."
            />
          )}
        </div>
      </section>
      <section className="m-sec">
        <div className="s-wrap">
          <div className="m-head">
            <h2>آخرین هنرمندان و علاقه‌مندان</h2>
            <Link prefetch={false} href="/talents" className="m-link">
              همه هنرمندان
              <Icon name="arrow-left" />
            </Link>
          </div>
          {home.talents.length ? (
            <div className="t-grid">
              {home.talents.map((t, i) => (
                <TalentCard key={t.id} talent={t} config={config} index={i} />
              ))}
            </div>
          ) : (
            <SiteEmpty
              title="اولین قدم، ساختن پروفایل توست"
              description="پروفایل‌های تأییدشده با اجازه صاحب حساب در این بخش منتشر می‌شوند."
              href="/profile"
              label="تکمیل پروفایل"
            />
          )}
        </div>
      </section>
      <section className="m-sec m-how">
        <div className="s-wrap">
          <div className="m-head">
            <h2>سه قدم تا اولین دعوت</h2>
          </div>
          <ol className="m-steps">
            {[
              [
                "پروفایل بساز",
                "عکس، نمونه‌کار و تخصصت را اضافه کن. شروع رایگان است.",
              ],
              [
                "دیده شو",
                "انتشار عمومی پروفایل را انتخاب کن تا برگزارکنندگان بتوانند تو را پیدا کنند.",
              ],
              [
                "دعوت بگیر",
                "در فراخوان‌ها شرکت کن یا از برگزارکنندگان دعوت دریافت کن.",
              ],
            ].map(([t, d], i) => (
              <li className="reveal" key={t}>
                <span>{siteNumber(i + 1)}</span>
                <b>{t}</b>
                <p>{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      {home.testimonials.length > 0 && (
        <section className="m-sec">
          <div className="s-wrap">
            {home.testimonials.map((t) => (
              <figure className="m-quote" key={t.id}>
                <blockquote>«{t.data.text || t.summary}»</blockquote>
                <figcaption>
                  <span>
                    <b>{t.data.name}</b>
                    <small>{t.data.role}</small>
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
      <section className="m-sec">
        <div className="s-wrap">
          <div className="m-nudge">
            <div>
              <h2>رایگان شروع کن.</h2>
              <p>برای فرصت‌های بیشتر، امکانات پلن‌ها را مقایسه کن.</p>
            </div>
            <div className="m-nudge-rows">
              {config.plans.map((p) => (
                <Link
                  prefetch={false}
                  className="m-nr"
                  href="/membership"
                  key={p.key}
                >
                  <b>{p.name}</b>
                  <span>{p.desc}</span>
                  <em>
                    {p.price ? siteNumber(p.price) + " تومان / سال" : "رایگان"}
                  </em>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
      {home.events.length > 0 && (
        <section className="m-sec">
          <div className="s-wrap">
            <div className="m-head">
              <h2>کارگاه‌های پیش رو</h2>
              <Link prefetch={false} href="/academy">
                همه کارگاه‌ها
              </Link>
            </div>
            <div className="ev-grid">
              {home.events.map((e) => (
                <EventCard key={e.id} event={e} />
              ))}
            </div>
          </div>
        </section>
      )}
      {home.articles.length > 0 && (
        <section className="m-sec">
          <div className="s-wrap">
            <div className="m-head">
              <h2>مجله کست‌یار</h2>
              <Link prefetch={false} href="/magazine">
                همه مطالب
              </Link>
            </div>
            <div className="ar-grid">
              {home.articles.map((a) => (
                <ArticleCard key={a.id} article={a} />
              ))}
            </div>
          </div>
        </section>
      )}
      <section className="m-sec m-end">
        <div className="s-wrap">
          <h2>صحنه منتظر توست.</h2>
          <div className="m-hero-links">
            <Link prefetch={false} className="m-btn m-btn-ink" href="/login">
              شروع کن
            </Link>
            <Link prefetch={false} className="m-link" href="/producers">
              برای کارگردان‌ها
              <Icon name="arrow-left" />
            </Link>
          </div>
        </div>
      </section>
    </SiteReveal>
  );
}

export async function PublicDirectory({
  kind,
  query,
}: {
  kind: "talents" | "calls" | "groups" | "producers" | "workshop" | "article";
  query: SiteSearchParams;
}) {
  const path = {
    talents: "/talents",
    calls: "/casting",
    groups: "/art-groups",
    producers: "/producers",
    workshop: "/academy",
    article: "/magazine",
  }[kind];
  const title = {
    talents: "هنرمندان و علاقه‌مندان",
    calls: "فراخوان‌های فعال",
    groups: "گروه‌های هنری",
    producers: "برای کارگردان‌ها و تهیه‌کنندگان",
    workshop: "کارگاه‌ها و رویدادها",
    article: "مجله کست‌یار",
  }[kind];
  let config, page: SitePage<SiteTalent | SiteCall | SiteGroup | SiteContent>;
  try {
    [config, page] = await Promise.all([
      getSiteConfig(),
      publicSiteGet<SitePage<SiteTalent | SiteCall | SiteGroup | SiteContent>>(
        (kind === "workshop" || kind === "article" ? "/content/" : "/") +
          kind +
          "?" +
          siteQuery(query),
      ),
    ]);
  } catch {
    return <SiteUnavailable />;
  }
  const talent = kind === "talents" || kind === "producers";
  return (
    <SiteReveal>
      <div className="s-wrap">
        <SiteHeading
          title={title}
          description={
            kind === "producers"
              ? "هنرمند مناسب را پیدا کن، پروژه کستینگ بساز و دعوت‌نامه بفرست."
              : "اطلاعات منتشرشده واقعی، با انتخاب صاحبان حساب و بررسی سرور نمایش داده می‌شوند."
          }
        />
        {kind === "producers" && (
          <section className="m-nudge">
            <div>
              <h2>گروه مناسب برای قاب تو</h2>
              <p>از کشف استعداد تا بررسی درخواست‌ها، همه در پنل پروژه.</p>
              <Link
                prefetch={false}
                className="btn btn-accent"
                href="/projects"
              >
                ساخت پروژه کستینگ
                <Icon name="arrow-left" />
              </Link>
            </div>
            <ol className="site-plain-list">
              <li>جست‌وجوی هنرمند بر اساس تخصص و شهر</li>
              <li>انتشار فراخوان و دعوت مستقیم با پلن طلایی</li>
              <li>بررسی نمونه‌کار و مدیریت درخواست‌های واقعی</li>
            </ol>
          </section>
        )}
        <form action={path} className="filters">
          <div className="f-field">
            <label htmlFor="directory-q">جست‌وجو</label>
            <input
              className="input"
              type="search"
              id="directory-q"
              name="q"
              defaultValue={value(query, "q")}
              maxLength={80}
              placeholder="نام یا عنوان…"
            />
          </div>
          {talent || kind === "calls" ? (
            <FilterSelect
              name="group"
              label="تخصص"
              value={value(query, "group")}
              options={config.groups.map((g) => ({
                value: g.id,
                label: g.name,
              }))}
            />
          ) : null}
          {kind !== "article" && kind !== "workshop" && (
            <FilterSelect
              name="city"
              label="شهر"
              value={value(query, "city")}
              options={config.cities.map((c) => ({ value: c, label: c }))}
            />
          )}
          {talent && (
            <>
              <FilterSelect
                name="gender"
                label="جنسیت"
                value={value(query, "gender")}
                options={[
                  { value: "female", label: "زن" },
                  { value: "male", label: "مرد" },
                ]}
              />
              <FilterSelect
                name="experience"
                label="تجربه"
                value={value(query, "experience")}
                options={[
                  { value: "experienced", label: "باتجربه" },
                  { value: "interested", label: "علاقه‌مند" },
                ]}
              />
              <FilterSelect
                name="plan"
                label="عضویت"
                value={value(query, "plan")}
                options={config.plans.map((p) => ({
                  value: p.key,
                  label: p.name,
                }))}
              />
              <div className="f-field">
                <label htmlFor="filter-minAge">سن از</label>
                <input
                  className="input"
                  id="filter-minAge"
                  name="minAge"
                  type="number"
                  min="1"
                  max="120"
                  defaultValue={value(query, "minAge")}
                />
              </div>
              <div className="f-field">
                <label htmlFor="filter-maxAge">سن تا</label>
                <input
                  className="input"
                  id="filter-maxAge"
                  name="maxAge"
                  type="number"
                  min="1"
                  max="120"
                  defaultValue={value(query, "maxAge")}
                />
              </div>
              <FilterSelect
                name="available"
                label="آماده همکاری"
                value={value(query, "available")}
                options={[{ value: "true", label: "فقط آماده همکاری" }]}
              />
              <FilterSelect
                name="sort"
                label="ترتیب"
                value={value(query, "sort")}
                options={[
                  { value: "newest", label: "تازه‌ترین" },
                  { value: "popular", label: "پربازدیدترین" },
                  { value: "name", label: "نام" },
                ]}
              />
            </>
          )}
          {kind === "calls" && (
            <>
              <FilterSelect
                name="type"
                label="نوع فراخوان"
                value={value(query, "type")}
                options={config.callTypes}
              />
              <FilterSelect
                name="gender"
                label="جنسیت"
                value={value(query, "gender")}
                options={[
                  { value: "female", label: "زن" },
                  { value: "male", label: "مرد" },
                ]}
              />
            </>
          )}
          {kind === "groups" && (
            <>
              <FilterSelect
                name="topic"
                label="زمینه فعالیت"
                value={value(query, "topic")}
                options={config.topics.map((t) => ({ value: t, label: t }))}
              />
              <FilterSelect
                name="travel"
                label="اجرا در شهرهای دیگر"
                value={value(query, "travel")}
                options={[{ value: "true", label: "امکان سفر" }]}
              />
            </>
          )}
          <div className="site-filter-actions">
            <button className="btn btn-accent" type="submit">
              <Icon name="sliders-horizontal" />
              اعمال فیلتر
            </button>
            <Link prefetch={false} className="btn" href={path}>
              پاک کردن
            </Link>
          </div>
        </form>
        <div className="list-meta">
          <span>{siteNumber(page.total)} نتیجه</span>
        </div>
        {!page.items.length ? (
          <SiteEmpty
            title="هنوز نتیجه‌ای برای نمایش نیست"
            description="فیلترها را تغییر دهید یا بعداً دوباره مراجعه کنید. اطلاعات نمونه در سایت نمایش داده نمی‌شود."
            href={path}
            label="نمایش همه"
          />
        ) : (
          <div
            className={
              talent
                ? "t-grid"
                : kind === "calls"
                  ? "c-grid"
                  : kind === "groups"
                    ? "gr-grid"
                    : kind === "workshop"
                      ? "ev-grid"
                      : "ar-grid"
            }
          >
            {page.items.map((item, i) =>
              talent ? (
                <TalentCard
                  key={item.id}
                  talent={item as SiteTalent}
                  config={config}
                  index={i}
                />
              ) : kind === "calls" ? (
                <CallCard
                  key={item.id}
                  call={item as SiteCall}
                  config={config}
                  index={i}
                />
              ) : kind === "groups" ? (
                <GroupCard key={item.id} group={item as SiteGroup} index={i} />
              ) : kind === "workshop" ? (
                <EventCard
                  key={item.id}
                  event={item as SiteContent}
                  index={i}
                />
              ) : (
                <ArticleCard
                  key={item.id}
                  article={item as SiteContent}
                  index={i}
                />
              ),
            )}
          </div>
        )}
        <SitePagination
          path={path}
          total={page.total}
          page={page.page}
          pageSize={page.pageSize}
          query={query}
        />
      </div>
    </SiteReveal>
  );
}

export async function PublicTalent({ handle }: { handle: string }) {
  let t: SiteTalent, config;
  try {
    [t, config] = await Promise.all([
      publicSiteGet<SiteTalent>("/talents/" + encodeURIComponent(handle)),
      getSiteConfig(),
    ]);
  } catch (e) {
    if (e instanceof PublicSiteError && e.status === 404) notFound();
    return <SiteUnavailable />;
  }
  return (
    <div className="s-wrap">
      <SiteHeading title={t.name} crumb="پروفایل هنرمند" />
      <div className="site-detail-grid">
        <div>
          <section className="card site-profile-head">
            <div className="site-profile-photo">
              <SitePhoto src={t.img} alt={t.name} priority />
            </div>
            <div>
              <PlanTag plan={t.plan} />
              <h2>
                {t.name} {t.verified && <Icon name="badge-check" />}
              </h2>
              <p>{t.headline}</p>
              <p>
                <Icon name="map-pin" />
                {t.city || "شهر ثبت نشده"}
                {t.age ? " · " + siteNumber(t.age) + " سال" : ""}
              </p>
              <span className="chip">
                {t.available ? "آماده همکاری" : "در حال حاضر مشغول"}
              </span>
            </div>
          </section>
          {t.bio && (
            <section className="card site-text">
              <h2>درباره من</h2>
              <p>{t.bio}</p>
            </section>
          )}
          <section className="card site-text">
            <h2>تخصص‌ها و سوابق</h2>
            {t.specialties.map((s) => (
              <details className="site-specialty" key={s.id} open>
                <summary>
                  {config.groups.find((g) => g.id === s.group)?.name || s.group}
                  <span className="chip">
                    {s.level === "experienced" ? "باتجربه" : "علاقه‌مند"}
                  </span>
                </summary>
                {s.roles?.length ? (
                  <p>{s.roles.join("، ")}</p>
                ) : (
                  s.role && <p>{s.role}</p>
                )}
                {s.resume && <p>{s.resume}</p>}
                {s.filters && (
                  <dl className="site-specs">
                    {Object.entries(s.filters).map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v.join("، ")}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </details>
            ))}
          </section>
          <section className="card site-text">
            <h2>نمونه‌کارها</h2>
            {t.gallery?.length ? (
              <SiteGallery media={t.gallery} />
            ) : (
              <p className="muted">نمونه‌کار عمومی منتشر نشده است.</p>
            )}
          </section>
          {t.appearance && Object.values(t.appearance).some(Boolean) && (
            <section className="card site-text">
              <h2>مشخصات</h2>
              <dl className="site-specs">
                {Object.entries(t.appearance)
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt>
                        {{
                          height: "قد",
                          weight: "وزن",
                          hair: "رنگ مو",
                          eyes: "رنگ چشم",
                        }[k] || k}
                      </dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
              </dl>
            </section>
          )}
          {!!t.memberOf?.length && (
            <section className="card site-text">
              <h2>عضویت در گروه‌های هنری</h2>
              {t.memberOf.map((g) => (
                <Link
                  prefetch={false}
                  className="site-link-row"
                  href={"/art-group/" + encodeURIComponent(g.id)}
                  key={g.id}
                >
                  {g.name}
                  <small>
                    {g.topic} · {g.city}
                  </small>
                  <Icon name="arrow-up-left" />
                </Link>
              ))}
            </section>
          )}
        </div>
        <aside className="site-detail-aside card">
          <h3>همکاری با {t.name}</h3>
          <InviteButton handle={t.id} name={t.name} />
          <ContactButton handle={t.id} shared={!!t.contactShared} />
          <SaveButton kind="talent" target={t.id} name={t.name} full />
          <ShareButton title={t.name} />
          <p className="muted">عضویت از {siteDate(t.joined)}</p>
          <p className="muted">{siteNumber(t.views)} بازدید در ۳۰ روز گذشته</p>
          <Link
            prefetch={false}
            href={
              "/about?report=" +
              encodeURIComponent("talent:" + t.id) +
              "#contact"
            }
          >
            گزارش مشکل این پروفایل
          </Link>
        </aside>
      </div>
    </div>
  );
}

export async function PublicCall({ id }: { id: string }) {
  let c: SiteCall, config;
  try {
    [c, config] = await Promise.all([
      publicSiteGet<SiteCall>("/calls/" + encodeURIComponent(id)),
      getSiteConfig(),
    ]);
  } catch (e) {
    if (e instanceof PublicSiteError && e.status === 404) notFound();
    return <SiteUnavailable />;
  }
  return (
    <div className="s-wrap">
      <SiteHeading title={c.title} crumb="جزئیات فراخوان" />
      <div className="site-detail-grid">
        <div>
          <img className="site-detail-cover" src={c.image} alt="" />
          <section className="card site-text">
            <div className="chips">
              <span className="chip">
                {config.callTypes.find((t) => t.value === c.type)?.label}
              </span>
              <span className="chip">
                {config.groups.find((g) => g.id === c.group)?.name}
              </span>
              <span className="chip">{c.city}</span>
            </div>
            <h2>درباره فراخوان</h2>
            <p>{c.intro}</p>
            <dl className="site-specs">
              <div>
                <dt>پروژه</dt>
                <dd>{c.project}</dd>
              </div>
              <div>
                <dt>برگزارکننده</dt>
                <dd>{c.organizer}</dd>
              </div>
              <div>
                <dt>تجربه</dt>
                <dd>
                  {c.experience === "beginner"
                    ? "بدون نیاز به تجربه"
                    : "باتجربه"}
                </dd>
              </div>
              <div>
                <dt>رده سنی</dt>
                <dd>
                  {c.ages
                    .map(
                      (a) => config.ages.find((v) => v.value === a)?.label || a,
                    )
                    .join("، ") || "طبق شرایط فراخوان"}
                </dd>
              </div>
            </dl>
          </section>
          <section className="card site-text">
            <h2>مدارک و اطلاعات درخواست</h2>
            {c.requirements?.attendance && (
              <p>اعلام امکان حضور در زمان و محل پروژه لازم است.</p>
            )}
            {c.requirements?.fields?.map((f) => (
              <div key={f.key}>
                <h3>{f.title}</h3>
                <p>{f.hint}</p>
              </div>
            ))}
            <p>
              برای ارسال درخواست و نمونه‌کار، فرم امن فراخوان را در پنل تکمیل
              کنید.
            </p>
          </section>
        </div>
        <aside className="card site-detail-aside">
          <h3>مهلت ارسال درخواست</h3>
          <CallCountdown endsAt={c.endsAt} />
          <Link
            prefetch={false}
            className="btn btn-accent btn-lg"
            href={"/jobs?call=" + c.id}
          >
            شرکت در فراخوان
            <Icon name="arrow-left" />
          </Link>
          <SaveButton kind="call" target={c.id} name={c.title} full />
          <ShareButton title={c.title} />
          <p>{siteNumber(c.applicants)} درخواست ثبت‌شده</p>
          <p className="muted">
            بررسی درخواست و انتخاب هنرمند بر عهده برگزارکننده است.
          </p>
        </aside>
      </div>
    </div>
  );
}

export async function PublicGroup({ handle }: { handle: string }) {
  let g: SiteGroup;
  try {
    g = await publicSiteGet<SiteGroup>("/groups/" + encodeURIComponent(handle));
  } catch (e) {
    if (e instanceof PublicSiteError && e.status === 404) notFound();
    return <SiteUnavailable />;
  }
  return (
    <div className="s-wrap">
      <SiteHeading title={g.name} crumb="گروه هنری" />
      <div className="site-detail-grid">
        <div>
          <img className="site-detail-cover" src={g.cover} alt="" />
          <section className="card site-text">
            <span className="chip">{g.topic}</span>
            <h2>درباره گروه</h2>
            <p>{g.about || "توضیحی منتشر نشده است."}</p>
            <p>
              <Icon name="map-pin" />
              {g.city} · تأسیس {siteNumber(g.year)}
            </p>
            {g.travel && <p>امکان اجرا در شهرهای دیگر</p>}
          </section>
          {g.works?.length > 0 && (
            <section className="card site-text">
              <h2>سوابق اجرا</h2>
              <ul>
                {g.works.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </section>
          )}
          <section className="card site-text">
            <h2>تصاویر گروه</h2>
            {g.gallery?.length ? (
              <SiteGallery media={g.gallery} />
            ) : (
              <p>تصویر عمومی منتشر نشده است.</p>
            )}
          </section>
          <section className="card site-text">
            <h2>اعضای معرفی‌شده</h2>
            {g.members?.length ? (
              g.members.map((m) => (
                <Link
                  prefetch={false}
                  className="site-link-row"
                  href={"/talent/" + encodeURIComponent(m.id)}
                  key={m.id}
                >
                  {m.name}
                  <small>
                    {m.role} · {m.city}
                  </small>
                  <Icon name="arrow-up-left" />
                </Link>
              ))
            ) : (
              <p>اعضا هنوز پروفایل عمومی منتشر نکرده‌اند.</p>
            )}
          </section>
        </div>
        <aside className="card site-detail-aside">
          <h3>همکاری با گروه</h3>
          <InviteButton handle={g.id} name={g.name} label="دعوت مدیر گروه" />
          <ContactButton handle={g.id} shared={g.contactShared} />
          <SaveButton kind="group" target={g.id} name={g.name} full />
          <ShareButton title={g.name} />
          <p>{siteNumber(g.memberCount)} عضو</p>
        </aside>
      </div>
    </div>
  );
}

export async function PublicContent({
  kind,
  slug,
}: {
  kind: "article" | "workshop";
  slug: string;
}) {
  let c: SiteContent, config;
  try {
    [c, config] = await Promise.all([
      publicSiteGet<SiteContent>(
        "/content/" + kind + "/" + encodeURIComponent(slug),
      ),
      getSiteConfig(),
    ]);
  } catch (e) {
    if (e instanceof PublicSiteError && e.status === 404) notFound();
    return <SiteUnavailable />;
  }
  return (
    <article className="s-wrap">
      <SiteHeading
        title={c.title}
        crumb={kind === "article" ? "مجله کست‌یار" : "کارگاه و رویداد"}
      />
      <div className="site-detail-grid">
        <div>
          {c.image && (
            <img className="site-detail-cover" src={c.image} alt="" />
          )}
          <div className="card site-text">
            <p className="lead">{c.summary}</p>
            {c.data.blocks?.map((b, i) => (
              <section key={i}>
                {b.heading && <h2>{b.heading}</h2>}
                <p>{b.text}</p>
              </section>
            ))}
            {c.data.text && <p>{c.data.text}</p>}
          </div>
        </div>
        <aside className="card site-detail-aside">
          {kind === "workshop" ? (
            <>
              <h3>اطلاعات رویداد</h3>
              <p>
                <Icon name="calendar" />
                {siteDate(c.startsAt)}
              </p>
              <p>
                <Icon name="map-pin" />
                {c.data.city}
              </p>
              {c.data.host && <p>مدرس: {c.data.host}</p>}
              <b>{c.price ? siteNumber(c.price) + " تومان" : "رایگان"}</b>
              {c.capacity > 0 && (
                <p>
                  {siteNumber(c.availableSeats)} جای خالی از{" "}
                  {siteNumber(c.capacity)}
                </p>
              )}
              <RegisterWorkshop
                event={c}
                paymentAvailable={config.paymentAvailable}
              />
              {c.price > 0 && !config.paymentAvailable && (
                <p className="site-disabled-note">
                  درگاه پرداخت هنوز تنظیم نشده و ثبت‌نام پولی غیرفعال است.
                </p>
              )}
            </>
          ) : (
            <>
              <h3>{c.data.category || "مجله کست‌یار"}</h3>
              <p>{siteDate(c.createdAt)}</p>
              {c.data.readMinutes && (
                <p>{siteNumber(c.data.readMinutes)} دقیقه مطالعه</p>
              )}
            </>
          )}
          <SaveButton kind={kind} target={c.id} name={c.title} full />
          <ShareButton title={c.title} />
          <Link
            prefetch={false}
            className="btn"
            href={kind === "workshop" ? "/academy" : "/magazine"}
          >
            مشاهده همه
          </Link>
        </aside>
      </div>
    </article>
  );
}

export async function PublicPlans() {
  let config;
  try {
    config = await getSiteConfig();
  } catch {
    return <SiteUnavailable />;
  }
  const rows = [
    { label: "تصاویر عمومی", key: "publicGallery" },
    { label: "شرکت در فراخوان‌ها", key: "canApply" },
    { label: "مدیریت گروه هنری", key: "canManageGroups" },
    { label: "ساخت پروژه و فراخوان", key: "canManageProjects" },
  ];
  return (
    <div className="s-wrap m-plans">
      <header className="m-pg-head">
        <h1>ساده انتخاب کن.</h1>
        <p>رایگان شروع کن و وقتی لازم شد ارتقا بده. اشتراک‌ها سالانه‌اند.</p>
      </header>
      <div className="m-plan-row">
        {config.plans.map((p) => (
          <section key={p.key} className={`m-plan ${p.rec ? "is-rec" : ""}`}>
            <span className="m-plan-name">{p.name}</span>
            <p>{p.desc}</p>
            <div className="m-price">
              <b>{p.price ? siteNumber(p.price / 1000000) : "۰"}</b>
              <span>{p.price ? "میلیون تومان / سال" : "همیشه رایگان"}</span>
            </div>
            <ul>
              {p.feats
                .filter((f) => f[1])
                .map(([f]) => (
                  <li key={f}>{f}</li>
                ))}
            </ul>
            {p.price ? (
              <button className="m-btn m-btn-ghost" disabled>
                خرید فعلاً غیرفعال است
              </button>
            ) : (
              <Link prefetch={false} className="m-btn m-btn-ink" href="/login">
                شروع رایگان
              </Link>
            )}
          </section>
        ))}
      </div>
      <p className="site-disabled-note">
        درگاه پرداخت هنوز تنظیم نشده است. در این مرحله خرید یا پرداختی انجام
        نمی‌شود.
      </p>
      <details className="m-compare" open>
        <summary>
          مقایسه امکانات
          <Icon name="plus" />
        </summary>
        <table>
          <thead>
            <tr>
              <th>امکانات</th>
              {config.plans.map((p) => (
                <th key={p.key}>{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                {config.plans.map((p) => {
                  const v =
                    p.entitlements[r.key as keyof typeof p.entitlements];
                  return (
                    <td key={p.key}>
                      {typeof v === "number" ? (
                        siteNumber(v)
                      ) : v ? (
                        <Icon name="check" />
                      ) : (
                        "—"
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <section className="m-sec-tight">
        <h2 className="m-h2s">سوالات رایج</h2>
        <SiteFAQ items={SITE_FAQ} />
      </section>
    </div>
  );
}
export async function PublicAbout({ query }: { query: SiteSearchParams }) {
  let stats: SiteHome["stats"] | null = null;
  try {
    stats = await publicSiteGet("/stats");
  } catch {}
  return (
    <div className="s-wrap">
      <SiteHeading
        title="کست‌یار؛ از تست تا پرده"
        description="راهی برای معرفی استعداد، پیدا کردن همکار و مدیریت فراخوان‌های سینما و تئاتر."
      />
      <section className="card site-text">
        <h2>جایی برای دیده شدن استعداد</h2>
        <p>
          هنرمندان و عوامل پشت صحنه می‌توانند تخصص و نمونه‌کار خود را معرفی
          کنند. برگزارکنندگان، پروژه کستینگ و فراخوان می‌سازند و درخواست‌های
          واقعی را در پنل مدیریت می‌کنند.
        </p>
        {stats && (
          <div className="site-stats">
            {[
              [stats.talents, "پروفایل عمومی"],
              [stats.calls, "فراخوان فعال"],
              [stats.groups, "گروه هنری"],
              [stats.events, "کارگاه منتشرشده"],
            ].map(([n, l]) => (
              <div key={l}>
                <b>{siteNumber(Number(n))}</b>
                <span>{l}</span>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="card site-text" id="privacy">
        <h2>حریم خصوصی و شرایط استفاده</h2>
        <p>
          ورود فقط با کد پیامکی است. انتشار عمومی پروفایل و اطلاعات تماس با
          انتخاب شما انجام می‌شود. شماره موبایل و ایمیل تنها با رضایت صاحب حساب
          و برای برگزارکننده دارای پلن طلایی فعال قابل دریافت است. کد ملی، مدارک
          خصوصی و فایل درخواست فراخوان عمومی نمی‌شوند.
        </p>
        <p>
          اطلاعات و نمونه‌کار باید متعلق به شما و درست باشد. از بارگذاری محتوای
          بدون اجازه و ارسال اطلاعات حساس در فرم تماس خودداری کنید. انتخاب
          هنرمند و شرایط همکاری بر عهده طرفین پروژه است. برای اصلاح اطلاعات یا
          درخواست حذف، از بخش تماس پیام بفرستید.
        </p>
      </section>
      <section id="faq" className="m-sec-tight">
        <h2>سوالات متداول</h2>
        <SiteFAQ items={SITE_FAQ} />
      </section>
      <section id="contact" className="card site-text">
        <h2>{value(query, "report") ? "گزارش مشکل" : "تماس با کست‌یار"}</h2>
        <p>پیام شما برای پیگیری روی سرور ثبت می‌شود.</p>
        <SupportForm
          topic={value(query, "report") ? "report" : "contact"}
          target={value(query, "report").slice(0, 100)}
        />
      </section>
    </div>
  );
}
export function PublicLogin() {
  return (
    <div className="s-wrap site-login">
      <LoginRedirect />
      <AuthScreen />
    </div>
  );
}
export async function PublicSearch({ query }: { query: SiteSearchParams }) {
  const q = value(query, "q");
  let results: {
    id: string;
    kind: string;
    title?: string;
    name?: string;
    city?: string;
  }[] = [];
  let failed = false;
  try {
    if (q.length >= 2) {
      const data = await publicSiteGet<{ results: typeof results }>(
        "/search?q=" + encodeURIComponent(q),
      );
      results = data.results;
    }
  } catch {
    failed = true;
  }
  return (
    <div className="s-wrap">
      <SiteHeading title="جست‌وجو در کست‌یار" />
      <LiveSiteSearch />
      {failed ? (
        <SiteUnavailable />
      ) : q.length < 2 ? (
        <SiteEmpty
          title="چه کسی یا چه فرصتی را پیدا کنیم؟"
          description="دست‌کم دو حرف از نام، تخصص یا عنوان فراخوان را بنویسید."
        />
      ) : results.length ? (
        <section className="card site-text">
          <h2>نتایج «{q}»</h2>
          {results.map((r) => (
            <Link
              prefetch={false}
              key={r.kind + r.id}
              className="site-link-row"
              href={
                ({
                  talent: "/talent/",
                  call: "/casting/",
                  group: "/art-group/",
                  workshop: "/academy/",
                  article: "/article/",
                }[r.kind] || "/search?q=") + encodeURIComponent(r.id)
              }
            >
              <b>{r.title || r.name}</b>
              <small>{r.city}</small>
              <Icon name="arrow-up-left" />
            </Link>
          ))}
        </section>
      ) : (
        <SiteEmpty
          title="نتیجه‌ای پیدا نشد"
          description="عبارت کوتاه‌تر یا تخصص دیگری را امتحان کنید."
        />
      )}
    </div>
  );
}
