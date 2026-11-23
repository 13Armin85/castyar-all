import { SITE_TITLES } from "@/lib/public-site";
export const metadata = { title: SITE_TITLES.workshop };
import { PublicDirectory } from "@/components/public/site-pages";
import type { SiteSearchParams } from "@/lib/public-site";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SiteSearchParams>;
}) {
  return <PublicDirectory kind="workshop" query={await searchParams} />;
}
