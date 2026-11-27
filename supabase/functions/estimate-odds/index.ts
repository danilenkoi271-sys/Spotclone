// Supabase Edge Function (Deno): estimate-odds
//
// Pipeline:
//   1. RESOLVE   – turn the user's free text into a precise, resolvable yes/no question
//                  (or refuse it if it is not a forecastable event / is harmful).
//   2. FORECAST  – N independent forecasters, each with live web search and a different
//                  analytical lens (base rates, current news, devil's advocate, status quo, timeline).
//   3. AGGREGATE – trimmed log-odds mean + shrink-on-disagreement (see _shared/aggregate.ts).
//
// Secrets (Supabase -> Edge Functions -> Secrets): ANTHROPIC_API_KEY
// Optional: ANTHROPIC_MODEL (default claude-sonnet-5-5), FORECASTERS (3-7, default 5)

import { aggregate } from "../_shared/aggregate.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
const Deno_: any = (globalThis as any).Deno;
const env = (k: string) => Deno_?.env?.get?.(k) as string | undefined;

const MODEL = () => env("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5";
const N_FORECASTERS = () => Math.min(7, Math.max(3, Number(env("FORECASTERS") ?? 5) || 5));

interface Source { title: string; url: string }

async function callClaude(opts: {
  system: string;
  user: string;
  maxTokens: number;
  search?: boolean;
}): Promise<{ text: string; sources: Source[] }> {
  const body: Record<string, unknown> = {
    model: MODEL(),
    max_tokens: opts.maxTokens,
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
  };
  if (opts.search) {
    body.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 4 }];
  }
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env("ANTHROPIC_API_KEY") ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const data = await res.json();
  let text = "";
  const sources: Source[] = [];
  for (const block of data.content ?? []) {
    if (block.type === "text") text += block.text;
    if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
      for (const r of block.content) if (r.url) sources.push({ title: r.title ?? r.url, url: r.url });
    }
  }
  return { text, sources };
}

/** Pull the last {...} JSON object out of a model response. */
function extractJson<T>(text: string): T | null {
  const end = text.lastIndexOf("}");
  if (end === -1) return null;
  for (let start = text.indexOf("{"); start !== -1 && start < end; start = text.indexOf("{", start + 1)) {
    try {
      return JSON.parse(text.slice(start, end + 1)) as T;
    } catch { /* try next "{" */ }
  }
  return null;
}

// ---------------------------------------------------------------- 1. RESOLVE
interface Resolved {
  ok: boolean;
  refusal?: string;
  question?: string;
  resolution_criteria?: string;
  resolves_by?: string;
}

async function resolveQuestion(input: string, today: string): Promise<Resolved> {
  const { text } = await callClaude({
    maxTokens: 500,
    system:
      "You convert a user's bet idea into a precise yes/no prediction-market question. " +
      "Respond with ONLY a JSON object, no prose.",
    user: `Today is ${today}.
User's bet idea: """${input}"""

Return JSON:
{"ok": boolean, "refusal": string|null, "question": string, "resolution_criteria": string, "resolves_by": "YYYY-MM-DD"}

Rules:
- Rewrite as a single unambiguous YES/NO question about a FUTURE (or not-yet-verifiable) event, with concrete thresholds and a deadline. If the user gave no deadline, pick the most natural one (default: end of the current year, or sooner for short-term events).
- resolution_criteria: one sentence naming what source/fact decides the outcome.
- Set ok=false (with a short, friendly refusal) if the idea is: not a real-world event that can be settled; about the death, injury or harm of a specific person or group; about a private individual; about self-harm; sexually explicit; or otherwise abusive. Sports, politics, markets, tech, culture, weather, science, and entertainment are all fine.
- Do not try to answer the question here.`,
  });
  const parsed = extractJson<Resolved>(text);
  if (!parsed) return { ok: false, refusal: "I couldn't turn that into a clear yes/no question. Try rephrasing." };
  return parsed;
}

