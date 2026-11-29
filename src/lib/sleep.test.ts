import { describe, expect, it } from "vitest";
import { shouldSleep, sleepRemaining, startMinutes, startSection } from "./sleep";

describe("sleep timer", () => {
  it("fires after the minutes run out", () => {
    const m = startMinutes(10, 0);
    expect(shouldSleep(m, 599_000, 0)).toBe(false);
    expect(shouldSleep(m, 600_000, 0)).toBe(true);
    expect(sleepRemaining(m, 540_000)).toBe(60);
  });

  it("fires when playback leaves the section", () => {
    const s = startSection(2);
    expect(shouldSleep(s, 0, 2)).toBe(false);
    expect(shouldSleep(s, 0, 3)).toBe(true);
    expect(sleepRemaining(s, 0)).toBeNull();
  });

  it("does nothing without a timer", () => {
    expect(shouldSleep(null, 0, 0)).toBe(false);
  });
});
