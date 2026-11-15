import { describe, it, expect } from "vitest";
import { estimateWords } from "./words";

describe("estimateWords", () => {
  it("allocates the entire duration across words", () => {
    const words = estimateWords("one two", 2);
    expect(words).toHaveLength(2);
    expect(words[1].tEnd).toBe(2);
  });
});
