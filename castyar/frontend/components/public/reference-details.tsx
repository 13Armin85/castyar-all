import Link from "next/link";
import { ReferenceApplyButton } from "./reference-apply";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import {
  publicSiteGet,
  getSiteConfig,
  PublicSiteError,
} from "@/lib/public-site-server";
import {
  siteDate,
  siteNumber,
  type SiteCall,
  type SiteGroup,
  type SiteContent,
  type SitePage,
} from "@/lib/public-site";
import { Icon } from "../icon";
import {
  ContactButton,
  InviteButton,
  RegisterWorkshop,
  SaveButton,
  SiteGallery,
  SitePhoto,
} from "./site-actions";
import { ArticleCard, CallCard, SiteUnavailable } from "./site-ui";
import { SiteReveal } from "./site-shell";

type CallDetail = SiteCall & {
  roleCount?: number;
  testTime?: string;
  feeLabel?: string;
  selectionSteps?: { title: string; description: string }[];
  organizerJoined?: string;
  organizerActiveCalls?: number;
  organizerResponseDays?: number;
  organizerCollaborations?: number;
  organizerVerified?: boolean;
  lastDayApplicants?: number;
};
type GroupDetail = Omit<SiteGroup, "members"> & {
  instagram?: string;
  members?: {
    id: string;
    publicHandle?: string;
    name: string;
    city: string;
    role: string;
    img?: string;
  }[];
};
const moreCalls = (group: string) =>
  "/casting?group=" + encodeURIComponent(group);
const whole = (v: number | undefined) =>
  v === undefined ? "—" : siteNumber(v);
async function optionalPage<T>(path: string) {
  try {
    return (await publicSiteGet<SitePage<T>>(path)).items;
  } catch {
    return [];
  }
}
function DetailError({ error }: { error: unknown }) {
  if (error instanceof PublicSiteError && error.status === 404) notFound();
  return <SiteUnavailable />;
}

