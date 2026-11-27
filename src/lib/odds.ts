/**
 * Odds + money math. All money is integer cents to avoid float drift.
 *
 * House edge model: a bet's expected return is (1 - HOUSE_EDGE) of the stake.
 *   multiplier(side) = (1 - HOUSE_EDGE) / P(side)
 * so with a 35% edge a perfectly-calibrated player gets back 65 cents per $1
 * wagered on average. Multipliers are floored to 2 decimals (in the house's favour).
 */

export const HOUSE_EDGE = 0.35;
export const STARTING_BALANCE_CENTS = 1000; // fake $10, resets on every refresh
export const MIN_PROB = 0.02;
export const MAX_PROB = 0.98;
export const MIN_BET_CENTS = 10; // $0.10

export type Side = "yes" | "no";

export function clampProb(p: number): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.min(MAX_PROB, Math.max(MIN_PROB, p));
}

export function multipliers(pYes: number, edge = HOUSE_EDGE): Record<Side, number> {
  const p = clampProb(pYes);
  const floor2 = (x: number) => Math.floor(x * 100 + 1e-9) / 100;
  return {
    yes: floor2((1 - edge) / p),
    no: floor2((1 - edge) / (1 - p)),
  };
}

/** Total returned to the player (stake included) if the bet wins. */
export function payoutCents(stakeCents: number, multiplier: number): number {
  return Math.floor(stakeCents * multiplier + 1e-9);
}

/** Parse a user-typed dollar amount ("2", "2.5", "$2.50") into cents, or null if invalid. */
export function parseDollarsToCents(input: string): number | null {
  const cleaned = input.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const cents = Math.round(parseFloat(cleaned) * 100);
  return Number.isFinite(cents) ? cents : null;
}

export function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function formatMultiplier(m: number): string {
  return `${m.toFixed(2)}x`;
}
