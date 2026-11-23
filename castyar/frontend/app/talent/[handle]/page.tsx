import { PublicTalent } from "@/components/public/site-pages";
import type { SiteSearchParams } from "@/lib/public-site";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>;
  searchParams: Promise<SiteSearchParams>;
}) {
  return (
    <PublicTalent handle={(await params).handle} query={await searchParams} />
  );
}
