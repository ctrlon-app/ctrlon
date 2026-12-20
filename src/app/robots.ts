import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/app/", "/api/"],
    },
    sitemap: "https://www.ctrlon.app/sitemap.xml",
    host: "https://www.ctrlon.app",
  };
}