/** The reference's cd-hero, cd-layout and individual cards, fed by Go DTOs. */
export async function PublicReferenceCall({ id }: { id: string }) {
  let c: CallDetail, config;
  try {
    [c, config] = await Promise.all([
      publicSiteGet<CallDetail>("/calls/" + encodeURIComponent(id)),
      getSiteConfig(),
    ]);
  } catch (error) {
    return <DetailError error={error} />;
  }
  const group = config.groups.find((g) => g.id === c.group),
    lastDay = c.remainingDays === 1;
  const related = (
    await optionalPage<SiteCall>(
      "/calls?limit=4&group=" + encodeURIComponent(c.group),
    )
  )
    .filter((x) => x.id !== c.id)
    .slice(0, 3);
  const gender =
    { male: "مرد", female: "زن", any: "فرقی ندارد" }[c.gender] || c.gender;
  const conditions = [
    ["users-round", "جنسیت", gender],
    [
      "cake",
      "رده سنی",
      c.ages
        .map((a) => config.ages.find((x) => x.value === a)?.label || a)
        .join("، "),
    ],
    [
      "briefcase-business",
      "تجربه",
      c.experience === "beginner" ? "بدون نیاز به تجربه" : "نیاز به تجربه",
    ],
    ["map-pin", "محل همکاری", c.city],
    ["calendar-days", "زمان تست", c.testTime || "—"],
    ["wallet", "دستمزد", c.feeLabel || "—"],
  ];
  return (
    <SiteReveal>
      <div className="s-wrap">
        <div className="crumb" style={{ marginTop: 28 }}>
          <Link prefetch={false} href="/casting">
            فراخوان‌ها
          </Link>
          <Icon name="chevron-left" />
          <Link prefetch={false} href={moreCalls(c.group)}>
            {group?.name}
          </Link>
        </div>
        <section className="cd-hero">
          <img className="bg" src={c.image} alt="" />
          <div className="cd-poster">
            <img src={c.image} alt="" />
          </div>
          <div>
            <div className="chips">
              <span className="chip accent">
                {config.callTypes.find((x) => x.value === c.type)?.label}
              </span>
              <span className="chip">{group?.name}</span>
              <span className="chip">
                <Icon name="map-pin" />
                {c.city}
              </span>
            </div>
            <h1>{c.title}</h1>
            <div className="org">
              {c.organizerVerified && <Icon name="badge-check" />}
              {c.organizer} · {c.project}
            </div>
            <div className="cd-stats">
              <div className={lastDay ? "last" : ""}>
                <b>
                  {lastDay ? "امروز" : siteNumber(c.remainingDays) + " روز"}
                </b>
                <small>{lastDay ? "آخرین مهلت ارسال" : "تا پایان مهلت"}</small>
              </div>
              <div>
                <b>{siteNumber(c.applicants)}</b>
                <small>درخواست ارسال شده</small>
              </div>
              <div>
                <b>{siteNumber(c.views)}</b>
                <small>بازدید</small>
              </div>
              <div>
                <b>{whole(c.roleCount)}</b>
                <small>نقش موردنیاز</small>
              </div>
            </div>
          </div>
        </section>
        <div className="cd-layout">
          <div className="pf-main">
            <section className="card box reveal">
              <h3>
                <Icon name="text" />
                معرفی فراخوان
              </h3>
              <p className="txt">{c.intro}</p>
            </section>
            <section className="card box reveal">
              <h3>
                <Icon name="list-checks" />
                شرایط نقش
              </h3>
              <div className="kv2">
                {conditions.map(([icon, key, value]) => (
                  <div key={key}>
                    <small>
                      <Icon name={icon} />
                      {key}
                    </small>
                    <b>{value || "—"}</b>
                  </div>
                ))}
              </div>
            </section>
            <section className="card box reveal">
              <h3>
                <Icon name="paperclip" />
                مدارک موردنیاز درخواست
              </h3>
              {c.requirements?.fields?.length ? (
                c.requirements.fields.map((f) => (
                  <div className="mat" key={f.key}>
                    <span className="o-ico">
                      <Icon
                        name={
                          {
                            image: "image",
                            video: "video",
                            audio: "audio-lines",
                            text: "file-text",
                          }[f.type] || "file-text"
                        }
                      />
                    </span>
                    <span>
                      <b>{f.title}</b>
                      <p>{f.hint}</p>
                    </span>
                  </div>
                ))
              ) : (
                <p className="txt muted">
                  مدرکی برای این فراخوان مشخص نشده است.
                </p>
              )}
            </section>
            <section className="card box reveal">
              <h3>
                <Icon name="route" />
                مراحل انتخاب
              </h3>
              <div className="steps-line">
                {(
                  c.selectionSteps || [
                    {
                      title: "ارسال درخواست",
                      description: "تا پایان مهلت فراخوان",
                    },
                    { title: "بررسی توسط گروه سازنده", description: "" },
                    { title: "دعوت به تست", description: "" },
                    {
                      title: "اعلام نتیجه و قرارداد",
                      description: "از طریق پنل کاربری",
                    },
                  ]
                ).map((step, i) => (
                  <div className="sl" key={i}>
                    <i>{siteNumber(i + 1)}</i>
                    <span>
                      <b>{step.title}</b>
                      <small>{step.description}</small>
                    </span>
                  </div>
                ))}
              </div>
            </section>
            {related.length > 0 && (
              <section className="reveal">
                <div className="sec-head" style={{ marginBottom: 16 }}>
                  <h2 style={{ fontSize: "var(--t-xl)" }}>فراخوان‌های مشابه</h2>
                  <Link
                    prefetch={false}
                    href={moreCalls(c.group)}
                    className="link-more more"
                  >
                    بیشتر
                    <Icon name="arrow-left" />
                  </Link>
                </div>
                <div
                  className="c-grid"
                  style={{
                    gridTemplateColumns: "repeat(auto-fill,minmax(190px,1fr))",
                  }}
                >
                  {related.map((x, i) => (
                    <CallCard key={x.id} call={x} config={config} index={i} />
                  ))}
                </div>
              </section>
            )}
          </div>
          <aside className="pf-side">
            <section className="card apply-box">
              <div className="dl">
                <small>مهلت ارسال درخواست</small>
                <b className={lastDay ? "last" : ""}>
                  {lastDay
                    ? "امروز"
                    : siteNumber(c.remainingDays) + " روز دیگر"}
                </b>
              </div>
              <ReferenceApplyButton id={c.id} />
              <SaveButton kind="call" target={c.id} name={c.title} full />
              <div className="competition">
                <span>
                  {siteNumber(c.applicants)} نفر درخواست داده‌اند
                  {c.lastDayApplicants !== undefined
                    ? "؛ " +
                      siteNumber(c.lastDayApplicants) +
                      " نفر در ۲۴ ساعت گذشته"
                    : ""}
                </span>
              </div>
              <p className="ap-note">
                <Icon name="medal" />
                ارسال درخواست ویژه اعضای نقره‌ای و طلایی است
              </p>
            </section>
            <section className="card box">
              <h3>
                <Icon name="building-2" />
                برگزارکننده
              </h3>
              <div className="org-card">
                <span
                  className="avatar"
                  style={{ "--h": (c.id * 23) % 360 } as CSSProperties}
                >
                  {c.organizer.replace("گروه ", "").slice(0, 1)}
                </span>
                <span>
                  <b>
                    {c.organizer}
                    {c.organizerVerified && <Icon name="badge-check" />}
                  </b>
                  <small>
                    {c.organizerActiveCalls === undefined
                      ? ""
                      : siteNumber(c.organizerActiveCalls) + " فراخوان فعال"}
                  </small>
                </span>
              </div>
              <div className="kv" style={{ marginTop: 12 }}>
                <div>
                  <span>عضو کست‌یار از</span>
                  <b>{c.organizerJoined ? siteDate(c.organizerJoined) : "—"}</b>
                </div>
                <div>
                  <span>میانگین زمان پاسخ</span>
                  <b>
                    {c.organizerResponseDays === undefined
                      ? "—"
                      : siteNumber(c.organizerResponseDays) + " روز"}
                  </b>
                </div>
                <div>
                  <span>همکاری‌های موفق</span>
                  <b>{whole(c.organizerCollaborations)}</b>
                </div>
              </div>
            </section>
            <div className="upsell-side">
              <Icon name="clapperboard" />
              <b>شما هم فراخوان دارید؟</b>
              <p>
                با پلن طلایی فراخوان ثبت کنید و از میان پروفایل‌ها انتخاب کنید.
              </p>
              <Link
                prefetch={false}
                href="/producers"
                className="btn btn-accent"
              >
                <Icon name="arrow-left" />
                امکانات برگزارکنندگان
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </SiteReveal>
  );
}

