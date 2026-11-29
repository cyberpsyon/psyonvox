import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Segment } from "../lib/segment";
import { activeWordIndex, estimateWords } from "../lib/words";

type Group =
  | { type: "heading"; seg: Segment }
  | { type: "code"; seg: Segment }
  | { type: "table"; seg: Segment }
  | { type: "para"; items: Segment[] };

export type TextSize = "s" | "m" | "l" | "xl";

const SIZE_CLASS: Record<TextSize, string> = {
  s: "text-base leading-8",
  m: "text-[1.15rem] leading-9",
  l: "text-[1.35rem] leading-10",
  xl: "text-[1.6rem] leading-[3rem]",
};

export function Reader({
  segments,
  durations,
  currentSentence,
  currentTime,
  textSize = "m",
  query = "",
  followKey = 0,
  playing = false,
  onSentenceClick,
}: {
  segments: Segment[];
  durations: number[];
  currentSentence: number;
  currentTime: number;
  textSize?: TextSize;
  /** Search text to mark in the page (2+ characters). */
  query?: string;
  /** Changes on every seek: re-enables follow-along. */
  followKey?: number;
  playing?: boolean;
  onSentenceClick: (i: number) => void;
}) {
  const activeRef = useRef<HTMLElement | null>(null);
  // Follow along: scrolling by hand while listening pauses auto-follow (so
  // reading ahead is never yanked back); a pill brings you back.
  const [follow, setFollow] = useState(true);
  const [away, setAway] = useState(false);
  useEffect(() => setFollow(true), [followKey]);
  useEffect(() => {
    if (!playing) return undefined;
    const lost = () => setFollow(false);
    const onKey = (e: KeyboardEvent) => {
      if (["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) lost();
    };
    window.addEventListener("wheel", lost, { passive: true });
    window.addEventListener("touchmove", lost, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", lost);
      window.removeEventListener("touchmove", lost);
      window.removeEventListener("keydown", onKey);
    };
  }, [playing]);
  // Is the active sentence off screen? (drives the "back" pill)
  useEffect(() => {
    const el = activeRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setAway(false);
      return undefined;
    }
    const io = new IntersectionObserver(([e]) => setAway(!e.isIntersecting), { rootMargin: "-80px 0px -220px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [currentSentence]);

  const backToPosition = () => {
    setFollow(true);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    activeRef.current?.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
  };

  // Follow playback, but don't yank the page around: only scroll when the
  // active sentence has actually left the comfortable reading band, and honor
  // reduced-motion preferences.
  useEffect(() => {
    const el = activeRef.current;
    if (!el || !follow) return;
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight;
    const inBand = r.top >= vh * 0.15 && r.bottom <= vh * 0.85;
    if (inBand) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
  }, [currentSentence, follow]);

  const q = query.trim().length >= 2 ? query.trim().toLowerCase() : "";

  if (segments.length === 0) {
    return (
      <p className="text-muted">
        Load a document (PDF, Word, PowerPoint, EPUB, Markdown, or plain text) to
        see its text here.
      </p>
    );
  }

  // Build render groups: headings / code / table stand alone; runs of text
  // sentences flow together into a paragraph.
  const groups: Group[] = [];
  for (const seg of segments) {
    if (seg.kind === "heading") groups.push({ type: "heading", seg });
    else if (seg.kind === "code") groups.push({ type: "code", seg });
    else if (seg.kind === "table") groups.push({ type: "table", seg });
    else {
      const last = groups[groups.length - 1];
      if (last && last.type === "para") last.items.push(seg);
      else groups.push({ type: "para", items: [seg] });
    }
  }

  const refFor = (i: number) => (i === currentSentence ? activeRef : undefined);

  return (
    <div className={`pv-reader font-sans ${SIZE_CLASS[textSize]}`}>
      {currentSentence >= 0 && !follow && away && (
        <button className="pv-back" onClick={backToPosition}>
          <span className="pv-dot" aria-hidden /> Back to reading position
        </button>
      )}
      {groups.map((g, gi) => {
        if (g.type === "heading") {
          return (
            <Piece
              key={gi}
              seg={g.seg}
              variant="heading"
              active={g.seg.index === currentSentence}
              ready={durations[g.seg.index] != null}
              duration={durations[g.seg.index] ?? 2}
              currentTime={currentTime}
              query={q}
              onClick={() => onSentenceClick(g.seg.index)}
              activeRef={refFor(g.seg.index)}
            />
          );
        }
        if (g.type === "code" || g.type === "table") {
          return (
            <SkippedBlock
              key={gi}
              seg={g.seg}
              active={g.seg.index === currentSentence}
              onClick={() => onSentenceClick(g.seg.index)}
              activeRef={refFor(g.seg.index)}
            />
          );
        }
        return (
          <p key={gi} className="mb-5">
            {g.items.map((seg) => (
              <Piece
                key={seg.index}
                seg={seg}
                variant="text"
                active={seg.index === currentSentence}
                ready={durations[seg.index] != null}
                duration={durations[seg.index] ?? 3}
                currentTime={seg.index === currentSentence ? currentTime : 0}
                query={q}
                onClick={() => onSentenceClick(seg.index)}
                activeRef={refFor(seg.index)}
              />
            ))}
          </p>
        );
      })}
    </div>
  );
}

function SkippedBlock({
  seg,
  active,
  onClick,
  activeRef,
}: {
  seg: Segment;
  active: boolean;
  onClick: () => void;
  activeRef?: React.Ref<HTMLElement>;
}) {
  const label = seg.kind === "code" ? "code block" : "table";
  return (
    <div
      ref={activeRef as React.Ref<HTMLDivElement>}
      onClick={onClick}
      className={`mb-5 cursor-pointer rounded-md border px-3 py-2 ${
        active
          ? "border-accent-bright/50 bg-accent/10"
          : "border-border bg-bg/60"
      }`}
      title="Announced and skipped while reading"
    >
      <span className="pv-micro text-accent">
        {label} · skipped
      </span>
      <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap font-mono text-xs text-muted">
        {seg.text.slice(0, 500)}
      </pre>
    </div>
  );
}

function Piece({
  seg,
  active,
  ready,
  variant,
  duration,
  currentTime,
  query,
  onClick,
  activeRef,
}: {
  seg: Segment;
  query: string;
  active: boolean;
  ready: boolean;
  variant: "heading" | "text";
  duration: number;
  currentTime: number;
  onClick: () => void;
  activeRef?: React.Ref<HTMLElement>;
}) {
  const heading = variant === "heading";
  const words = useMemo(
    () => (active ? estimateWords(seg.text, Math.max(0.1, duration)) : []),
    [active, seg.text, duration],
  );
  const wi = active ? activeWordIndex(words, currentTime) : -1;

  const base = heading
    ? "pv-display block text-[1.05em] text-white mb-2 mt-6 first:mt-0"
    : "";
  const tone = active ? "text-text" : ready ? "text-text/90" : "text-muted/80";

  if (!active) {
    return (
      <span
        ref={activeRef as React.Ref<HTMLSpanElement>}
        onClick={onClick}
        className={`${base} ${tone} cursor-pointer rounded px-0.5 transition-colors hover:bg-accent/10`}
        title="Click to play from here"
      >
        {query ? markText(seg.text, query) : seg.text}
        {!heading ? " " : ""}
      </span>
    );
  }

  return (
    <span
      ref={activeRef as React.Ref<HTMLSpanElement>}
      onClick={onClick}
      className={`${base} pv-active cursor-pointer rounded px-0.5 font-medium text-text`}
    >
      {words.map((w, i) => (
        <span
          key={i}
          className={i === wi ? "pv-word" : undefined}
        >
          {w.text}
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
      {!heading ? " " : ""}
    </span>
  );
}

function markText(text: string, q: string): ReactNode {
  const lower = text.toLowerCase();
  const out: ReactNode[] = [];
  let from = 0;
  let at = lower.indexOf(q);
  while (at >= 0) {
    if (at > from) out.push(text.slice(from, at));
    out.push(
      <mark key={at} className="pv-mark-hit">
        {text.slice(at, at + q.length)}
      </mark>,
    );
    from = at + q.length;
    at = lower.indexOf(q, from);
  }
  if (out.length === 0) return text;
  out.push(text.slice(from));
  return out;
}
