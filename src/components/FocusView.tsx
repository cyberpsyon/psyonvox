import { useEffect, useMemo, useRef } from "react";
import type { Segment } from "../lib/segment";
import { activeWordIndex, estimateWords } from "../lib/words";
import { EngineOrb, type OrbState } from "./EngineOrb";
import { RadialPrint } from "./player/RadialPrint";

/**
 * Stage (formerly Focus mode): the orb ringed by a radial voiceprint of the
 * real audio, then a lyrics-style view. The current sentence is large and centered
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
  peaks,
  getLevel,
  orbState,
}: {
  peaks: (Float32Array | undefined)[];
  getLevel: () => number;
  orbState: OrbState;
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
      aria-label="Stage"
      className="pv-stage pv-fade-in fixed inset-0 z-[15] flex flex-col"
    >
      <div className="flex items-center justify-between gap-3 px-6 py-4">
        <span className="pv-eyebrow min-w-0 truncate">{sectionTitle}</span>
        <button ref={closeRef} onClick={onClose} className="pv-ghost pv-sm" title="Exit stage ( Esc / F )">
          Exit stage
        </button>
      </div>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center gap-6 overflow-hidden px-6 pb-48 text-center">
        <div className="relative hidden h-[220px] w-[220px] shrink-0 items-center justify-center sm:flex">
          <RadialPrint peaks={peaks[idx]} currentTime={playing ? currentTime : 0} getLevel={getLevel} size={300} />
          <EngineOrb state={orbState} size={120} live={orbState === "speaking"} />
        </div>
        {neighbour(idx - 1, "text-lg leading-relaxed text-[#56627a] sm:text-xl")}
        {seg ? (
          <p
            key={idx}
            aria-live="polite"
            className="pv-rise pv-display text-2xl leading-snug sm:text-4xl sm:leading-tight"
          >
            {seg.kind === "table" || (seg.kind === "code" && !includeCode) ? (
              <span className="pv-micro text-base text-accent">
                {seg.kind === "code" ? "Code block" : "Table"} · skipped
              </span>
            ) : words.length > 0 ? (
              words.map((w, i) => (
                <span key={i}>
                  <span
                    className={`rounded-lg px-1 transition-colors duration-150 ${
                      i === wi ? "bg-accent-bright text-bg shadow-[0_0_24px_rgba(37,194,160,0.6)]" : i < wi ? "text-text" : "text-muted"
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
        {neighbour(idx + 2, "text-lg leading-relaxed text-[#56627a] sm:text-xl")}
      </div>
    </div>
  );
}

function label(s: Segment, includeCode: boolean): string {
  if (s.kind === "code" && !includeCode) return "Code block (skipped)";
  if (s.kind === "table") return "Table (skipped)";
  return s.text;
}
