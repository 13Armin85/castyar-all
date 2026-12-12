import { AdminConsole } from "@/components/admin-console";

export const metadata = {
  title: "مدیریت سامانه",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <AdminConsole />;
}
