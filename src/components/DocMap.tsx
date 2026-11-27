import { memo, useMemo } from "react";
import type { Segment } from "../lib/segment";

type Section = { startIndex: number; title: string };

/**
 * Document map: one small tile per sentence, grouped by section. Heard
 * sentences are tinted, the current one pulses, bookmarks are outlined, and
 * skipped code/table blocks are dashed. Clicking a tile jumps playback there.
 *
 * The tile grid is mouse/touch only (thousands of tab stops would be
 * hostile); each section heading is a real button for keyboard users, and
 * sentence-level keyboard navigation already exists (arrow keys).
 */
export function DocMap({
  segments,
  sections,
  currentSentence,
  bookmarkIndices,
  includeCode,
  onJump,
}: {
  segments: Segment[];
  sections: Section[];
  /** Code blocks are read in full when on, so they are not "skipped". */
  includeCode: boolean;
  currentSentence: number;
  bookmarkIndices: number[];
  onJump: (i: number) => void;
}) {
  const bmSet = useMemo(() => new Set(bookmarkIndices), [bookmarkIndices]);
  const total = segments.length;
  return (
    <nav aria-label="Document map" className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">Document map</h2>
        <span className="font-mono text-xs text-muted">
          {currentSentence >= 0 ? (currentSentence + 1).toLocaleString() : "0"} /{" "}
          {total.toLocaleString()}
        </span>
      </div>
      {sections.map((s, si) => {
        const end = si + 1 < sections.length ? sections[si + 1].startIndex : total;
        // Only the clamped position matters to a section, so sections the
        // playhead is not in skip re-rendering as it advances.
        const cur =
          currentSentence < s.startIndex ? -1 : currentSentence >= end ? end : currentSentence;
        const bms = [];
        for (let i = s.startIndex; i < end; i++) if (bmSet.has(i)) bms.push(i);
        return (
          <MapSection
            key={s.startIndex}
            segments={segments}
            start={s.startIndex}
            end={end}
            title={s.title}
            cur={cur}
            bookmarks={bms.join(",")}
            includeCode={includeCode}
            onJump={onJump}
          />
        );
      })}
      <div className="flex flex-wrap gap-3 text-[11px] text-muted">
        <Legend cls="bg-[#1E6F60]" label="Heard" />
        <Legend cls="bg-accent-bright" label="Now" />
        <Legend cls="bg-border shadow-[inset_0_0_0_2px_#E6EDF5]" label="Bookmark" />
        <Legend cls="border border-dashed border-[#3A4761] bg-surface" label="Skipped" />
      </div>
    </nav>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`inline-block h-2.5 w-2.5 rounded-[3px] ${cls}`} />
      {label}
    </span>
  );
}

const MapSection = memo(function MapSection({
  segments,
  start,
  end,
  title,
  cur,
  bookmarks,
  includeCode,
  onJump,
}: {
  segments: Segment[];
  includeCode: boolean;
  start: number;
  end: number;
  title: string;
  cur: number;
  bookmarks: string;
  onJump: (i: number) => void;
}) {
  const bm = useMemo(() => new Set(bookmarks ? bookmarks.split(",").map(Number) : []), [bookmarks]);
  const len = end - start;
  const heard = cur < 0 ? 0 : Math.min(len, cur - start);
  const active = cur >= start && cur < end;
  const tiles = [];
  for (let i = start; i < end; i++) {
    const seg = segments[i];
    const skipped = seg.kind === "table" || (seg.kind === "code" && !includeCode);
    let cls = "pv-tile ";
    if (i === cur) cls += "pv-tile--now";
    else if (skipped) cls += "pv-tile--skip";
    else if (i < cur) cls += "pv-tile--heard";
    else cls += "pv-tile--todo";
    if (bm.has(i)) cls += " pv-tile--bm";
    tiles.push(
      <span key={i} data-i={i} className={cls} title={`${i + 1}. ${seg.text.slice(0, 90)}`} />,
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <button
        onClick={() => onJump(start)}
        className="flex items-center justify-between gap-2 rounded-md text-left text-xs hover:text-accent-bright"
        title="Play from the start of this section"
      >
        <span className={`truncate ${active ? "font-semibold text-accent-bright" : "text-text/80"}`}>
          {title}
        </span>
        <span className="shrink-0 font-mono text-muted">{Math.round((heard / Math.max(1, len)) * 100)}%</span>
      </button>
      <div
        aria-hidden
        className="grid grid-cols-[repeat(auto-fill,minmax(11px,1fr))] gap-[3px]"
        onClick={(e) => {
          const t = (e.target as HTMLElement).dataset.i;
          if (t != null) onJump(Number(t));
        }}
      >
        {tiles}
      </div>
    </div>
  );
});
