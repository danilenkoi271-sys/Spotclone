/**
 * Free, keyless evidence retrieval: Google News RSS + Wikipedia search.
 * (Gemini's built-in Google Search grounding is paid-only, so we fetch the evidence ourselves
 * and hand it to the model.) No imports, so it runs in Deno and in Vitest.
 */

export interface Evidence {
  kind: "news" | "wiki";
  title: string;
  url: string;
  date?: string;
  publisher?: string;
  snippet?: string;
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();

const tag = (block: string, name: string) => {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : undefined;
};

export function parseNewsRss(xml: string, limit = 8): Evidence[] {
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  const out: Evidence[] = [];
  for (const it of items) {
    const title = tag(it, "title");
    const url = tag(it, "link");
    if (!title || !url) continue;
    const pub = tag(it, "pubDate");
    const date = pub && !Number.isNaN(Date.parse(pub)) ? new Date(pub).toISOString().slice(0, 10) : undefined;
    out.push({ kind: "news", title, url, date, publisher: tag(it, "source") });
    if (out.length >= limit) break;
  }
  return out;
}

export function parseWikiSearch(data: unknown, limit = 3): Evidence[] {
  // deno-lint-ignore no-explicit-any
  const rows = (data as any)?.query?.search;
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, limit).map((r: { title: string; snippet?: string }) => ({
    kind: "wiki" as const,
    title: r.title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
    snippet: decode(r.snippet ?? ""),
  }));
}

async function safeFetch(url: string, fetchFn: typeof fetch): Promise<Response | null> {
  try {
    const res = await fetchFn(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; OddsBot/1.0)" },
      signal: AbortSignal.timeout(7000),
    });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

/** Fetch evidence for up to 3 search queries, deduped by URL. Never throws. */
export async function fetchEvidence(queries: string[], fetchFn: typeof fetch = fetch): Promise<Evidence[]> {
  const qs = queries.map((q) => q.trim()).filter(Boolean).slice(0, 3);
  const jobs: Array<Promise<Evidence[]>> = [];
  qs.forEach((q, i) => {
    jobs.push(
      (async () => {
        const res = await safeFetch(
          `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`,
          fetchFn,
        );
        return res ? parseNewsRss(await res.text(), i === 0 ? 8 : 5) : [];
      })(),
    );
  });
  if (qs[0]) {
    jobs.push(
      (async () => {
        const res = await safeFetch(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(qs[0])}&format=json&srlimit=3&origin=*`,
          fetchFn,
        );
        return res ? parseWikiSearch(await res.json().catch(() => null)) : [];
      })(),
    );
  }
  const seen = new Set<string>();
  return (await Promise.all(jobs)).flat().filter((e) => !seen.has(e.url) && seen.add(e.url)).slice(0, 18);
}

export function formatEvidence(items: Evidence[]): string {
  if (items.length === 0) return "(No live evidence could be retrieved. Rely on base rates and say so in your reasoning.)";
  return items
    .map((e, i) =>
      e.kind === "news"
        ? `[${i + 1}] NEWS ${e.date ?? ""} – ${e.title}${e.publisher ? ` (${e.publisher})` : ""}`
        : `[${i + 1}] WIKIPEDIA – ${e.title}: ${e.snippet ?? ""}`,
    )
    .join("\n");
}
