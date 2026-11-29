import { describe, expect, it } from "vitest";
import { cumulative, searchSegments, sectionStats, sentenceSeconds, snippet, timeToSentence } from "./navigator";
import type { Segment } from "./segment";

const seg = (index: number, text: string, section = 0): Segment => ({ index, text, kind: "text", section });

describe("navigator helpers", () => {
  it("uses exact durations and estimates the rest from the observed rate", () => {
    const { secs, estimated } = sentenceSeconds([10, 20, 10], [1, undefined, undefined]);
    expect(secs).toEqual([1, 2, 1]);
    expect(estimated).toBe(true);
  });

  it("maps time to the sentence playing at that time", () => {
    const cum = cumulative([2, 3, 5]);
    expect(cum).toEqual([0, 2, 5, 10]);
    expect(timeToSentence(cum, 0)).toBe(0);
    expect(timeToSentence(cum, 2.5)).toBe(1);
    expect(timeToSentence(cum, 99)).toBe(2);
  });

  it("summarises sections with state and heard fraction", () => {
    const cum = cumulative([1, 1, 1, 1]);
    const st = sectionStats([{ startIndex: 0, title: "A" }, { startIndex: 2, title: "B" }], 4, cum, 3);
    expect(st[0].state).toBe("done");
    expect(st[1].state).toBe("now");
    expect(st[1].heard).toBe(0.5);
    expect(st[1].seconds).toBe(2);
  });

  it("searches case-insensitively and ignores 1-char queries", () => {
    const segs = [seg(0, "Hello World"), seg(1, "nothing here"), seg(2, "world peace")];
    expect(searchSegments(segs, "WORLD").map((h) => h.index)).toEqual([0, 2]);
    expect(searchSegments(segs, "w")).toEqual([]);
  });

  it("builds a snippet around the match", () => {
    expect(snippet("abc def ghi", 4, 7, 2)).toEqual(["…c ", "def", " g…"]);
  });
});
