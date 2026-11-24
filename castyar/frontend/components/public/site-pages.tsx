import { ReferenceProfile } from "./reference-profile";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  publicSiteGet,
  getSiteConfig,
  PublicSiteError,
} from "@/lib/public-site-server";
import {
  SITE_FAQ,
  siteNumber,
  type SiteHome,
  type SitePage,
  type SiteTalent,
  type SiteSearchParams,
} from "@/lib/public-site";
import { Icon } from "../icon";
import { HeroSlider, LiveSiteSearch, SiteReveal } from "./site-shell";
import { ReferenceQuotes } from "./reference-quotes";

import {
  CallCard,
  SiteEmpty,
  SiteFAQ,
  SiteHeading,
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
          <div className="m-head reveal">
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
              ["پروفایل بساز", "عکس، شوریل و تخصصت را اضافه کن. رایگان است."],
              [
                "دیده شو",
                "کارگردان‌ها و تهیه‌کنندگان هر روز پروفایل‌ها را مرور می‌کنند.",
              ],
              ["دعوت بگیر", "در فراخوان‌ها شرکت کن یا مستقیم دعوت شو."],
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
            <ReferenceQuotes quotes={home.testimonials} />
          </div>
        </section>
      )}
      <section className="m-sec">
        <div className="s-wrap">
          <div className="m-nudge reveal">
            <div>
              <h2>رایگان شروع کن.</h2>
              <p>
                هر وقت خواستی در فراخوان‌ها شرکت کنی یا فراخوان ثبت کنی، عضویت
                را ارتقا بده.
              </p>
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
                  <span>
                    {p.key === "free"
                      ? "پروفایل و دریافت دعوت"
                      : p.key === "silver"
                        ? "شرکت در فراخوان‌ها"
                        : "ثبت فراخوان و دعوت هنرمند"}
                  </span>
                  <em>
                    {p.price
                      ? siteNumber(p.price / 1000000) + " میلیون تومان"
                      : "رایگان"}
                  </em>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
      <section className="m-sec m-end">
        <div className="s-wrap reveal">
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

export { PublicReferenceDirectory as PublicDirectory } from "./reference-directory";

export async function PublicTalent({
  handle,
  query = {},
}: {
  handle: string;
  query?: SiteSearchParams;
}) {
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
  const canonical = t.publicHandle || t.id;
  if (handle !== canonical) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      for (const item of Array.isArray(value)
        ? value
        : value == null
          ? []
          : [value])
        search.append(key, item);
    }
    redirect(
      "/talent/" +
        encodeURIComponent(canonical) +
        (search.size ? "?" + search.toString() : ""),
    );
  }
  const selected = typeof query.group === "string" ? query.group : undefined;
  const group =
    t.specialties.find((s) => s.group === selected)?.group ||
    t.specialties[0]?.group ||
    "";
  let similar: SiteTalent[] = [];
  try {
    if (t.referencePortfolio) {
      const samples = await publicSiteGet<SitePage<SiteTalent>>(
        "/talents?limit=36&q=" + encodeURIComponent("نمایشی"),
      );
      similar = samples.items
        .filter((x) => /^mock_artist_\d+$/.test(x.id))
        .sort(
          (a, b) =>
            Number(a.id.split("_").at(-1)) - Number(b.id.split("_").at(-1)),
        )
        .filter(
          (x) =>
            x.id !== t.id &&
            (x.city === t.city || x.specialties.some((s) => s.group === group)),
        )
        .slice(0, 4);
    } else {
      similar = (
        await publicSiteGet<SitePage<SiteTalent>>(
          "/talents?limit=5&group=" + encodeURIComponent(group),
        )
      ).items
        .filter((x) => x.id !== t.id)
        .slice(0, 4);
      if (similar.length < 4 && t.city) {
        const sameCity = await publicSiteGet<SitePage<SiteTalent>>(
          "/talents?limit=5&city=" + encodeURIComponent(t.city),
        );
        for (const candidate of sameCity.items) {
          if (
            candidate.id !== t.id &&
            !similar.some((x) => x.id === candidate.id)
          )
            similar.push(candidate);
          if (similar.length === 4) break;
        }
      }
    }
  } catch {}
  return (
    <ReferenceProfile
      talent={t}
      config={config}
      similar={similar}
      selectedGroup={selected}
    />
  );
}

export {
  PublicReferenceCall as PublicCall,
  PublicReferenceGroup as PublicGroup,
  PublicReferenceContent as PublicContent,
} from "./reference-details";

export async function PublicPlans() {
  let config;
  try {
    config = await getSiteConfig();
  } catch {
    return <SiteUnavailable />;
  }
  const rows = [
    { label: "نمایش پروفایل و دریافت دعوت", key: "publicProfile" },
    { label: "عکس نمونه‌کار", key: "publicGallery" },
    { label: "شرکت در فراخوان‌ها", key: "canApply" },
    { label: "ساخت و معرفی گروه هنری", key: "canManageGroups" },
    { label: "ثبت فراخوان و دعوت هنرمند", key: "canManageProjects" },
    { label: "مشاهده راه‌های ارتباطی", key: "canManageProjects" },
  ];
  return (
    <div className="s-wrap m-plans">
      <header className="m-pg-head reveal">
        <h1>ساده انتخاب کن.</h1>
        <p>
          رایگان شروع کن و فقط وقتی لازم شد ارتقا بده. اشتراک‌ها سالانه‌اند.
        </p>
      </header>
      <div className="m-plan-row">
        {config.plans.map((p, i) => (
          <section
            key={p.key}
            className={`m-plan ${p.rec ? "is-rec" : ""} reveal`}
            style={{ "--i": i } as React.CSSProperties}
          >
            <span className="m-plan-name">{p.name}</span>
            <p>
              {p.key === "free"
                ? "برای شروع و دیده شدن"
                : p.key === "silver"
                  ? "برای هنرمندی که دنبال فرصت است"
                  : "برای کارگردان و تهیه‌کننده"}
            </p>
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
              <button
                className={`m-btn ${p.rec ? "m-btn-ink" : "m-btn-ghost"}`}
                disabled
                title="خرید تا تنظیم درگاه غیرفعال است"
              >
                انتخاب {p.name}
              </button>
            ) : (
              <Link
                prefetch={false}
                className="m-btn m-btn-ghost"
                href="/login"
              >
                شروع رایگان
              </Link>
            )}
          </section>
        ))}
      </div>
      <details className="m-compare reveal">
        <summary>
          مقایسه امکانات
          <Icon name="plus" />
        </summary>
        <table>
          <thead>
            <tr>
              <th></th>
              {config.plans.map((p) => (
                <th key={p.key}>{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                {config.plans.map((p) => {
                  const v =
                    r.key === "publicProfile"
                      ? true
                      : p.entitlements[r.key as keyof typeof p.entitlements];
                  return (
                    <td key={p.key}>
                      {typeof v === "number" ? (
                        siteNumber(v)
                      ) : v ? (
                        <Icon name="check" />
                      ) : (
                        <span className="m-dash">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className="m-fine reveal">
        <Icon name="lock-keyhole" />
        خرید تا تنظیم درگاه پرداخت غیرفعال است.
      </p>
      <section className="m-sec-tight reveal">
        <h2 className="m-h2s">سوالات رایج</h2>
        <SiteFAQ items={SITE_FAQ.slice(0, 3)} />
      </section>
    </div>
  );
}
export {
  ReferenceAbout as PublicAbout,
  ReferenceLogin as PublicLogin,
} from "./reference-static";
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
