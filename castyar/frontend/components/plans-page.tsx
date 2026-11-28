"use client";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { ExpiredBanner } from "./expired-banner";
import { fa } from "@/lib/content";
const plans = [
  {
    key: "free",
    name: "رایگان",
    icon: "user-round",
    desc: "برای شروع و دیده شدن در کست‌یار",
    price: 0,
    old: 0,
    feats: [
      ["ثبت ۱ تخصص", true],
      ["۵ عکس برای نمونه‌کار", true],
      ["نمایش پروفایل تخصصی در سایت", true],
      ["دریافت دعوت به فراخوان", true],
      ["شرکت در فراخوان‌ها", false],
      ["ایجاد و معرفی گروه هنری", false],
      ["ثبت پروژه و فراخوان", false],
      ["دعوت دستی پروفایل‌ها به فراخوان", false],
    ],
  },
  {
    key: "silver",
    name: "نقره‌ای",
    icon: "medal",
    desc: "برای هنرمندانی که دنبال فرصت همکاری هستند",
    price: 1000000,
    old: 0,
    feats: [
      ["همه امکانات پلن رایگان", true],
      ["شرکت در فراخوان‌ها", true],
      ["ایجاد گروه هنری", true],
      ["معرفی گروه در بخش گروه‌های هنری سایت", true],
      ["ثبت پروژه و فراخوان", false],
      ["دعوت دستی پروفایل‌ها به فراخوان", false],
    ],
  },
  {
    key: "gold",
    name: "طلایی",
    icon: "crown",
    desc: "برای تهیه‌کنندگان، کارگردانان و برگزارکنندگان",
    price: 2000000,
    old: 0,
    feats: [
      ["همه امکانات پلن نقره‌ای", true],
      ["ثبت پروژه و فراخوان", true],
      ["دعوت دستی پروفایل‌ها از لیست عوامل به فراخوان", true],
      ["مدیریت درخواست‌های دریافتی فراخوان", true],
    ],
  },
];
const toman = (n: number) => fa(n.toLocaleString("en-US"));
export function PlansPage() {
  const app = useApp(),
    expired = app.me?.plan === "expired",
    current = expired ? "free" : app.me?.plan || "free",
    order = plans.findIndex((p) => p.key === current);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Icon name="crown" />
            پنل کاربری
          </div>
          <h1>پلن‌های عضویت</h1>
          <p>
            پلن مناسب خود را انتخاب کنید و امکانات بیشتری در کست‌یار داشته
            باشید. قیمت‌ها برای یک سال اشتراک است.
          </p>
        </div>
      </div>
      <ExpiredBanner
        extra="با تمدید پلن، تخصص‌ها، گروه هنری و پروژه‌های قبلی شما بدون نیاز به ثبت دوباره فعال می‌شوند."
        renew={false}
      />
      <div className="plans-grid">
        {plans.map((p, i) => {
          const isCurrent = p.key === current,
            hasDiscount =
              Number.isFinite(p.old) &&
              Number.isFinite(p.price) &&
              p.price >= 0 &&
              p.old > p.price,
            lower = i < order,
            previous = expired && p.key === app.me?.previousPlan,
            rec = p.key === "silver" && current !== "gold" && !previous;
          return (
            <section
              key={p.key}
              data-testid={`plan-${p.key}`}
              className={`card plan-card plan-card-${p.key}${rec ? " is-rec" : ""}${isCurrent ? " is-current" : ""}${current === "gold" && i < 2 ? " is-dim" : ""} rise`}
            >
              {previous && (
                <span className="plan-rec plan-prev">
                  <Icon name="history" />
                  پلن قبلی شما
                </span>
              )}
              {rec && (
                <span className="plan-rec">
                  <Icon name="sparkles" />
                  پیشنهادی
                </span>
              )}
              <div className="plan-top">
                <span className="plan-ico">
                  <Icon name={p.icon} />
                </span>
                <div>
                  <h2>پلن {p.name}</h2>
                  <p>{p.desc}</p>
                </div>
              </div>
              <div className="plan-price">
                <div className="plan-old">
                  {hasDiscount ? (
                    <>
                      <s>{toman(p.old)}</s>
                      <span className="plan-off">
                        {fa(Math.round((1 - p.price / p.old) * 100))}٪ تخفیف
                      </span>
                    </>
                  ) : (
                    " "
                  )}
                </div>
                <div className="plan-now">
                  <b>{p.price ? toman(p.price) : "رایگان"}</b>
                  <span>{p.price ? "تومان / سالانه" : "برای همیشه"}</span>
                </div>
              </div>
              <ul className="plan-feats">
                {p.feats.map(([text, ok]) => (
                  <li key={String(text)} className={ok ? "" : "is-off"}>
                    <Icon name={ok ? "check" : "x"} />
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
              <div className="plan-cta">
                {p.price > 0 && !isCurrent && !lower && (
                  <p className="muted">
                    خرید و تمدید تا تنظیم درگاه پرداخت غیرفعال است.
                  </p>
                )}
                <button
                  className={`btn btn-lg ${rec || previous ? "btn-accent" : ""}`}
                  disabled={isCurrent || lower || p.key !== "free"}
                  onClick={() =>
                    app.toast(
                      "درگاه پرداخت هنوز متصل نیست؛ خرید یا تمدیدی انجام نشد.",
                      "info",
                    )
                  }
                >
                  <Icon
                    name={
                      isCurrent
                        ? "badge-check"
                        : expired
                          ? "refresh-cw"
                          : "arrow-up-left"
                    }
                  />
                  {isCurrent
                    ? "پلن فعلی شما"
                    : lower
                      ? "شامل پلن فعلی شما"
                      : previous
                        ? `تمدید پلن ${p.name}`
                        : `ارتقا به پلن ${p.name}`}
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
