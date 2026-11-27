import type { Estimate } from "./estimate";

/**
 * OFFLINE DEMO ESTIMATOR. Not a real forecast.
 * Used only when no AI backend is configured, so the UI is fully usable while developing.
 * It applies crude base rates by wording. The UI shows a clear warning whenever this is used.
 */
const RULES: Array<{ re: RegExp; p: number; why: string }> = [
  { re: /\b(alien|ufo|zombie|time travel|extinct|world war ?(3|iii)|apocalypse|nuclear war)\b/i, p: 0.02, why: "Extraordinary claim: very low base rate." },
  { re: /\b(retire|resign|step down|quit|fired|impeach)/i, p: 0.1, why: "Sudden departures are rare in any given window." },
  { re: /\b(reach|hit|above|exceed|surpass|over|break|record)\b.*\$?\d/i, p: 0.3, why: "Hitting a specific numeric threshold is usually less likely than not." },
  { re: /\b(win|beat|champion|title|elected|election|nominee)\b/i, p: 0.35, why: "Many competitors share the outcome; any single one is an underdog on average." },
  { re: /\b(release|launch|announce|ship)\b/i, p: 0.4, why: "Scheduled launches slip often." },
  { re: /\b(rain|snow|storm|hurricane|heat ?wave)\b/i, p: 0.4, why: "Weather events: roughly climatological odds." },
];

export function fallbackEstimate(query: string): Estimate {
  const hit = RULES.find((r) => r.re.test(query));
  const p = hit?.p ?? 0.3;
  return {
    source: "fallback",
    question: query.trim().replace(/\?*$/, "?"),
    resolution_criteria: "Offline demo mode: no resolution source.",
    resolves_by: null,
    probability: p,
    confidence: "low",
    spread: null,
    forecasts: [],
    reasoning: [hit?.why ?? "No signal available offline; using a generic prior that most specific events don't happen."],
    key_factors: [],
    sources: [],
    model: null,
  };
}
