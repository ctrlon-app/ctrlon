import type { MetadataRoute } from "next";

const BASE_URL = "https://ctrlon.app";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${BASE_URL}/`, changeFrequency: "monthly", priority: 1 },
    { url: `${BASE_URL}/konzept`, changeFrequency: "monthly", priority: 0.8 },
    {
      url: `${BASE_URL}/funktionen`,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    { url: `${BASE_URL}/beispiel`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${BASE_URL}/kontakt`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${BASE_URL}/impressum`, changeFrequency: "yearly", priority: 0.2 },
    {
      url: `${BASE_URL}/datenschutz`,
      changeFrequency: "yearly",
      priority: 0.2,
    },
  ];
}
