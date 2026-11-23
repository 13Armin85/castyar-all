import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { isIP } from "node:net";
import { backendURL } from "./server";
import type { SiteConfig } from "./public-site";
import { referenceGroups } from "./reference-groups";
export class PublicSiteError extends Error {
  constructor(public status: number) {
    super("دریافت اطلاعات سایت ممکن نشد");
  }
}
export const publicSiteGet = cache(async <T>(path: string): Promise<T> => {
  const requestHeaders = await headers();
  const outgoing: Record<string, string> = { accept: "application/json" };
  const ip = requestHeaders.get("x-real-ip") || "";
  if (process.env.INTERNAL_PROXY_TOKEN && isIP(ip)) {
    outgoing["X-Castyar-Proxy-Token"] = process.env.INTERNAL_PROXY_TOKEN;
    outgoing["X-Castyar-Client-IP"] = ip;
  }
  const response = await fetch(new URL("/api/v1/public" + path, backendURL()), {
    headers: outgoing,
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new PublicSiteError(response.status);
  return response.json() as Promise<T>;
});
export const getSiteConfig = async () => {
  const config = await publicSiteGet<SiteConfig>("/config");
  return {
    ...config,
    groups: referenceGroups.flatMap((reference) => {
      const id =
        reference.id === "camera"
          ? "image"
          : reference.id === "manager"
            ? "talent_agent"
            : reference.id;
      const group = config.groups.find((g) => g.id === id);
      return group
        ? [{ ...group, name: reference.name, icon: reference.icon }]
        : [];
    }),
  };
};
