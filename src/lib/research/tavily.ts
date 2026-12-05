import { z } from "zod";

const TAVILY_SEARCH_URL = "https://api.tavily.com/search";

const searchResponseSchema = z.object({
  results: z.array(z.object({
    title: z.string().optional().default("Ohne Titel"),
    url: z.string().url(),
    content: z.string().optional().default(""),
    score: z.number().optional(),
    published_date: z.string().optional(),
  })).default([]),
  usage: z.object({ credits: z.number().int().nonnegative() }).optional(),
});

export class ResearchProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = "ResearchProviderError";
  }
}

export async function searchTavily(query: string) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    throw new ResearchProviderError("Der Tavily-Zugang ist noch nicht konfiguriert.", 503, "research_provider_not_configured");
  }

  const response = await fetch(TAVILY_SEARCH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query,
      search_depth: "basic",
      topic: "general",
      max_results: 5,
      chunks_per_source: 2,
      include_answer: false,
      include_raw_content: false,
      include_images: false,
      include_usage: true,
      safe_search: true,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const status = response.status === 401 ? 503 : response.status === 432 || response.status === 433 ? 429 : 502;
    const code = response.status === 401
      ? "research_provider_auth_failed"
      : response.status === 432 || response.status === 433
        ? "research_provider_limit_reached"
        : response.status === 429
          ? "research_provider_rate_limited"
          : "research_provider_request_failed";
    const message = response.status === 401
      ? "Der Tavily-API-Schlüssel wurde nicht akzeptiert."
      : response.status === 432 || response.status === 433
        ? "Das Tavily-Nutzungslimit wurde erreicht. CTRLON startet keine kostenpflichtige Ausweichroute."
        : response.status === 429
          ? "Tavily begrenzt die aktuelle Anfragerate. Bitte später erneut versuchen."
          : "Die Rechercheanfrage ist beim Anbieter fehlgeschlagen.";
    throw new ResearchProviderError(message, status, code);
  }

  const parsed = searchResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ResearchProviderError("Tavily hat eine unerwartete Antwort geliefert.", 502, "invalid_research_response");
  }

  return {
    provider: "tavily" as const,
    query,
    creditsUsed: parsed.data.usage?.credits ?? 1,
    results: parsed.data.results.map((result) => ({
      title: result.title.slice(0, 300),
      url: result.url,
      excerpt: result.content.slice(0, 1800),
      score: result.score ?? null,
      publishedAt: result.published_date ?? null,
      sourceContentIsUnverified: true,
    })),
  };
}
