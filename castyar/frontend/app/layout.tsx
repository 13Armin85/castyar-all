import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { AppProvider } from "@/components/app-provider";
import { SiteOrPanel } from "@/components/site-or-panel";
import { isPublicPath } from "@/lib/public-site";
import { getSiteConfig } from "@/lib/public-site-server";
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
import "../public-site-reference.css";
import "../public-site-overrides.css";
import "../public-site-parity.css";
import "../membership-emblem.css";
import "../mobile.css";
import "../admin.css";
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  metadataBase: new URL(process.env.PUBLIC_ORIGIN || "https://185.26.32.132"),
  title: {
    default: "کست‌یار | جایی که استعدادها دیده می‌شوند",
    template: "%s | کست‌یار",
  },
  description:
    "کست‌یار؛ پلتفرم معرفی هنرمندان، فراخوان‌های بازیگری و گروه‌های هنری سینما و تئاتر",
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let initialMe: Me | null = null;
  const publicPage = isPublicPath(
    (await headers()).get("x-castyar-pathname") || "/",
  );
  let siteConfig = null;
  if (publicPage) {
    try {
      siteConfig = await getSiteConfig();
    } catch {
      /* Public pages render their server connection state. */
    }
  }
  const token = (await cookies()).get("castyar_session");
  const activeProfile = (await cookies()).get("castyar_active_profile")?.value;
  const initialTheme =
    (await cookies()).get("castyar_site_theme")?.value === "dark"
      ? "dark"
      : "light";
  if (token) {
    try {
      const response = await fetch(new URL("/api/v1/me", backendURL()), {
        headers: { cookie: `castyar_session=${token.value}${activeProfile && /^\d{1,18}$/.test(activeProfile) ? `; castyar_active_profile=${activeProfile}` : ""}` },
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
      data-theme={initialMe?.preferences.theme || initialTheme}
      data-site={publicPage ? "public" : "panel"}
      data-design={publicPage ? "minimal" : undefined}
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
        <AppProvider initialMe={initialMe} initialTheme={initialTheme}>
          <SiteOrPanel config={siteConfig}>{children}</SiteOrPanel>
        </AppProvider>
      </body>
    </html>
  );
}
