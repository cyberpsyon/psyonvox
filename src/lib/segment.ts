import type { Block, BlockKind } from "./extract";

// Each segment becomes exactly one Kokoro generate() call, so audio boundaries
// match displayed sentences exactly and every segment has a STABLE index
// (needed for resume, bookmarks, sections, and gapless preloading).

export type SegmentKind = BlockKind; // "heading" | "text" | "code" | "table"

export type Segment = {
  index: number;
  text: string; // display text
  kind: SegmentKind;
  section: number;
};

// Kokoro degrades (or errors) on very long inputs; unpunctuated PDF text can
// produce sentence-less blobs of thousands of chars. Cap segment length by
// splitting at the last clause/word boundary before the limit.
export const MAX_SEGMENT_CHARS = 300;

/** Split text longer than `max` at clause or word boundaries. Never drops text. */
export function chunkLong(sentence: string, max = MAX_SEGMENT_CHARS): string[] {
  if (sentence.length <= max) return [sentence];
  const out: string[] = [];
  let rest = sentence;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    // Prefer a clause boundary, then any whitespace, else hard cut.
    let cut = Math.max(
      window.lastIndexOf(", "),
      window.lastIndexOf("; "),
      window.lastIndexOf(": "),
    );
    if (cut < max / 3) cut = window.lastIndexOf(" ");
    if (cut <= 0) cut = max - 1;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// A period after one of these does not end a sentence.
const ABBREV = new Set([
  "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "mt", "vs", "etc", "e.g",
  "i.e", "fig", "figs", "no", "nos", "vol", "ch", "sec", "p", "pp", "eq", "al",
  "approx", "inc", "ltd", "co", "corp", "dept", "est", "gen", "gov", "col",
  "sgt", "capt", "lt", "rev", "jan", "feb", "mar", "apr", "jun", "jul", "aug",
  "sep", "sept", "oct", "nov", "dec", "u.s", "u.k", "a.m", "p.m", "cf", "ca",
  "ed", "eds", "trans", "viz",
]);

function endsWithAbbreviation(s: string): boolean {
  const m = s.match(/(\S+)\.["'”’)\]]*$/);
  if (!m) return false;
  const original = m[1].replace(/^[('"“‘[]+/, "");
  const w = original.toLowerCase();
  // Known abbreviation, a single initial ("J."), or dotted initials ("U.S").
  return ABBREV.has(w) || /^[A-Z]$/.test(original) || /^([A-Z]\.)+[A-Z]$/.test(original);
}

/** Raw sentence pieces. Each piece keeps its trailing whitespace. */
function rawSentences(paragraph: string): string[] {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const seg = new Intl.Segmenter("en", { granularity: "sentence" });
    return Array.from(seg.segment(paragraph), (s) => s.segment);
  }
  // Fallback: split after sentence punctuation plus whitespace, keeping both.
  return paragraph.split(/(?<=[.!?]["'”’)\]]*\s+)/);
}

/**
 * Split a paragraph into sentences. Invariant: joining the result reproduces
 * the paragraph (ignoring whitespace). No character is ever dropped.
 */
export function splitSentences(paragraph: string): string[] {
  const parts = rawSentences(paragraph).filter((s) => s.length > 0);
  const merged: string[] = [];
  for (const part of parts) {
    const prev = merged[merged.length - 1];
    const startsLower = /^[a-z]/.test(part);
    const noWords = !/[\p{L}\p{N}]/u.test(part);
    const glued = prev !== undefined && !/\s$/.test(prev);
    if (
      prev !== undefined &&
      prev.length + part.length < MAX_SEGMENT_CHARS &&
      (glued || endsWithAbbreviation(prev.trimEnd()) || startsLower || noWords)
    ) {
      merged[merged.length - 1] = prev + part;
    } else {
      merged.push(part);
    }
  }
  return merged
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((s) => chunkLong(s));
}

export function segment(blocks: Block[]): Segment[] {
  const segs: Omit<Segment, "index">[] = [];
  let section = 0;
  let sawContent = false;

  for (const block of blocks) {
    if (block.kind === "heading") {
      if (sawContent) section++;
      segs.push({ text: block.text, kind: "heading", section });
      sawContent = false;
      continue;
    }
    if (block.kind === "code" || block.kind === "table") {
      segs.push({ text: block.text, kind: block.kind, section });
      sawContent = true;
      continue;
    }
    for (const s of splitSentences(block.text)) {
      segs.push({ text: s, kind: "text", section });
      sawContent = true;
    }
  }

  return segs.map((s, index) => ({ ...s, index }));
}

/** First segment index of the previous/next section relative to `from`. */
export function sectionJump(segs: Segment[], from: number, dir: 1 | -1): number {
  if (segs.length === 0) return 0;
  const cur = segs[Math.max(0, Math.min(from, segs.length - 1))]?.section ?? 0;
  const idx = segs.findIndex((s) => s.section === cur + dir);
  if (idx >= 0) return idx;
  return dir > 0 ? segs.length - 1 : 0;
}
