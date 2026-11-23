import Link from "next/link";
import { AuthScreen } from "../auth-screen";
import { Icon } from "../icon";
import { LoginRedirect, SupportForm } from "./site-actions";
import { SiteHeading } from "./site-ui";
import { publicSiteGet } from "@/lib/public-site-server";
import {
  siteNumber,
  type SiteHome,
  type SiteSearchParams,
} from "@/lib/public-site";
export function ReferenceLogin() {
  return (
    <section className="auth">
      <div className="auth-form">
        <LoginRedirect />
        <AuthScreen />
      </div>
      <div className="auth-art">
        <img src="/site/img/hero.webp" alt="" />
        <div>
          <h2>به جمع هنرمندان و برگزارکنندگان بپیوندید</h2>
          <ul>
            {[
              "ساخت پروفایل تخصصی در کمتر از ۵ دقیقه",
              "دریافت دعوت مستقیم از کارگردان‌ها",
              "اطلاع‌رسانی فراخوان‌های مناسب شما",
            ].map((t) => (
              <li key={t}>
                <Icon name="circle-check" />
                {t}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
export async function ReferenceAbout({ query }: { query: SiteSearchParams }) {
  let stats: SiteHome["stats"] | null = null;
  try {
    stats = await publicSiteGet("/stats");
  } catch {}
  const report = typeof query.report === "string" ? query.report : "";
  return (
    <div className="s-wrap">
      <SiteHeading title="درباره کست‌یار" crumb="درباره ما" />
      <div className="about-grid">
        <div>
          <p className="txt muted" style={{ fontSize: 17, lineHeight: 2.2 }}>
            کست‌یار با یک ایده ساده شروع شد: هیچ استعدادی نباید فقط به این دلیل
            که کسی را نمی‌شناسد، دیده نشود. ما پلی ساخته‌ایم میان هنرمندان،
            عوامل پشت صحنه و گروه‌های هنری از یک سو، و کارگردان‌ها، تهیه‌کنندگان
            و برگزارکنندگان از سوی دیگر.
          </p>
          <div className="pf-stats" style={{ marginTop: 24 }}>
            {[
              ["users-round", "هنرمند فعال", stats?.talents],
              ["megaphone", "فراخوان منتشرشده", stats?.calls],
              ["users-round", "گروه هنری", stats?.groups],
              ["calendar", "کارگاه", stats?.events],
            ].map(([icon, label, n]) => (
              <div key={label}>
                <small>
                  <Icon name={String(icon)} />
                  {label}
                </small>
                <b>{n === undefined ? "—" : siteNumber(Number(n))}</b>
              </div>
            ))}
          </div>
        </div>
        <img src="/site/img/group-theater.webp" alt="" />
      </div>
      <section className="sec-tight">
        <div className="feat-grid">
          {[
            [
              "shield-check",
              "اعتماد",
              "انتشار پروفایل و گروه هنری با انتخاب صاحب حساب و تأیید انجام می‌شود.",
            ],
            [
              "lock-keyhole",
              "حریم خصوصی",
              "اطلاعات تماس با رضایت صاحب حساب و برای برگزارکننده دارای پلن طلایی فعال نمایش داده می‌شود.",
            ],
            [
              "headset",
              "پشتیبانی",
              "برای ارتباط با پشتیبانی از بخش تماس استفاده کنید.",
            ],
          ].map(([icon, title, text]) => (
            <div className="card feat reveal" key={title}>
              <span className="f-ico">
                <Icon name={icon} />
              </span>
              <b>{title}</b>
              <p>{text}</p>
              {icon === "headset" && (
                <Link href="#contact">تماس با پشتیبانی</Link>
              )}
            </div>
          ))}
        </div>
      </section>
      {report && (
        <section className="card box" id="contact">
          <h3>گزارش مشکل</h3>
          <SupportForm topic="report" target={report.slice(0, 100)} />
        </section>
      )}
      {!report && (
        <details id="contact" className="sec-tight">
          <summary>تماس با پشتیبانی</summary>
          <div className="card box">
            <SupportForm />
          </div>
        </details>
      )}
      <details id="privacy" className="sec-tight">
        <summary>قوانین و حریم خصوصی</summary>
        <div className="card box">
          <p className="txt">
            اطلاعات پروفایل و نمونه‌کار باید متعلق به شما باشد. انتشار عمومی
            اختیاری است. کد ملی، مدارک هویتی و فایل‌های درخواست فراخوان عمومی
            نمی‌شوند. برای درخواست اصلاح یا حذف اطلاعات، با پشتیبانی تماس
            بگیرید.
          </p>
        </div>
      </details>
    </div>
  );
}
