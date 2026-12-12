import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
  return {
    sitemap: new URL(
      "/sitemap.xml",
      process.env.PUBLIC_ORIGIN || "https://185.26.32.132",
    ).href,
    rules: {
      userAgent: "*",
      allow: [
        "/",
        "/talents",
        "/casting",
        "/art-groups",
        "/producers",
        "/academy",
        "/magazine",
        "/membership",
        "/about",
      ],
      disallow: [
        "/api/",
        "/dashboard",
        "/admin",
        "/account",
        "/profile",
        "/skills",
        "/jobs",
        "/my-jobs",
        "/groups",
        "/projects",
        "/calls",
        "/plans",
        "/history",
        "/notifications",
        "/saved",
        "/login",
        "/search",
      ],
    },
  };
}
