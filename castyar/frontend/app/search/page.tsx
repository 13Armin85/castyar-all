import { SITE_TITLES } from "@/lib/public-site";
export const metadata = { title: SITE_TITLES.search };
import { PublicSearch } from "@/components/public/site-pages";
import type { SiteSearchParams } from "@/lib/public-site";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SiteSearchParams>;
}) {
  return <PublicSearch query={await searchParams} />;
}
