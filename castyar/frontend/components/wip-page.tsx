import Link from "next/link";
import { Icon } from "./icon";
import { ROUTES } from "@/lib/content";
export function WipPage({ section = "dashboard" }: { section?: string }) {
  const r = ROUTES[section] || ROUTES.dashboard;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Icon name={r.icon} />
            پنل کاربری
          </div>
          <h1>{r.title}</h1>
        </div>
      </div>
      <section className="card wip rise">
        <span className="tape" aria-hidden="true" />
        <div className="wip-ico">
          <Icon name="hammer" />
        </div>
        <h2>در دست توسعه</h2>
        <p>
          این بخش به‌زودی در دسترس قرار می‌گیرد. تا آن زمان می‌توانید پروفایل
          عمومی خود را تکمیل کنید.
        </p>
        <Link href="/profile" className="btn btn-accent">
          <Icon name="id-card" />
          رفتن به پروفایل عمومی
        </Link>
      </section>
    </div>
  );
}
