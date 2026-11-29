import { describe, expect, it } from "vitest";
import { computePeaks, levelAt, PEAK_RATE } from "./peaks";

describe("peaks", () => {
  it("gives one bin per 25 ms and zeros for silence", () => {
    const p = computePeaks(new Float32Array(24000), 24000);
    expect(p.length).toBe(PEAK_RATE);
    expect(Math.max(...p)).toBe(0);
  });

  it("is louder for louder audio and capped at 1", () => {
    const quiet = new Float32Array(2400).fill(0.05);
    const loud = new Float32Array(2400).fill(0.9);
    const q = computePeaks(quiet, 24000)[0];
    const l = computePeaks(loud, 24000)[0];
    expect(q).toBeGreaterThan(0);
    expect(l).toBeGreaterThan(q);
    expect(l).toBeLessThanOrEqual(1);
  });

  it("reads the level at a time and is 0 outside the audio", () => {
    const p = new Float32Array([0.1, 0.5, 0.9]);
    expect(levelAt(p, 0.03)).toBe(0.5);
    expect(levelAt(p, 5)).toBe(0);
    expect(levelAt(undefined, 0)).toBe(0);
  });
});
