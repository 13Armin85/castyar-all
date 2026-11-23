"use client";
import { useLayoutEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { isPublicPath, type SiteConfig } from "@/lib/public-site";
import { AppShell } from "./app-shell";
import { PublicSiteShell } from "./public/site-shell";
export function SiteOrPanel({
  children,
  config,
}: {
  children: ReactNode;
  config: SiteConfig | null;
}) {
  const path = usePathname(),
    publicPage = isPublicPath(path);
  useLayoutEffect(() => {
    document.documentElement.dataset.site = publicPage ? "public" : "panel";
    if (publicPage) document.documentElement.dataset.design = "minimal";
    else delete document.documentElement.dataset.design;
  }, [publicPage]);
  return publicPage ? (
    <PublicSiteShell config={config}>{children}</PublicSiteShell>
  ) : (
    <AppShell>{children}</AppShell>
  );
}
