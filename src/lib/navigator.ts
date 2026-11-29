import type { Segment } from "./segment";

export type Section = { startIndex: number; title: string };

/**
 * Seconds per sentence: exact once generated, otherwise estimated from the
 * observed seconds-per-character rate (0.065 s/char before any audio exists).
 */
export function sentenceSeconds(
  spokenLengths: number[],
  durations: (number | undefined)[],
): { secs: number[]; estimated: boolean } {
  let knownDur = 0;
  let knownChars = 0;
  for (let i = 0; i < spokenLengths.length; i++) {
    const d = durations[i];
    if (d != null) {
      knownDur += d;
      knownChars += spokenLengths[i];
    }
  }
  const rate = knownChars > 0 ? knownDur / knownChars : 0.065;
  let estimated = false;
  const secs = spokenLengths.map((len, i) => {
    const d = durations[i];
    if (d != null) return d;
    estimated = true;
    return len * rate;
  });
  return { secs, estimated };
}

/** Prefix sums: cum[i] = start time of sentence i; cum[n] = total. */
export function cumulative(secs: number[]): number[] {
  const cum = new Array<number>(secs.length + 1);
  cum[0] = 0;
  for (let i = 0; i < secs.length; i++) cum[i + 1] = cum[i] + secs[i];
  return cum;
}

/** Sentence that is playing at time `t` (clamped to the document). */
export function timeToSentence(cum: number[], t: number): number {
  const n = cum.length - 1;
  if (n <= 0) return 0;
  if (t <= 0) return 0;
  if (t >= cum[n]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export type SectionStat = {
  index: number;
  startIndex: number;
  end: number; // exclusive
  title: string;
  count: number;
  seconds: number;
  startTime: number;
  /** 0..1 of the section already heard. */
  heard: number;
  state: "done" | "now" | "next";
};

export function sectionStats(sections: Section[], total: number, cum: number[], current: number): SectionStat[] {
  return sections.map((s, i) => {
    const end = i + 1 < sections.length ? sections[i + 1].startIndex : total;
    const count = Math.max(0, end - s.startIndex);
    const seconds = cum[end] - cum[s.startIndex];
    let state: SectionStat["state"] = "next";
    let heard = 0;
    if (current >= end) {
      state = "done";
      heard = 1;
    } else if (current >= s.startIndex) {
      state = "now";
      heard = count > 0 ? (current - s.startIndex) / count : 0;
    }
    return { index: i, startIndex: s.startIndex, end, title: s.title, count, seconds, startTime: cum[s.startIndex], heard, state };
  });
}

export type SearchHit = { index: number; start: number; end: number };

/** Case-insensitive search across sentence text. Queries under 2 chars match nothing. */
export function searchSegments(segments: Segment[], query: string, limit = 300): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const hits: SearchHit[] = [];
  for (const s of segments) {
    const pos = s.text.toLowerCase().indexOf(q);
    if (pos >= 0) {
      hits.push({ index: s.index, start: pos, end: pos + q.length });
      if (hits.length >= limit) break;
    }
  }
  return hits;
}

/** A short snippet around a hit, split so the match can be emphasized. */
export function snippet(text: string, start: number, end: number, radius = 48): [string, string, string] {
  const a = Math.max(0, start - radius);
  const b = Math.min(text.length, end + radius);
  return [(a > 0 ? "…" : "") + text.slice(a, start), text.slice(start, end), text.slice(end, b) + (b < text.length ? "…" : "")];
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
}
