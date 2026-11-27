import { fallbackEstimate } from "./fallback";

export interface Estimate {
  source: "ai" | "fallback";
  question: string;
  resolution_criteria: string;
  resolves_by: string | null;
  /** Fair probability of YES, before the house edge. */
  probability: number;
  confidence: "low" | "medium" | "high";
  spread: number | null;
  forecasts: number[];
  reasoning: string[];
  key_factors: string[];
  sources: Array<{ title: string; url: string }>;
  model: string | null;
}

export class RefusedError extends Error {}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const aiConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

export async function estimateOdds(query: string): Promise<Estimate> {
  if (!aiConfigured) {
    await new Promise((r) => setTimeout(r, 700));
    return fallbackEstimate(query);
  }

  const res = await fetch(`${SUPABASE_URL}/functions/v1/estimate-odds`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY!,
      Authorization: `Bearer ${SUPABASE_KEY}`,
    },
    body: JSON.stringify({ query }),
  });

  const data = await res.json().catch(() => ({}));
  if (data?.refused) throw new RefusedError(data.message ?? "That can't be turned into a bet.");
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as Estimate;
}
