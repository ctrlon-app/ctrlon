import type { MetadataRoute } from "next";

const baseUrl = "https://www.ctrlon.app";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    { path: "", priority: 1, changeFrequency: "weekly" as const },
    { path: "/anmelden", priority: 0.6, changeFrequency: "monthly" as const },
    { path: "/impressum", priority: 0.2, changeFrequency: "yearly" as const },
    { path: "/datenschutz", priority: 0.2, changeFrequency: "yearly" as const },
  ];

  return routes.map(({ path, priority, changeFrequency }) => ({
    url: \`\${baseUrl}\${path}\`,
    lastModified: new Date(),
    changeFrequency,
    priority,
  }));
}
