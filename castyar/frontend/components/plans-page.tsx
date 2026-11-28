"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import type { SitePlan } from "@/lib/public-site";
import { useApp } from "./app-provider";
import { Icon } from "./icon";
import { ExpiredBanner } from "./expired-banner";
import { fa } from "@/lib/content";
const toman = (n: number) => fa(n.toLocaleString("en-US"));
export function PlansPage() {
  const [plans, setPlans] = useState<SitePlan[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    request<{ plans: SitePlan[]; paymentAvailable: boolean }>(
      "/public/membership",
    )
      .then((data) => {
        if (active) {
          setPlans(data.plans);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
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
      {loading && <p role="status">در حال دریافت پلن‌ها…</p>}
      {error && (
        <div role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setLoading(true);
              setAttempt((v) => v + 1);
            }}
          >
            تلاش دوباره
          </button>
        </div>
      )}
      <div className="plans-grid">
        {plans.map((p, i) => {
          const isCurrent = p.key === current,
            hasDiscount = !!p.discountPercent,
            lower = i < order,
            previous = expired && p.key === app.me?.previousPlan,
            rec = p.rec && current !== "gold" && !previous;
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
                      <s>{toman(p.old || 0)}</s>
                      <span className="plan-off">
                        {fa(p.discountPercent || 0)}٪ تخفیف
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
