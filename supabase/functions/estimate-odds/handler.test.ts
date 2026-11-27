import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RSS = `<rss><channel><item><title>Bitcoin tops $100k</title><link>https://n.example/1</link>
<pubDate>Wed, 26 Nov 2026 10:00:00 GMT</pubDate></item></channel></rss>`;

function geminiReply(obj: unknown) {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }));
}

/** Mock the three outbound services the function talks to. */
function mockNetwork(opts: { resolver?: unknown; forecasts?: number[]; geminiStatus?: number } = {}) {
  const probs = [...(opts.forecasts ?? [0.3, 0.35, 0.25])];
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    calls.push(u);
    if (u.includes("news.google.com")) return new Response(RSS);
    if (u.includes("wikipedia.org")) return new Response(JSON.stringify({ query: { search: [] } }));
    if (u.includes("generativelanguage.googleapis.com")) {
      if (opts.geminiStatus) return new Response("quota", { status: opts.geminiStatus });
      expect((init!.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
      const prompt = JSON.parse(String(init!.body)).contents[0].parts[0].text as string;
      if (prompt.includes("User's bet idea")) {
        return geminiReply(opts.resolver ?? {
          ok: true, question: "Will BTC close above $150k by 2026-12-31?", resolution_criteria: "CoinMarketCap close.",
          resolves_by: "2026-12-31", search_queries: ["bitcoin price", "bitcoin 150k"],
        });
      }
      expect(prompt).toContain("Bitcoin tops $100k"); // evidence reached the forecaster
      return geminiReply({ probability: probs.shift() ?? 0.3, reasoning: "because", key_factors: ["a", "b"] });
    }
    throw new Error("unexpected fetch " + u);
  }));
  return calls;
}

const req = (body: unknown) =>
  new Request("http://x/estimate-odds", { method: "POST", body: JSON.stringify(body) });

describe("estimate-odds handler", () => {
  beforeEach(() => {
    vi.stubGlobal("Deno", { env: { get: (k: string) => (k === "GEMINI_API_KEY" ? "test-key" : undefined) } });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.unstubAllGlobals());

  it("returns an aggregated estimate with sources", async () => {
    mockNetwork();
    const { handle } = await import("./index.ts");
    const res = await handle(req({ query: "bitcoin 150k this year" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.source).toBe("ai");
    expect(data.probability).toBeGreaterThan(0.2);
    expect(data.probability).toBeLessThan(0.4);
    expect(data.forecasts).toHaveLength(3);
    expect(data.sources[0].url).toBe("https://n.example/1");
  });

  it("relays a refusal", async () => {
    mockNetwork({ resolver: { ok: false, refusal: "Can't bet on that." } });
    const { handle } = await import("./index.ts");
    const data = await (await handle(req({ query: "will my neighbour die" }))).json();
    expect(data).toEqual({ refused: true, message: "Can't bet on that." });
  });

  it("maps Gemini 429s to a friendly rate-limit error", async () => {
    mockNetwork({ geminiStatus: 429 });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { handle } = await import("./index.ts");
    const p = handle(req({ query: "bitcoin 150k this year" }));
    await vi.advanceTimersByTimeAsync(10_000);
    const res = await p;
    vi.useRealTimers();
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/rate limit/i);
  });

  it("errors clearly when the key is missing", async () => {
    vi.stubGlobal("Deno", { env: { get: () => undefined } });
    const { handle } = await import("./index.ts");
    const res = await handle(req({ query: "bitcoin 150k this year" }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/GEMINI_API_KEY/);
  });
});
