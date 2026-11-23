import { ReferenceAbout } from "@/components/public/reference-static";
import type { SiteSearchParams } from "@/lib/public-site";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SiteSearchParams>;
}) {
  return <ReferenceAbout query={await searchParams} />;
}
