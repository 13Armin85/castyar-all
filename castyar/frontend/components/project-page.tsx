"use client";
import { useApp } from "./app-provider";
import { WipPage } from "./wip-page";
import { DashboardPage } from "./dashboard-page";
import { ExpiredBanner } from "./expired-banner";
export function ProjectPage() {
  const app = useApp();
  if (app.me?.plan === "expired" && app.me.previousPlan === "gold")
    return (
      <div className="page">
        <div className="page-head">
          <h1>پروژه و فراخوان</h1>
        </div>
        <ExpiredBanner extra="پروژه‌ها و فراخوان‌های شما از دید کاربران مخفی شده و دریافت درخواست جدید متوقف شده است." />
        <section className="card panel-box skills-content">
          <p>مدیریت پروژه و فراخوان تا زمان تمدید پلن غیرفعال است.</p>
        </section>
      </div>
    );
  return app.entitlements.canManageProjects ? (
    <WipPage section="projects" />
  ) : (
    <DashboardPage />
  );
}
