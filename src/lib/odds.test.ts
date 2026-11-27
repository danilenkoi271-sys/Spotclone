import { describe, expect, it } from "vitest";
import { clampProb, multipliers, parseDollarsToCents, payoutCents, HOUSE_EDGE } from "./odds";

describe("multipliers", () => {
  it("applies a 35% house edge to a 50/50 event", () => {
    const m = multipliers(0.5);
    expect(m.yes).toBe(1.3);
    expect(m.no).toBe(1.3);
  });

  it("expected return never exceeds 65% of stake", () => {
    for (const p of [0.02, 0.1, 0.25, 0.5, 0.73, 0.9, 0.98]) {
      const m = multipliers(p);
      expect(p * m.yes).toBeLessThanOrEqual(1 - HOUSE_EDGE + 1e-9);
      expect((1 - p) * m.no).toBeLessThanOrEqual(1 - HOUSE_EDGE + 1e-9);
    }
  });

  it("clamps extreme probabilities", () => {
    expect(clampProb(0)).toBe(0.02);
    expect(clampProb(1)).toBe(0.98);
    expect(clampProb(NaN)).toBe(0.5);
    expect(multipliers(0).yes).toBe(32.5);
  });
});

describe("money helpers", () => {
  it("parses dollars to cents", () => {
    expect(parseDollarsToCents("2")).toBe(200);
    expect(parseDollarsToCents("$2.5")).toBe(250);
    expect(parseDollarsToCents("0.07")).toBe(7);
    expect(parseDollarsToCents("abc")).toBeNull();
    expect(parseDollarsToCents("1.234")).toBeNull();
    expect(parseDollarsToCents("-3")).toBeNull();
  });

  it("computes payouts in whole cents, rounding down", () => {
    expect(payoutCents(333, 1.3)).toBe(432);
    expect(payoutCents(1000, 2.16)).toBe(2160);
  });
});