/** The reference's full-width group hero and main/sidebar card hierarchy. */
export async function PublicReferenceGroup({ handle }: { handle: string }) {
  let g: GroupDetail;
  try {
    g = await publicSiteGet<GroupDetail>(
      "/groups/" + encodeURIComponent(handle),
    );
  } catch (error) {
    return <DetailError error={error} />;
  }
  const others = (await optionalPage<SiteGroup>("/groups?limit=4"))
    .filter((x) => x.id !== g.id)
    .slice(0, 3);
  return (
    <SiteReveal>
      <section className="gd-hero">
        <img src={g.cover} alt="" />
        <div className="s-wrap">
          <div className="crumb" style={{ color: "#A9A095" }}>
            <Link prefetch={false} href="/art-groups">
              گروه‌های هنری
            </Link>
            <Icon name="chevron-left" />
            <span>{g.topic}</span>
          </div>
          <div className="chips" style={{ marginBottom: 10 }}>
            <span className="chip">{g.topic}</span>
            <span
              className="chip"
              style={{ background: "rgba(93,190,138,.2)", color: "#8be0b0" }}
            >
              <Icon name="badge-check" />
              تایید شده
            </span>
          </div>
          <h1>{g.name}</h1>
          <div className="gd-meta">
            <span>
              <Icon name="map-pin" />
              {g.city}
            </span>
            <span>
              <Icon name="calendar" />
              فعالیت از {siteNumber(g.year)}
            </span>
            <span>
              <Icon name="users-round" />
              {siteNumber(g.memberCount)} عضو
            </span>
            {g.travel && (
              <span>
                <Icon name="plane" />
                امکان اجرا در شهرهای دیگر
              </span>
            )}
          </div>
          <div className="gd-acts">
            <InviteButton
              handle={g.id}
              name={g.name}
              label="دعوت گروه به همکاری"
            />
            <button
              type="button"
              className="btn btn-lg"
              disabled
              title="سرویس درخواست عضویت فعال نشده است"
            >
              <Icon name="user-round-plus" />
              درخواست عضویت
            </button>
            <SaveButton
              kind="group"
              target={g.id}
              name={g.name}
              full
              label="دنبال کردن"
              onLabel="دنبال می‌کنید"
              icon="bell"
            />
          </div>
        </div>
      </section>
      <div className="s-wrap">
        <div className="pf-layout">
          <div className="pf-main">
            <section className="card box reveal">
              <h3>
                <Icon name="text" />
                درباره گروه
              </h3>
              <p className="txt">{g.about}</p>
            </section>
            <section className="card box reveal">
              <h3>
                <Icon name="images" />
                گالری اجراها
                <span className="right">
                  {siteNumber(
                    g.gallery?.filter((x) => x.type.startsWith("image/"))
                      .length || 0,
                  )}{" "}
                  تصویر
                </span>
              </h3>
              {g.gallery?.length ? (
                <SiteGallery media={g.gallery} unboxed />
              ) : (
                <div className="gal" />
              )}
            </section>
            <section className="card box reveal">
              <h3>
                <Icon name="drama" />
                سوابق اجرا
              </h3>
              <ul className="works">
                {g.works.map((w, i) => (
                  <li key={i}>
                    <Icon name="ticket" />
                    {w}
                  </li>
                ))}
              </ul>
            </section>
            <section className="card box reveal">
              <h3>
                <Icon name="users-round" />
                اعضای گروه
              </h3>
              <div className="mem-grid">
                {g.members?.map((m) => (
                  <Link
                    prefetch={false}
                    href={
                      "/talent/" + encodeURIComponent(m.publicHandle || m.id)
                    }
                    className="mem"
                    key={m.id}
                  >
                    <SitePhoto src={m.img || ""} alt="" />
                    <span>
                      <b>{m.name}</b>
                      <small>{m.role}</small>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          </div>
          <aside className="pf-side">
            <section className="card box">
              <h3>
                <Icon name="info" />
                اطلاعات گروه
              </h3>
              <div className="kv">
                <div>
                  <span>موضوع فعالیت</span>
                  <b>{g.topic}</b>
                </div>
                <div>
                  <span>شهر</span>
                  <b>{g.city}</b>
                </div>
                <div>
                  <span>سال تاسیس</span>
                  <b>{siteNumber(g.year)}</b>
                </div>
                <div>
                  <span>اجرا در شهرهای دیگر</span>
                  <b>{g.travel ? "دارد" : "ندارد"}</b>
                </div>
                <div>
                  <span>اینستاگرام</span>
                  <b dir="ltr">{g.instagram || "—"}</b>
                </div>
              </div>
              <div className="ct-lock">
                <Icon name="lock-keyhole" />
                <b>راه ارتباطی گروه قفل است</b>
                <p>برای دعوت گروه به اجرا یا پروژه، پلن طلایی را فعال کنید.</p>
                <ContactButton handle={g.id} shared={g.contactShared} />
              </div>
            </section>
            <div className="upsell-side">
              <Icon name="users-round" />
              <b>گروه هنری دارید؟</b>
              <p>
                با پلن نقره‌ای گروه خود را با گالری، اعضا و سوابق اجرا در
                کست‌یار معرفی کنید.
              </p>
              <Link prefetch={false} href="/groups" className="btn btn-accent">
                <Icon name="medal" />
                معرفی گروه من
              </Link>
            </div>
            <section className="card box">
              <h3>
                <Icon name="layout-grid" />
                گروه‌های دیگر
              </h3>
              <div className="sim">
                {others.map((x) => (
                  <Link
                    prefetch={false}
                    href={"/art-group/" + encodeURIComponent(x.id)}
                    key={x.id}
                  >
                    <img src={x.cover} alt="" />
                    <span>
                      <b>{x.name}</b>
                      <small>
                        {x.topic} · {x.city}
                      </small>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          </aside>
        </div>
      </div>
    </SiteReveal>
  );
}

/** Article details use the reference's editorial column, not a dashboard card. */
export async function PublicReferenceContent({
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
  } catch (error) {
    return <DetailError error={error} />;
  }
  if (kind === "workshop")
    return (
      <div className="s-wrap">
        <article className="art">
          <div className="crumb">
            <Link prefetch={false} href="/academy">
              کارگاه‌ها و رویدادها
            </Link>
            <Icon name="chevron-left" />
            <span>{c.data.type}</span>
          </div>
          <div className="card" style={{ overflow: "hidden" }}>
            <div className="ev-cover" style={{ aspectRatio: "16/8" }}>
              <img src={c.image} alt="" />
              <span className="chip">{c.data.type}</span>
            </div>
            <div className="modal-body">
              <h1 style={{ fontSize: "var(--t-xl)", fontWeight: 900 }}>
                {c.title}
              </h1>
              <div className="kv2">
                {[
                  ["user-round", "مدرس / برگزارکننده", c.data.host],
                  ["calendar-days", "تاریخ", siteDate(c.startsAt)],
                  ["map-pin", "محل", c.data.city],
                ].map(([icon, key, v]) => (
                  <div key={key}>
                    <small>
                      <Icon name={icon || "info"} />
                      {key}
                    </small>
                    <b>{v || "—"}</b>
                  </div>
                ))}
              </div>
              <p
                className="muted"
                style={{ fontSize: "var(--t-sm)", lineHeight: 2 }}
              >
                {c.summary}
              </p>
              {c.data.blocks?.map((b, i) => (
                <section key={i}>
                  {b.heading && <h2>{b.heading}</h2>}
                  <p className="txt">{b.text}</p>
                </section>
              ))}
              {c.data.text && <p className="txt">{c.data.text}</p>}
              {c.price > 0 && (
                <div className="ck-sum">
                  <div>
                    <span>هزینه ثبت‌نام</span>
                    <b>{siteNumber(c.price)} تومان</b>
                  </div>
                </div>
              )}
            </div>
            <div className="modal-foot">
              <Link prefetch={false} className="btn btn-ghost" href="/academy">
                بستن
              </Link>
              <RegisterWorkshop
                event={c}
                paymentAvailable={config.paymentAvailable}
              />
            </div>
          </div>
        </article>
      </div>
    );
  const related = (await optionalPage<SiteContent>("/content/articles?limit=3"))
    .filter((x) => x.id !== c.id)
    .slice(0, 2);
  return (
    <div className="s-wrap">
      <article className="art">
        <div className="crumb">
          <Link prefetch={false} href="/magazine">
            مجله
          </Link>
          <Icon name="chevron-left" />
          <span>{c.data.category}</span>
        </div>
        <h1>{c.title}</h1>
        <div className="meta">
          <b>{c.data.category}</b>
          <span>{siteDate(c.createdAt)}</span>
          {c.data.readMinutes && (
            <span>{siteNumber(c.data.readMinutes)} دقیقه مطالعه</span>
          )}
        </div>
        <div className="cover">
          <img src={c.image} alt="" />
        </div>
        <div className="body">
          <p>{c.summary}</p>
          {c.data.blocks?.map((b, i) => (
            <section key={i}>
              {b.heading && <h2>{b.heading}</h2>}
              <p>{b.text}</p>
              {i === 0 && (
                <div className="inline-cta">
                  <Icon name="sparkles" />
                  <div>
                    <b>پروفایل حرفه‌ای خود را بسازید</b>
                    <p>
                      با پلن نقره‌ای تا ۲۰ عکس و شوریل نامحدود بارگذاری کنید.
                    </p>
                  </div>
                  <Link
                    prefetch={false}
                    className="btn btn-accent"
                    href="/membership"
                  >
                    <Icon name="arrow-up-left" />
                    مشاهده پلن‌ها
                  </Link>
                </div>
              )}
            </section>
          ))}
          {c.data.text && <p>{c.data.text}</p>}
        </div>
        <div className="sec-head" style={{ marginTop: 40 }}>
          <h2 style={{ fontSize: "var(--t-xl)" }}>مطالب دیگر</h2>
        </div>
        <div className="ar-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          {related.map((a, i) => (
            <ArticleCard key={a.id} article={a} index={i} />
          ))}
        </div>
      </article>
    </div>
  );
}
