import { useState } from "react";
import { formatClock, type SectionStat } from "../../lib/navigator";

/**
 * The whole document as one rail: each section is a segment sized by its
 * audio time (Descript's "the transcript is the timeline"). Layers: what has
 * been synthesized on this device, what has been heard, bookmark pins.
 * Hover shows the section and time; click seeks there. Keyboard: a slider
 * where arrows step sentences and Page Up / Down step sections.
 */
export function ChapterRail({
  stats,
  total,
  elapsed,
  bufferedTo,
  bookmarkTimes,
  speed,
  onSeekTime,
  onStep,
  onSection,
}: {
  stats: SectionStat[];
  /** Total audio seconds (unadjusted for speed). */
  total: number;
  elapsed: number;
  /** Audio seconds already synthesized from the start of the document. */
  bufferedTo: number;
  bookmarkTimes: number[];
  speed: number;
  onSeekTime: (t: number) => void;
  onStep: (dir: 1 | -1) => void;
  onSection: (dir: 1 | -1) => void;
}) {
  const [hover, setHover] = useState<{ x: number; t: number } | null>(null);
  if (total <= 0 || stats.length === 0) return null;
  const pct = (t: number) => `${Math.max(0, Math.min(100, (t / total) * 100))}%`;
  const sectionAt = (t: number) => {
    let s = stats[0];
    for (const x of stats) if (x.startTime <= t) s = x;
    return s;
  };
  const cur = sectionAt(elapsed);
  const tFromEvent = (e: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(total, ((e.clientX - r.left) / r.width) * total));
  };

  return (
    <div className="pv-rail-wrap">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Position in the document"
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(elapsed)}
        aria-valuetext={`${cur.title}, ${formatClock(elapsed / speed)} of ${formatClock(total / speed)}`}
        className="pv-rail"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover({ x: e.clientX - r.left, t: tFromEvent(e) });
        }}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => onSeekTime(tFromEvent(e))}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") onStep(1);
          else if (e.key === "ArrowLeft") onStep(-1);
          else if (e.key === "PageDown") onSection(1);
          else if (e.key === "PageUp") onSection(-1);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="pv-rail-track">
          <div className="pv-rail-buffer" style={{ width: pct(bufferedTo) }} />
          <div className="pv-rail-fill" style={{ width: pct(elapsed) }} />
          {stats.slice(1).map((s) => (
            <span key={s.index} className="pv-rail-gap" style={{ left: pct(s.startTime) }} />
          ))}
          {bookmarkTimes.map((t, i) => (
            <span key={i} className="pv-rail-pin" style={{ left: pct(t) }} />
          ))}
          <span className="pv-rail-knob" style={{ left: pct(elapsed) }} />
        </div>
        {hover && (
          <span className="pv-rail-tip" style={{ left: hover.x }}>
            <b>{sectionAt(hover.t).title}</b>
            <span>{formatClock(hover.t / speed)}</span>
          </span>
        )}
      </div>
    </div>
  );
}
