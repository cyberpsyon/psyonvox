import { describe, it, expect } from "vitest";
import { cleanInline, extractText, markdownBlocks } from "./extract";
import { segment } from "./segment";

describe("text extraction", () => {
  it.each([
    ["use snake_case and my_var_name here", "use snake_case and my_var_name here"],
    ["a **bold** and *ital* and _em_ and __strong__ word", "a bold and ital and em and strong word"],
    ["2 * 3 * 4 = 24", "2 * 3 * 4 = 24"],
    ["see [the docs](http://x.y) and ![alt text](a.png)", "see the docs and alt text"],
  ])("cleans inline markup: %s", (input, expected) => expect(cleanInline(input)).toBe(expected));
  it("treats one numbered line as plain text", async () => {
    expect((await extractText("Intro line here.\n1. Only one numbered line.\nMore prose follows here.")).kind).toBe("text");
  });
  it("retains indented prose in markdown paste", async () => {
    const result = await extractText("# Title\n\nA paragraph here.\n\n    These indented paragraph words must remain.");
    expect(result.kind).toBe("markdown");
    expect(result.blocks.every((b) => b.kind !== "code")).toBe(true);
    expect(result.text).toContain("These indented paragraph words must remain.");
  });
  it("walks nested lists", async () => {
    const blocks = await markdownBlocks("- a\n  - nested b\n- c", { indentedCodeAsText: false });
    expect(blocks.map((b) => b.text)).toEqual(["a", "nested b", "c"]);
  });
  it("retains HTML text", async () => {
    const blocks = await markdownBlocks("<div>Hello <b>there</b></div>", { indentedCodeAsText: false });
    expect(blocks.some((b) => b.text === "Hello there")).toBe(true);
  });
  it("preserves prose words in order through segmentation", async () => {
    const text = ("The reader keeps every ordinary word together as the document continues through several paragraphs. ".repeat(12)) + 'Version 3.5 works. He said "stop." Visit example.com today (see details).';
    const result = await extractText(text);
    const output = segment(result.blocks).map((s) => s.text).join(" ").split(/\s+/);
    expect(output).toEqual(text.trim().split(/\s+/));
    expect(output.length).toBeGreaterThanOrEqual(150);
  });
});

describe("plain text headings", () => {
  it.each([
    ["Risk Management Overview\nThis section explains how the program identifies and treats risk across the company.", ["heading", "text"]],
    ["Bring these items:\nmilk\neggs\nwhole wheat bread\nThen go home and start cooking dinner for everyone.", ["text", "text", "text", "text", "text"]],
    ["1.2 Access Control\nAccounts are reviewed every quarter by the system owner.", ["heading", "text"]],
    ["INTRODUCTION\nSCOPE\nThis document covers the following systems and teams.", ["heading", "heading", "text"]],
    ["He nodded\nShe left\nNobody spoke for a long time after that happened.", ["text", "text", "text"]],
    ["- First point\n- Second point\nA closing sentence that wraps things up.", ["text", "text", "text"]],
  ])("classifies lines: %s", async (input, expected) => {
    const { plainBlocks } = await import("./extract");
    expect(plainBlocks(input).map((b) => b.kind)).toEqual(expected);
  });
});
