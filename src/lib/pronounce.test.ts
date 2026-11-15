import { describe, it, expect } from "vitest";
import { normalizeForSpeech } from "./pronounce";
const dict = { version: 1, patterns: [], terms: {} };
const options = { stripJunk: true, spellUnknownAcronyms: false };
describe("junk filtering", () => {
  it.each([
    ["Founded (2020) in Ohio.", "Founded (2020) in Ohio."],
    ["As shown (Smith, 2020) and (Smith and Jones 2019b) and (Lee et al., 2021).", "As shown and and ."],
    ["The standard (ISO 27001) applies.", "The standard (ISO 27001) applies."],
    ["See https://example.com/a?b=1 for more [12].", "See for more ."],
  ])("normalizes %s", (input, expected) => expect(normalizeForSpeech(input, dict, options)).toBe(expected));
});

describe("capitalized words and acronyms", () => {
  it.each([
    ["RISK ASSESSMENT", "RISK ASSESSMENT"],
    ["THE KEY RISK", "THE KEY RISK"],
    ["ACCESS CONTROL POLICY AC-2", "ACCESS CONTROL POLICY AC-2"],
    ["The GRC team MUST NOT use XDR in Phase III.", "The G-R-C team MUST NOT use X-D-R in Phase III."],
    ["NIST CSF", "N-I-S-T C-S-F"],
  ])("normalizes %s", (input, expected) => expect(normalizeForSpeech(input, dict, { stripJunk: false, spellUnknownAcronyms: true })).toBe(expected));
  it("uses the real dictionary first", async () => {
    const { baseDict } = await import("./pronounce");
    expect(normalizeForSpeech("NIST CSF", baseDict(), { stripJunk: false, spellUnknownAcronyms: true })).toBe("nist C-S-F");
    expect(normalizeForSpeech("The XDR tool is here.", baseDict(), { stripJunk: false, spellUnknownAcronyms: true })).toBe("The X-D-R tool is here.");
    expect(normalizeForSpeech("The XDR tool is here.", baseDict(), { stripJunk: false, spellUnknownAcronyms: false })).toBe("The XDR tool is here.");
  });
});
