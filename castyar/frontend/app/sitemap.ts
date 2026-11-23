import type { MetadataRoute } from "next";
import { PUBLIC_LINKS, siteDetailLink, type SitePage } from "@/lib/public-site";
import { publicSiteGet } from "@/lib/public-site-server";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = process.env.PUBLIC_ORIGIN || "https://185.26.32.132";
  const paths: string[] = [
    PUBLIC_LINKS.home,
    PUBLIC_LINKS.talents,
    PUBLIC_LINKS.calls,
    PUBLIC_LINKS.groups,
    PUBLIC_LINKS.producers,
    PUBLIC_LINKS.academy,
    PUBLIC_LINKS.magazine,
    PUBLIC_LINKS.plans,
    PUBLIC_LINKS.about,
  ];
  const data = await Promise.allSettled(
    [
      ["/talents", "talent"],
      ["/calls", "call"],
      ["/groups", "group"],
      ["/content/articles", "article"],
      ["/content/workshops", "workshop"],
    ].map(async ([endpoint, kind]) => {
      const first = await publicSiteGet<SitePage<{ id: string }>>(
        endpoint + "?limit=36",
      );
      return first.items.map((x) => siteDetailLink(kind, x.id));
    }),
  );
  for (const result of data)
    if (result.status === "fulfilled") paths.push(...result.value);
  return paths.map((path) => ({
    url: new URL(path, origin).href,
    changeFrequency: "daily",
    priority: path === "/" ? 1 : 0.7,
  }));
}
