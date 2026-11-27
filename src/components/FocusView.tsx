import { useEffect, useMemo, useRef } from "react";
import type { Segment } from "../lib/segment";
import { activeWordIndex, estimateWords } from "../lib/words";

/**
 * Focus mode: lyrics-style view. The current sentence is large and centered
 * with an estimated word highlight; neighbours fade above and below. The
 * player dock stays visible underneath. Esc or F closes it.
 */
export function FocusView({
  segments,
  durations,
  currentSentence,
  currentTime,
  sectionTitle,
  escEnabled,
  includeCode,
  onClose,
  onSentenceClick,
}: {
  segments: Segment[];
  durations: number[];
  currentSentence: number;
  currentTime: number;
  sectionTitle: string;
  /** False while another dialog owns Esc. */
  escEnabled: boolean;
  /** Code blocks are read in full when on. */
  includeCode: boolean;
  onClose: () => void;
  onSentenceClick: (i: number) => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!escEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [escEnabled, onClose]);

  const idx = currentSentence >= 0 ? currentSentence : 0;
  const seg = segments[idx];
  const playing = currentSentence >= 0;
  const duration = durations[idx] ?? 3;
  const words = useMemo(
    () => (seg && playing ? estimateWords(seg.text, Math.max(0.1, duration)) : []),
    [seg, playing, duration],
  );
  const wi = playing ? activeWordIndex(words, currentTime) : -1;

  const neighbour = (i: number, cls: string) => {
    const s = segments[i];
    if (!s) return <p className={cls} aria-hidden>&nbsp;</p>;
    return (
      <button onClick={() => onSentenceClick(i)} className={`${cls} block w-full hover:text-text/80`}>
        {label(s, includeCode)}
      </button>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Focus mode"
      className="pv-fade-in fixed inset-0 z-[15] flex flex-col bg-bg/[.97] backdrop-blur"
    >
      <div className="flex items-center justify-between gap-3 px-6 py-4">
        <span className="truncate font-mono text-xs uppercase tracking-widest text-muted">
          {sectionTitle}
        </span>
        <button
          ref={closeRef}
          onClick={onClose}
          className="rounded-xl border border-border bg-surface px-4 py-2 text-sm text-text hover:border-accent"
          title="Exit focus mode ( Esc / F )"
        >
          Exit focus
        </button>
      </div>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center gap-7 overflow-hidden px-6 pb-40 text-center">
        {neighbour(idx - 1, "text-lg leading-relaxed text-[#3E4A63] sm:text-xl")}
        {seg ? (
          <p
            key={idx}
            aria-live="polite"
            className="pv-rise text-2xl font-semibold leading-snug tracking-tight sm:text-4xl sm:leading-tight"
          >
            {seg.kind === "table" || (seg.kind === "code" && !includeCode) ? (
              <span className="font-mono text-base uppercase tracking-widest text-accent">
                {seg.kind === "code" ? "Code block" : "Table"} · skipped
              </span>
            ) : words.length > 0 ? (
              words.map((w, i) => (
                <span key={i}>
                  <span
                    className={`rounded-lg px-1 transition-colors duration-150 ${
                      i === wi ? "bg-accent text-bg" : i < wi ? "text-text" : "text-muted"
                    }`}
                  >
                    {w.text}
                  </span>
                  {i < words.length - 1 ? " " : ""}
                </span>
              ))
            ) : (
              <span className="text-text">{seg.text}</span>
            )}
          </p>
        ) : null}
        {!playing && (
          <p className="text-sm text-muted">Press Space or the play button to start.</p>
        )}
        {neighbour(idx + 1, "text-lg leading-relaxed text-muted sm:text-xl")}
        {neighbour(idx + 2, "text-lg leading-relaxed text-[#2E3950] sm:text-xl")}
      </div>
    </div>
  );
}

function label(s: Segment, includeCode: boolean): string {
  if (s.kind === "code" && !includeCode) return "Code block (skipped)";
  if (s.kind === "table") return "Table (skipped)";
  return s.text;
}
