import { describe, expect, it } from "vitest";
import { fetchEvidence, formatEvidence, parseNewsRss, parseWikiSearch } from "./retrieve";

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title>Bitcoin hits $100k &amp; keeps climbing - Reuters</title><link>https://news.example/a</link>
<pubDate>Wed, 26 Nov 2026 10:00:00 GMT</pubDate><source url="https://reuters.com">Reuters</source></item>
<item><title><![CDATA[Analysts see BTC at 150k]]></title><link>https://news.example/b</link><pubDate>garbage</pubDate></item>
</channel></rss>`;

describe("retrieve", () => {
  it("parses Google News RSS, decoding entities and dates", () => {
    const r = parseNewsRss(RSS);
    expect(r).toHaveLength(2);
    expect(r[0].title).toBe("Bitcoin hits $100k & keeps climbing - Reuters");
    expect(r[0].date).toBe("2026-11-26");
    expect(r[0].publisher).toBe("Reuters");
    expect(r[1].title).toBe("Analysts see BTC at 150k");
    expect(r[1].date).toBeUndefined();
  });

  it("parses Wikipedia search results", () => {
    const r = parseWikiSearch({ query: { search: [{ title: "Bitcoin price", snippet: "a <span>cool</span> page" }] } });
    expect(r[0].url).toBe("https://en.wikipedia.org/wiki/Bitcoin_price");
    expect(r[0].snippet).toBe("a cool page");
    expect(parseWikiSearch(null)).toEqual([]);
  });

  it("fetchEvidence merges sources, dedupes, and survives failures", async () => {
    const fake = (async (url: string) => {
      if (String(url).includes("news.google.com")) return new Response(RSS);
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const ev = await fetchEvidence(["bitcoin 150k", "bitcoin price"], fake);
    expect(ev.map((e) => e.url)).toEqual(["https://news.example/a", "https://news.example/b"]);
    expect(formatEvidence(ev)).toContain("[1] NEWS 2026-11-26");
    expect(formatEvidence([])).toContain("No live evidence");
  });
});