// --------------------------------------------------------------- 2. FORECAST
const LENSES = [
  "OUTSIDE VIEW: identify the best reference class, find the historical base rate, and anchor on it before adjusting for specifics.",
  "CURRENT EVIDENCE: search for the latest news, data, polls, odds and expert statements and weigh how they move things from the base rate.",
  "DEVIL'S ADVOCATE: build the strongest case for the opposite of what seems likely, then decide how much weight it deserves.",
  "STATUS QUO & TIMELINE: most things don't change quickly. Consider how much time remains, what must happen for YES, and how often such things happen in that window.",
  "MARKET CHECK: look for existing prediction-market prices (Polymarket, Metaculus, Kalshi, bookmakers) or analyst consensus on this or similar questions, and sanity-check them.",
  "PRE-MORTEM: imagine it is the deadline and the outcome was a surprise. What are the most plausible paths to each outcome, and how likely is each?",
  "TREND EXTRAPOLATION: look at the recent trajectory of the relevant quantity or situation and extrapolate with appropriate uncertainty.",
];

interface Forecast {
  probability: number;
  base_rate?: number;
  reasoning?: string;
  key_factors?: string[];
  sources: Source[];
}

async function forecast(q: Resolved, today: string, lens: string): Promise<Forecast | null> {
  try {
    const { text, sources } = await callClaude({
      maxTokens: 1500,
      search: true,
      system:
        "You are a calibrated superforecaster. You are scored with the Brier score, so honest, " +
        "well-calibrated probabilities beat bold ones. Avoid 0% and 100%; remember the world is surprising. " +
        "Use web search to find current facts. Finish with ONLY a JSON object.",
      user: `Today is ${today}.

QUESTION: ${q.question}
RESOLUTION: ${q.resolution_criteria}
DEADLINE: ${q.resolves_by}

YOUR LENS: ${lens}

Think step by step: base rate -> current evidence -> adjustments -> final probability. Don't be anchored by how the question is phrased.

Final answer, as JSON on the last line:
{"base_rate": 0-1, "probability": 0-1 (probability the answer is YES), "reasoning": "2-3 sentences", "key_factors": ["short factor", "short factor", "short factor"]}`,
    });
    const parsed = extractJson<Omit<Forecast, "sources">>(text);
    if (!parsed || typeof parsed.probability !== "number") return null;
    return { ...parsed, sources };
  } catch (e) {
    console.error("forecaster failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

// ------------------------------------------------------------------- handler
Deno_?.serve?.(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!env("ANTHROPIC_API_KEY")) {
    return json({ error: "ANTHROPIC_API_KEY is not set on the edge function." }, 500);
  }

  let input = "";
  try {
    input = String((await req.json()).query ?? "").trim();
  } catch { /* fallthrough */ }
  if (input.length < 5) return json({ error: "Type a bit more about what you want to bet on." }, 400);
  if (input.length > 300) return json({ error: "Keep it under 300 characters." }, 400);

  const today = new Date().toISOString().slice(0, 10);

  try {
    const resolved = await resolveQuestion(input, today);
    if (!resolved.ok || !resolved.question) {
      return json({ refused: true, message: resolved.refusal ?? "That can't be turned into a bet." });
    }

    const n = N_FORECASTERS();
    const results = (await Promise.all(
      Array.from({ length: n }, (_, i) => forecast(resolved, today, LENSES[i % LENSES.length])),
    )).filter((f): f is Forecast => f !== null);

    if (results.length < 2) {
      return json({ error: "The forecasting models didn't respond. Try again in a moment." }, 502);
    }

    const agg = aggregate(results.map((r) => r.probability));

    // Merge sources (dedupe by URL) and key factors.
    const seen = new Set<string>();
    const sources = results.flatMap((r) => r.sources).filter((s) => !seen.has(s.url) && seen.add(s.url)).slice(0, 8);
    const factors = [...new Set(results.flatMap((r) => r.key_factors ?? []))].slice(0, 5);

    return json({
      source: "ai",
      question: resolved.question,
      resolution_criteria: resolved.resolution_criteria,
      resolves_by: resolved.resolves_by,
      probability: agg.probability,
      confidence: agg.confidence,
      spread: agg.spread,
      forecasts: results.map((r) => Math.round(r.probability * 1000) / 1000),
      reasoning: results.map((r) => r.reasoning).filter(Boolean).slice(0, 2),
      key_factors: factors,
      sources,
      model: MODEL(),
    });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
  }
});
