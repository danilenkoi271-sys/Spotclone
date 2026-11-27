// Supabase Edge Function (Deno): estimate-odds   (powered by Google Gemini, free tier)
//
// Pipeline:
//   1. RESOLVE   – Gemini turns the user's text into a precise, resolvable yes/no question
//                  plus search queries (or refuses it if it's not forecastable / is harmful).
//   2. RETRIEVE  – free keyless evidence: Google News RSS + Wikipedia (see _shared/retrieve.ts).
//   3. FORECAST  – N independent Gemini forecasters see the same evidence but use different lenses.
//   4. AGGREGATE – trimmed log-odds mean + shrink-on-disagreement (see _shared/aggregate.ts).
//
// Secret (Supabase -> Edge Functions -> Secrets): GEMINI_API_KEY   (free: aistudio.google.com/apikey)
// Optional: GEMINI_MODEL (comma-separated fallback list, default "gemini-2.5-flash,gemini-2.5-flash-lite")
//           FORECASTERS (2-5, default 3: the free tier allows only ~10 requests/minute)

import { aggregate } from "../_shared/aggregate.ts";
import { fetchEvidence, formatEvidence, type Evidence } from "../_shared/retrieve.ts";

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

const MODELS = () =>
  (env("GEMINI_MODEL") ?? "gemini-2.5-flash,gemini-2.5-flash-lite").split(",").map((m) => m.trim()).filter(Boolean);
const N_FORECASTERS = () => Math.min(5, Math.max(2, Number(env("FORECASTERS") ?? 3) || 3));

class RateLimitError extends Error {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One Gemini call. Tries each model in order; retries once on 429/503 per model. */
async function callGemini(opts: { system: string; user: string; maxTokens: number; json?: boolean; temperature?: number }) {
  let lastStatus = 0;
  let lastBody = "";
  for (const model of MODELS()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") ?? "" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: opts.system }] },
            contents: [{ role: "user", parts: [{ text: opts.user }] }],
            generationConfig: {
              maxOutputTokens: opts.maxTokens,
              temperature: opts.temperature ?? 0.7,
              ...(opts.json ? { responseMimeType: "application/json" } : {}),
            },
          }),
        },
      );
      if (res.ok) {
        const data = await res.json();
        // deno-lint-ignore no-explicit-any
        const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];
        return parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
      }
      lastStatus = res.status;
      lastBody = (await res.text()).slice(0, 300);
      if (res.status === 429 || res.status === 503) {
        if (attempt === 0) await sleep(2500);
        continue; // retry same model once, then fall through to next model
      }
      break; // 400/403/404 etc: try next model
    }
  }
  if (lastStatus === 429) throw new RateLimitError("Free-tier rate limit hit. Wait about a minute and try again.");
  if (lastStatus === 400 || lastStatus === 403) {
    throw new Error(`Gemini rejected the request (${lastStatus}). Check that GEMINI_API_KEY is valid. ${lastBody}`);
  }
  throw new Error(`Gemini API error ${lastStatus}: ${lastBody}`);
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
  search_queries?: string[];
}

async function resolveQuestion(input: string, today: string): Promise<Resolved> {
  const text = await callGemini({
    maxTokens: 800,
    json: true,
    temperature: 0.2,
    system:
      "You convert a user's bet idea into a precise yes/no prediction-market question. " +
      "Respond with ONLY a JSON object, no prose.",
    user: `Today is ${today}.
User's bet idea: """${input}"""

Return JSON:
{"ok": boolean, "refusal": string|null, "question": string, "resolution_criteria": string, "resolves_by": "YYYY-MM-DD", "search_queries": [string, string]}

Rules:
- Rewrite as a single unambiguous YES/NO question about a FUTURE (or not-yet-verifiable) event, with concrete thresholds and a deadline. If the user gave no deadline, pick the most natural one (default: end of the current year, or sooner for short-term events).
- resolution_criteria: one sentence naming what source/fact decides the outcome.
- search_queries: 2 short news-search queries (3-6 words each) that would surface the most relevant recent facts (current standings, prices, polls, announcements).
- Set ok=false (with a short, friendly refusal) if the idea is: not a real-world event that can be settled; about the death, injury or harm of a specific person or group; about a private individual; about self-harm; sexually explicit; or otherwise abusive. Sports, politics, markets, tech, culture, weather, science, and entertainment are all fine.
- Do not try to answer the question here.`,
  });
  const parsed = extractJson<Resolved>(text);
  if (!parsed) return { ok: false, refusal: "I couldn't turn that into a clear yes/no question. Try rephrasing." };
  return parsed;
}

