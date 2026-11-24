"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "../dialog";
import { Icon } from "../icon";
import { siteNumber, type SiteConfig } from "@/lib/public-site";

export type ProfileGate = { need: "login" | "gold"; context: string };
const copy = {
  login: {
    icon: "log-in",
    title: "ابتدا وارد کست‌یار شوید",
    text: "ثبت‌نام رایگان است و کمتر از یک دقیقه زمان می‌برد. با یک حساب کاربری می‌توانید پروفایل بسازید، فراخوان‌ها را ذخیره کنید و دعوت مستقیم بگیرید.",
    features: [
      "ساخت پروفایل تخصصی با ۵ عکس",
      "دریافت دعوت مستقیم از برگزارکنندگان",
      "ذخیره هنرمندان و فراخوان‌های مورد علاقه",
    ],
  },
  gold: {
    icon: "crown",
    title: "این امکان ویژه برگزارکنندگان طلایی است",
    text: "با پلن طلایی اطلاعات تماس هنرمندان را ببینید، آن‌ها را مستقیم به فراخوان خود دعوت کنید و درخواست‌ها را در یک جا مدیریت کنید.",
    features: [
      "مشاهده راه‌های ارتباطی همه پروفایل‌ها",
      "ثبت پروژه و فراخوان نامحدود",
      "دعوت دستی هنرمندان به فراخوان",
      "مدیریت درخواست‌ها با وضعیت و امتیاز",
    ],
  },
};

export function ReferenceGate({
  gate,
  config,
  onClose,
}: {
  gate: ProfileGate | null;
  config: SiteConfig | null;
  onClose: () => void;
}) {
  const path = usePathname(),
    need = gate?.need || "login",
    content = copy[need];
  const login = "/login?next=" + encodeURIComponent(path);
  const plan = config?.plans.find((p) => p.key === "gold");
  return (
    <Dialog
      id="profile-access"
      open={!!gate}
      onClose={onClose}
      labelledBy="profile-access-title"
      closeAttribute="data-close-profile-access"
    >
      <button className="icon-btn modal-x" aria-label="بستن" onClick={onClose}>
        <Icon name="x" />
      </button>
      <div className="up-body">
        <div className={"up-ico " + (need === "gold" ? "gold" : "")}>
          <Icon name={content.icon} />
        </div>
        <h3 id="profile-access-title">{content.title}</h3>
        {gate?.context && (
          <p>
            <b>{gate.context}</b>
          </p>
        )}
        <p>{content.text}</p>
        <ul className="up-feats">
          {content.features.map((f) => (
            <li key={f}>
              <Icon name="check" />
              <span>{f}</span>
            </li>
          ))}
        </ul>
        {need === "gold" && plan && (
          <div className="up-price">
            <b>{siteNumber(plan.price)}</b>
            <small>تومان / سالانه</small>
          </div>
        )}
      </div>
      <div className="modal-foot">
        <Link
          prefetch={false}
          href={need === "login" ? login : "/membership"}
          className="btn"
          onClick={onClose}
        >
          <Icon name={need === "login" ? "log-in" : "list-checks"} />
          {need === "login" ? "قبلاً ثبت‌نام کرده‌ام" : "مقایسه پلن‌ها"}
        </Link>
        {need === "login" ? (
          <Link
            prefetch={false}
            href={login}
            className="btn btn-accent"
            onClick={onClose}
          >
            <Icon name="sparkles" />
            ثبت‌نام رایگان
          </Link>
        ) : (
          <button
            className="btn btn-accent"
            disabled={!config?.paymentAvailable}
            onClick={() => {
              onClose();
              location.assign("/membership");
            }}
          >
            <Icon name="arrow-up-left" />
            ارتقا به پلن طلایی
          </button>
        )}
      </div>
    </Dialog>
  );
}
