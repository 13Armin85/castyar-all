import { PublicGroup } from "@/components/public/site-pages";
export default async function Page({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  return <PublicGroup handle={(await params).handle} />;
}
