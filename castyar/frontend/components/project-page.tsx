"use client";
import { useApp } from "./app-provider";
import { WipPage } from "./wip-page";
export function ProjectPage() {
  const app = useApp();
  return (
    <WipPage section={app.me?.plan === "free" ? "dashboard" : "projects"} />
  );
}
