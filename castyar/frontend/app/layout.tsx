import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AppProvider } from "@/components/app-provider";
import { AppShell } from "@/components/app-shell";
import { backendURL } from "@/lib/server";
import type { Me } from "@/lib/types";
import "../base.css";
import "../panel.css";
import "../specialties.css";
import "../integration.css";
import "../identities.css";
import "../opportunities.css";
import "../selects.css";
import "../projects.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { default: "کست‌یار | پنل کاربری", template: "%s | کست‌یار" },
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let initialMe: Me | null = null;
  const token = (await cookies()).get("castyar_session");
  if (token) {
    try {
      const response = await fetch(new URL("/api/v1/me", backendURL()), {
        headers: { cookie: `castyar_session=${token.value}` },
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
      });
      if (response.ok) initialMe = (await response.json()) as Me;
    } catch {
      /* The React connection screen handles an unavailable backend. */
    }
  }
  return (
    <html
      lang="fa"
      dir="rtl"
      data-theme={initialMe?.preferences.theme || "light"}
      suppressHydrationWarning
    >
      <head>
        <link
          rel="preload"
          href="/fonts/KalamehWebFaNum-Regular.woff"
          as="font"
          type="font/woff"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/KalamehWebFaNum-Bold.woff"
          as="font"
          type="font/woff"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <AppProvider initialMe={initialMe}>
          <AppShell>{children}</AppShell>
        </AppProvider>
      </body>
    </html>
  );
}
