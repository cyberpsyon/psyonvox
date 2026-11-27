import { VoicePicker } from "./VoicePicker";
import { EngineOrb, type OrbState } from "./EngineOrb";

function Icon({ path }: { path: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d={path} />
    </svg>
  );
}

const SPEED_PRESETS = [1, 1.25, 1.5, 2] as const;
const formatSpeed = (s: number) => (Number.isInteger(s) ? String(s) : s.toFixed(2).replace(/0$/, ""));

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`
    : `${m}:${String(ss).padStart(2, "0")}`;
}

const ICONS = {
  play: "M8 5v14l11-7z",
  pause: "M6 5h4v14H6zM14 5h4v14h-4z",
  prev: "M6 6h2v12H6zm3.5 6l8.5 6V6z",
  next: "M16 6h2v12h-2zM6 18l8.5-6L6 6z",
  rewind:
    "M12.5 8V5l-5 4 5 4v-3c2.76 0 5 2.24 5 5s-2.24 5-5 5-5-2.24-5-5H5.5c0 3.87 3.13 7 7 7s7-3.13 7-7-3.13-7-7-7z",
  sectionPrev: "M6 6h2v12H6zm12 0v12l-8-6z",
  sectionNext: "M16 6h2v12h-2zM6 6l8 6-8 6z",
};

export function PlayerBar({
  isPlaying,
  buffering,
  generating,
  canPlay,
  speed,
  voice,
  currentSentence,
  total,
  elapsedSec,
  totalSec,
  timeEstimated,
  onToggle,
  onPrev,
  onNext,
  onPrevSection,
  onNextSection,
  onRewind,
  onSpeed,
  onVoice,
  onHelp,
  orbState,
  orbProgress,
  focusOn,
  onFocusToggle,
}: {
  isPlaying: boolean;
  buffering: boolean;
  generating: boolean;
  canPlay: boolean;
  speed: number;
  voice: string;
  currentSentence: number;
  total: number;
  /** Audio seconds elapsed / total (unadjusted for playback speed). */
  elapsedSec: number;
  totalSec: number;
  /** True while any duration in the total is still an estimate. */
  timeEstimated: boolean;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onPrevSection: () => void;
  onNextSection: () => void;
  onRewind: () => void;
  onSpeed: (x: number) => void;
  onVoice: (id: string) => void;
  /** Opens the keyboard-shortcut list. */
  onHelp: () => void;
  orbState: OrbState;
  orbProgress?: number;
  focusOn: boolean;
  onFocusToggle: () => void;
}) {
  const pct =
    total > 0 && currentSentence >= 0
      ? Math.round(((currentSentence + 1) / total) * 100)
      : 0;
  // Wall-clock at the current speed: 40 min of audio at 2x is 20 min of
  // listening. Both figures shift when the speed changes.
  const wallElapsed = elapsedSec / speed;
  const wallRemaining = Math.max(0, totalSec - elapsedSec) / speed;
  return (
    <div className="pointer-events-none sticky bottom-0 z-20 px-2 pb-2 pt-3 sm:px-4 sm:pb-4">
      <div className="pointer-events-auto mx-auto max-w-5xl overflow-hidden rounded-2xl border border-border bg-surface/95 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur">
      {total > 0 && (
        <div
          role="progressbar"
          aria-label="Document progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="h-1 w-full bg-bg"
        >
          <div
            className="h-full bg-gradient-to-r from-accent to-accent-bright transition-[width] duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4 px-3 py-3 sm:px-4">
        <EngineOrb state={orbState} progress={orbProgress} size={36} />
        <div className="flex items-center gap-1">
          <button
            onClick={onPrevSection}
            disabled={!canPlay}
            aria-label="Previous section"
            title="Previous section ( [ )"
            className="rounded-md p-2 text-muted hover:bg-bg hover:text-text disabled:opacity-40"
          >
            <Icon path={ICONS.sectionPrev} />
          </button>
          <button
            onClick={onRewind}
            disabled={!canPlay}
            aria-label="Rewind 10 seconds"
            title="Rewind 10s ( R )"
            className="rounded-md p-2 text-muted hover:bg-bg hover:text-text disabled:opacity-40"
          >
            <Icon path={ICONS.rewind} />
          </button>
          <button
            onClick={onPrev}
            disabled={!canPlay}
            aria-label="Previous sentence"
            title="Previous sentence ( ← )"
            className="rounded-md p-2 text-muted hover:bg-bg hover:text-text disabled:opacity-40"
          >
            <Icon path={ICONS.prev} />
          </button>
          <button
            onClick={onToggle}
            disabled={!canPlay}
            aria-label={isPlaying ? "Pause" : "Play"}
            title="Play / Pause ( Space )"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-accent text-bg transition-colors hover:bg-accent-bright disabled:opacity-40"
          >
            <Icon path={isPlaying ? ICONS.pause : ICONS.play} />
          </button>
          <button
            onClick={onNext}
            disabled={!canPlay}
            aria-label="Next sentence"
            title="Next sentence ( → )"
            className="rounded-md p-2 text-muted hover:bg-bg hover:text-text disabled:opacity-40"
          >
            <Icon path={ICONS.next} />
          </button>
          <button
            onClick={onNextSection}
            disabled={!canPlay}
            aria-label="Next section"
            title="Next section ( ] )"
            className="rounded-md p-2 text-muted hover:bg-bg hover:text-text disabled:opacity-40"
          >
            <Icon path={ICONS.sectionNext} />
          </button>
        </div>

        <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="Playback speed presets">
            {SPEED_PRESETS.map((s) => (
              <button
                key={s}
                onClick={() => onSpeed(s)}
                aria-pressed={Math.abs(speed - s) < 0.001}
                className={`rounded-md px-2 py-1 font-mono text-xs transition-colors ${
                  Math.abs(speed - s) < 0.001
                    ? "bg-accent/15 text-accent-bright"
                    : "text-muted hover:bg-bg hover:text-text"
                }`}
              >
                {formatSpeed(s)}×
              </button>
            ))}
          </div>
          <div className="flex min-w-[200px] flex-1 items-center gap-2">
            <input
              type="range"
              min={0.5}
              max={2}
              step={0.05}
              value={speed}
              onChange={(e) => onSpeed(Number(e.target.value))}
              className="min-w-0 flex-1"
              aria-label="Playback speed (fine adjust)"
              title="Fine-adjust speed"
            />
            <span className="w-12 shrink-0 text-right font-mono text-xs text-muted">
              {speed.toFixed(2)}×
            </span>
          </div>
        </div>

        <VoicePicker value={voice} onChange={onVoice} />

        <button
          onClick={onFocusToggle}
          disabled={total === 0}
          aria-pressed={focusOn}
          title="Focus mode ( F )"
          className={`rounded-md border px-2 py-1 text-xs transition-colors disabled:opacity-40 ${
            focusOn
              ? "border-accent bg-accent/15 text-accent-bright"
              : "border-border text-muted hover:border-accent hover:text-text"
          }`}
        >
          Focus
        </button>

        <button
          onClick={onHelp}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts ( ? )"
          className="rounded-md border border-border px-2 py-1 font-mono text-xs text-muted hover:border-accent hover:text-text"
        >
          ?
        </button>

        {/* Counter and status keep reserved, tabular widths so toggling
            play/pause never changes this block's size: variable text here
            used to reflow the wrapped row and shove the speed/voice controls
            around mid-click. */}
        <div className="flex w-full items-center justify-end gap-3 font-mono text-xs tabular-nums text-muted sm:w-auto">
          {total > 0 && totalSec > 0 && (
            <span
              className="whitespace-nowrap"
              title={
                timeEstimated
                  ? "Remaining time is estimated until all audio is generated; adjusted for playback speed"
                  : "Adjusted for playback speed"
              }
            >
              {formatClock(wallElapsed)} · {timeEstimated ? "~" : ""}
              {formatClock(wallRemaining)} left
            </span>
          )}
          {total > 0 && (
            <span className="whitespace-nowrap">
              {currentSentence >= 0 ? (currentSentence + 1).toLocaleString() : "–"}{" "}
              / {total.toLocaleString()}
            </span>
          )}
          <span aria-live="polite" className="inline-block w-[11ch] text-right">
            {buffering
              ? "buffering…"
              : isPlaying
                ? "playing"
                : generating
                  ? "generating…"
                  : canPlay
                    ? "paused"
                    : "idle"}
          </span>
        </div>
      </div>
    </div>
    </div>
  );
}
