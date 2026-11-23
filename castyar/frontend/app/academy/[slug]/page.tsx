import { PublicContent } from "@/components/public/site-pages";
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return <PublicContent kind="workshop" slug={(await params).slug} />;
}
