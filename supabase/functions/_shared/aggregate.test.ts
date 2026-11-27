import { describe, expect, it } from "vitest";
import { aggregate } from "./aggregate";

describe("aggregate", () => {
  it("returns 50% / low confidence with no valid forecasts", () => {
    const r = aggregate([NaN]);
    expect(r.probability).toBe(0.5);
    expect(r.confidence).toBe("low");
  });

  it("is close to the consensus when forecasters agree", () => {
    const r = aggregate([0.3, 0.31, 0.29, 0.3, 0.32]);
    expect(r.probability).toBeGreaterThan(0.28);
    expect(r.probability).toBeLessThan(0.32);
    expect(r.confidence).toBe("high");
  });

  it("trims a single wild outlier when there are 5+ forecasts", () => {
    const r = aggregate([0.2, 0.22, 0.2, 0.21, 0.99]);
    expect(r.probability).toBeLessThan(0.3);
  });

  it("shrinks toward 50% when forecasters disagree", () => {
    const agree = aggregate([0.1, 0.1, 0.1]);
    const disagree = aggregate([0.03, 0.1, 0.6]);
    expect(Math.abs(disagree.probability - 0.5)).toBeLessThan(Math.abs(agree.probability - 0.5));
    expect(disagree.confidence).toBe("low");
  });

  it("never returns 0% or 100%", () => {
    expect(aggregate([0, 0, 0, 0, 0]).probability).toBeGreaterThanOrEqual(0.02);
    expect(aggregate([1, 1, 1, 1, 1]).probability).toBeLessThanOrEqual(0.98);
  });
});
