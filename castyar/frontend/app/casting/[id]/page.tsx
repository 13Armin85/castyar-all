import { PublicCall } from "@/components/public/site-pages";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <PublicCall id={(await params).id} />;
}
