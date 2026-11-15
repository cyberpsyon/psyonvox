import { describe, it, expect, vi } from "vitest";
import { chunkLong, segment, splitSentences } from "./segment";

const cases: [string, string[]][] = [
  ["Version 3.5 is out. Get it now.", ["Version 3.5 is out.", "Get it now."]],
  ['He said "stop." Then he left.', ['He said "stop."', 'Then he left.']],
  ["Visit example.com today for details", ["Visit example.com today for details"]],
  ["The U.S. economy grew (see fig. 2). Next point.", ["The U.S. economy grew (see fig. 2).", "Next point."]],
  ["Wait... what happened?", ["Wait... what happened?"]],
  ["It cost $4.50 (roughly.) Fine.", ["It cost $4.50 (roughly.)", "Fine."]],
  ["Is it true?” she asked. Yes.", ["Is it true?” she asked.", "Yes."]],
  ["Open file.txt and config.yaml. See https://a.b/c?d=1. End", ["Open file.txt and config.yaml.", "See https://a.b/c?d=1.", "End"]],
  ["A. B. Carter wrote it. J. R. R. Tolkien too.", ["A. B. Carter wrote it.", "J. R. R. Tolkien too."]],
];
const complex = "Dr. Smith met Mr. Jones at 5 p.m. on Jan. 3. They talked, e.g. about NIST SP 800-53 rev. 5. Done!";
const inputs = [...cases.map(([input]) => input), complex, "word ".repeat(200) + ".", "x".repeat(700)];
const strip = (s: string) => s.replace(/\s+/g, "");
function verifyInvariant() {
  for (const input of inputs) {
    const pieces = splitSentences(input);
    expect(strip(pieces.join(" "))).toBe(strip(input));
    expect(pieces.every((s) => s.length <= 300)).toBe(true);
  }
}
describe("sentence splitting", () => {
  it.each(cases)("preserves sentence boundaries: %s", (input, expected) => {
    expect(splitSentences(input)).toEqual(expected);
  });
  it("handles abbreviations", () => {
    const pieces = splitSentences(complex);
    expect(pieces).toHaveLength(3);
    expect(pieces[0]).toMatch(/^Dr\. Smith/);
    expect(pieces[2]).toBe("Done!");
  });
  it("preserves all characters within the limit", verifyInvariant);
  it("preserves all characters in the fallback", () => {
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
    try { verifyInvariant(); } finally { vi.unstubAllGlobals(); }
  });
  it("assigns stable indices", () => {
    const result = segment([{ kind: "text", text: "A 3.5 b. C." }]);
    expect(result).toHaveLength(2);
    expect(result.map((s) => s.index)).toEqual([0, 1]);
  });
});

it("chunks a long unpunctuated input without losing characters", () => {
  const input = "word ".repeat(400);
  const pieces = chunkLong(input);
  expect(pieces.every((s) => s.length <= 300)).toBe(true);
  expect(strip(pieces.join(" "))).toBe(strip(input));
});
