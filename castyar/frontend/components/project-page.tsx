"use client";
import { useApp } from "./app-provider";
import { WipPage } from "./wip-page";
export function ProjectPage({ section = "projects" }: { section?: "projects" | "groups" }) {
  const app = useApp();
  const allowed = section === "projects" ? app.entitlements.canManageProjects : app.entitlements.canManageGroups;
  return (
    <WipPage section={allowed ? section : "dashboard"} />
  );
}
