export interface KnowledgeItem {
  id: string;
  user_id: string;
  kind: "document" | "note" | "source" | "memory";
  title: string;
  content: string;
  source_url: string | null;
  tags: string[] | null;
  mission_id: string | null;
  metadata_json: Record<string, unknown> | null;
  version: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeSearchResult {
  id: string;
  title: string;
  kind: string;
  score: number;
  snippet: string;
  source_url: string | null;
}

const STOP_WORDS = new Set([
  "der",
  "die",
  "das",
  "den",
  "dem",
  "des",
  "und",
  "oder",
  "aber",
  "mit",
  "für",
  "von",
  "auf",
  "aus",
  "bei",
  "nach",
  "über",
  "unter",
  "eine",
  "einen",
  "einem",
  "einer",
  "eines",
  "ist",
  "sind",
  "war",
  "werden",
  "wird",
  "nicht",
  "auch",
  "als",
  "wie",
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
]);

export function tokenizeQuery(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9äöüß]+/i)
        .map((token) => token.trim())
        .filter((token) => token.length >= 3 && !STOP_WORDS.has(token))
    )
  );
}

function makeSnippet(content: string, queryTokens: string[], maxChars: number): string {
  const normalized = content.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) return normalized;

  const lower = normalized.toLowerCase();
  let index = -1;
  for (const token of queryTokens) {
    const found = lower.indexOf(token);
    if (found >= 0 && (index === -1 || found < index)) index = found;
  }

  if (index === -1) {
    return `${normalized.slice(0, maxChars - 1)}…`;
  }

  const start = Math.max(0, index - Math.floor(maxChars / 3));
  const end = Math.min(normalized.length, start + maxChars);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < normalized.length ? "…" : "";
  return `${prefix}${normalized.slice(start, end)}${suffix}`;
}

export function scoreKnowledgeItem(
  item: KnowledgeItem,
  queryTokens: string[]
): { score: number; matched: string[] } {
  if (!item.is_active) return { score: 0, matched: [] };

  const title = item.title.toLowerCase();
  const content = item.content.toLowerCase();
  const tags = (item.tags ?? []).map((tag) => tag.toLowerCase());
  const matched: string[] = [];
  let score = 0;

  for (const token of queryTokens) {
    let hit = false;
    if (title.includes(token)) {
      score += 3;
      hit = true;
    }
    if (tags.some((tag) => tag.includes(token))) {
      score += 2.5;
      hit = true;
    }
    if (content.includes(token)) {
      score += 1;
      hit = true;
    }
    if (hit) matched.push(token);
  }

  if (item.kind === "source" && item.source_url) score += 0.25;
  return { score, matched };
}

export function searchKnowledge(
  items: KnowledgeItem[],
  query: string,
  options: { limit?: number; maxSnippetChars?: number } = {}
): KnowledgeSearchResult[] {
  const queryTokens = tokenizeQuery(query);
  const limit = options.limit ?? 5;
  const maxSnippetChars = options.maxSnippetChars ?? 500;

  if (queryTokens.length === 0) return [];

  return items
    .map((item) => {
      const { score, matched } = scoreKnowledgeItem(item, queryTokens);
      return { item, score, matched };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => ({
      id: entry.item.id,
      title: entry.item.title,
      kind: entry.item.kind,
      score: entry.score,
      snippet: makeSnippet(entry.item.content, entry.matched, maxSnippetChars),
      source_url: entry.item.source_url,
    }));
}

export function buildKnowledgeContext(
  results: KnowledgeSearchResult[],
  maxChars: number = 4000
): string {
  const parts = results.map(
    (result, index) =>
      `[Quelle ${index + 1}: ${result.title}${result.source_url ? ` (${result.source_url})` : ""}]\n${result.snippet}`
  );
  const joined = parts.join("\n\n");
  return joined.length > maxChars ? `${joined.slice(0, maxChars - 1)}…` : joined;
}
