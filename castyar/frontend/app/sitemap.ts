import type { MetadataRoute } from "next";
import { PUBLIC_LINKS, siteDetailLink, type SitePage } from "@/lib/public-site";
import { publicSiteGet } from "@/lib/public-site-server";
type Entry={id:string;kind:string;modified:string};
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
 const origin=process.env.PUBLIC_ORIGIN||"https://185.26.32.132";
 const urls:MetadataRoute.Sitemap=[PUBLIC_LINKS.home,PUBLIC_LINKS.talents,PUBLIC_LINKS.calls,PUBLIC_LINKS.groups,PUBLIC_LINKS.producers,PUBLIC_LINKS.academy,PUBLIC_LINKS.magazine,PUBLIC_LINKS.plans,PUBLIC_LINKS.about].map(path=>({url:new URL(path,origin).href,changeFrequency:'daily',priority:path==='/'?1:0.7}));
 let page=1,total=0;
 do {
  const data=await publicSiteGet<SitePage<Entry>>(`/sitemap?limit=500&page=${page}`);total=data.total;
  for(const entry of data.items)urls.push({url:new URL(siteDetailLink(entry.kind,entry.id),origin).href,lastModified:entry.modified,changeFrequency:'daily',priority:0.7});
  page++;
 } while((page-1)*500<total);
 return urls;
}
