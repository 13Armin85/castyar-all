import { notFound } from "next/navigation";
import { ProjectPage } from "@/components/project-page";
import { WipPage } from "@/components/wip-page";
import { ROUTES } from "@/lib/content";
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!ROUTES[section]) notFound();
  return section === "projects" ? (
    <ProjectPage />
  ) : (
    <WipPage section={section} />
  );
}
