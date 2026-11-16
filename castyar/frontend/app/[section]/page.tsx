import { notFound } from "next/navigation";
import { ProjectPage } from "@/components/project-page";
import { DashboardPage } from "@/components/dashboard-page";
import { PlansPage } from "@/components/plans-page";
import { HistoryPage } from "@/components/history-page";
import { GroupsPage } from "@/components/groups-page";
import { WipPage } from "@/components/wip-page";
import { ROUTES } from "@/lib/content";
import { JobsPage } from "@/components/jobs-page";
import { NotificationsPage } from "@/components/notifications-page";
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!ROUTES[section]) notFound();
  if (section === "dashboard") return <DashboardPage />;
  if (section === "plans") return <PlansPage />;
  if (section === "history") return <HistoryPage />;
  if (section === "notifications") return <NotificationsPage />;
  if (section === "groups") return <GroupsPage />;
  return section === "my-jobs" ? (
    <JobsPage my />
  ) : section === "projects" ? (
    <ProjectPage />
  ) : (
    <WipPage section={section} />
  );
}
