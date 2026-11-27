/**
 * Forecast aggregation. Pure TypeScript, no imports, so it runs in Deno (edge function)
 * and in Vitest.
 *
 * Method (standard in the forecasting literature):
 *  1. Clamp each independent forecast to [1%, 99%] (LLMs love saying 0% / 100%).
 *  2. With >= 5 forecasts, trim the single highest and lowest (robust to one wild sample).
 *  3. Average in log-odds space (a geometric-style mean that treats 5%->10% like 50%->67%).
 *  4. If the forecasters disagree, shrink toward 50%: disagreement means we know less,
 *     and shrinking minimises expected Brier loss under uncertainty.
 *  5. Clamp the final answer to [2%, 98%].
 */

export type Confidence = "low" | "medium" | "high";

export interface Aggregate {
  probability: number;
  spread: number; // std-dev of the (clamped) individual forecasts, in probability units
  confidence: Confidence;
  used: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const logit = (p: number) => Math.log(p / (1 - p));
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export function aggregate(forecasts: number[]): Aggregate {
  const valid = forecasts.filter((p) => Number.isFinite(p)).map((p) => clamp(p, 0.01, 0.99));
  if (valid.length === 0) {
    return { probability: 0.5, spread: 0.5, confidence: "low", used: 0 };
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const trimmed = sorted.length >= 5 ? sorted.slice(1, -1) : sorted;

  const meanLogit = trimmed.reduce((s, p) => s + logit(p), 0) / trimmed.length;

  const mean = valid.reduce((s, p) => s + p, 0) / valid.length;
  const spread = Math.sqrt(valid.reduce((s, p) => s + (p - mean) ** 2, 0) / valid.length);

  // Disagreement shrink: up to 30% pull toward 50% in log-odds space.
  const shrink = 1 - Math.min(0.3, spread);
  const probability = clamp(sigmoid(meanLogit * shrink), 0.02, 0.98);

  // A single forecast is never "high" confidence.
  const confidence: Confidence =
    valid.length < 3 ? "low" : spread < 0.07 ? "high" : spread < 0.15 ? "medium" : "low";

  return { probability, spread, confidence, used: valid.length };
}
