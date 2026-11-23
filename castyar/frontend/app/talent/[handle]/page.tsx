import { PublicTalent } from "@/components/public/site-pages";
export default async function Page({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  return <PublicTalent handle={(await params).handle} />;
}
