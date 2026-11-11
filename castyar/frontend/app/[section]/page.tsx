import { notFound } from "next/navigation";
import { ProjectPage } from "@/components/project-page";
import { WipPage } from "@/components/wip-page";
import { ROUTES } from "@/lib/content";
import { JobsPage } from "@/components/jobs-page";
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!ROUTES[section]) notFound();
  return section === "my-jobs" ? (
    <JobsPage my />
  ) : section === "projects" ? (
    <ProjectPage />
  ) : section === "groups" ? (
    <ProjectPage section="groups" />
  ) : (
    <WipPage section={section} />
  );
}