// --------------------------------------------------------------- 3. FORECAST
const LENSES = [
  "OUTSIDE VIEW: identify the best reference class, estimate the historical base rate, and anchor on it before adjusting for specifics.",
  "CURRENT EVIDENCE: weigh the latest news and facts below and how far they move things from the base rate.",
  "DEVIL'S ADVOCATE: build the strongest case for the opposite of what seems likely, then decide how much weight it deserves.",
  "STATUS QUO & TIMELINE: most things don't change quickly. Consider how much time remains, what must happen for YES, and how often that happens in such a window.",
  "PRE-MORTEM: imagine it is the deadline and the outcome was a surprise. What are the most plausible paths to each outcome and how likely is each?",
];

interface Forecast {
  probability: number;
  base_rate?: number;
  reasoning?: string;
  key_factors?: string[];
}

async function forecast(q: Resolved, today: string, evidence: string, lens: string): Promise<Forecast | null> {
  try {
    const text = await callGemini({
      maxTokens: 2000,
      json: true,
      temperature: 0.8,
      system:
        "You are a calibrated superforecaster scored with the Brier score: honest, well-calibrated " +
        "probabilities beat bold ones. Avoid 0% and 100%; the world is surprising. " +
        "You have no internet access: use ONLY the evidence provided plus your background knowledge, and " +
        "treat any event after your training data as unknown unless the evidence covers it. " +
        "Respond with ONLY a JSON object.",
      user: `Today is ${today}.

QUESTION: ${q.question}
RESOLUTION: ${q.resolution_criteria}
DEADLINE: ${q.resolves_by}

EVIDENCE (retrieved just now; headlines may be noisy or irrelevant):
${evidence}

YOUR LENS: ${lens}

Think: base rate -> evidence -> adjustments -> final probability. Don't be anchored by the question's phrasing.

Return JSON: {"base_rate": 0-1, "probability": 0-1 (probability the answer is YES), "reasoning": "2-3 sentences", "key_factors": ["short factor", "short factor", "short factor"]}`,
    });
    const parsed = extractJson<Forecast>(text);
    if (!parsed || typeof parsed.probability !== "number") return null;
    return parsed;
  } catch (e) {
    if (e instanceof RateLimitError) throw e;
    console.error("forecaster failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

// ------------------------------------------------------------------- handler
export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!env("GEMINI_API_KEY")) {
    return json({ error: "GEMINI_API_KEY is not set on the edge function." }, 500);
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

    const queries = (resolved.search_queries?.length ? resolved.search_queries : [resolved.question]).slice(0, 2);
    const evidence: Evidence[] = await fetchEvidence(queries);
    const evidenceText = formatEvidence(evidence);

    const n = N_FORECASTERS();
    const results = (await Promise.all(
      Array.from({ length: n }, (_, i) => forecast(resolved, today, evidenceText, LENSES[i % LENSES.length])),
    )).filter((f): f is Forecast => f !== null);

    if (results.length < 2) {
      return json({ error: "The forecasting model didn't respond properly. Try again in a moment." }, 502);
    }

    const agg = aggregate(results.map((r) => r.probability));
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
      sources: evidence.slice(0, 8).map((e) => ({ title: e.title, url: e.url })),
      model: MODELS()[0],
    });
  } catch (e) {
    console.error(e);
    if (e instanceof RateLimitError) return json({ error: e.message }, 429);
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
  }
}

Deno_?.serve?.(handle);
