import { useEffect, useRef, type ReactNode } from "react";
import { EngineOrb, type OrbState } from "../EngineOrb";
import { Voiceprint } from "./Voiceprint";
import { ChapterRail } from "./ChapterRail";
import { VoiceDeck } from "./VoiceDeck";
import { SleepPanel } from "./SleepPanel";
import { Segmented } from "../ui/Segmented";
import { Icon, SOLID, Solid } from "../ui/Icon";
import { formatClock, type SectionStat } from "../../lib/navigator";
import { VOICES } from "../../lib/voices";
import type { SleepMode } from "../../lib/sleep";

const SPEEDS = [1, 1.25, 1.5, 2];
const fmtSpeed = (s: number) => (Number.isInteger(s) ? String(s) : s.toFixed(2).replace(/0$/, ""));

type Pop = "voice" | "sleep" | "speed" | "more" | null;

/**
 * The Voice Console: the docked player. Three tiers: the Voiceprint (real
 * dot-matrix waveform around the playhead), the transport with the
 * voice-reactive orb and "now reading", and the Chapter Rail.
 */
export function VoiceConsole(p: {
  isPlaying: boolean;
  buffering: boolean;
  generating: boolean;
  canPlay: boolean;
  speed: number;
  voice: string;
  currentSentence: number;
  currentTime: number;
  currentDuration: number;
  total: number;
  sectionTitle: string;
  sentenceText: string;
  peaks: (Float32Array | undefined)[];
  cum: number[];
  stats: SectionStat[];
  elapsedSec: number;
  totalSec: number;
  timeEstimated: boolean;
  bufferedTo: number;
  bufferedAhead: number;
  bookmarkTimes: number[];
  orbState: OrbState;
  orbProgress?: number;
  previewing: string | null;
  sleep: SleepMode;
  sleepRemaining: number | null;
  mapOn: boolean;
  stageOn: boolean;
  openPop: Pop;
  setOpenPop: (p: Pop) => void;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onPrevSection: () => void;
  onNextSection: () => void;
  onRewind: () => void;
  onSpeed: (x: number) => void;
  onVoice: (id: string) => void;
  onPreview: (id: string) => void;
  onStopPreview: () => void;
  onSeekSentence: (i: number) => void;
  onSeekWithin: (t: number) => void;
  onSeekTime: (t: number) => void;
  onSleepMinutes: (m: number) => void;
  onSleepSection: () => void;
  onSleepOff: () => void;
  onMap: () => void;
  onStage: () => void;
  onHelp: () => void;
}) {
  const { openPop, setOpenPop } = p;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const voice = VOICES.find((v) => v.id === p.voice);
  const sentencePct = p.currentDuration > 0 ? Math.min(1, p.currentTime / p.currentDuration) : 0;
  const wallElapsed = p.elapsedSec / p.speed;
  const wallRemaining = Math.max(0, p.totalSec - p.elapsedSec) / p.speed;

  // Popovers close on outside click and Escape.
  useEffect(() => {
    if (!openPop) return undefined;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenPop(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenPop(null);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openPop, setOpenPop]);

  const status = p.buffering ? "synthesizing" : p.isPlaying ? "playing" : p.generating ? "synthesizing" : p.canPlay ? "paused" : "idle";
  const toggle = (x: Pop) => setOpenPop(openPop === x ? null : x);

  // Presets on top, fine slider underneath. Lives in a popover (and the
  // mobile "More" sheet) so the console row never runs out of room.
  const speedControl = (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Playback speed"
        options={SPEEDS.map((s) => ({ value: s, label: `${fmtSpeed(s)}×` }))}
        value={SPEEDS.find((s) => Math.abs(s - p.speed) < 0.001) ?? -1}
        onChange={(v) => p.onSpeed(v)}
      />
      <span className="flex items-center gap-3">
        <span className="pv-micro text-dim">0.5×</span>
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.05}
          value={p.speed}
          onChange={(e) => p.onSpeed(Number(e.target.value))}
          style={{ ["--fill" as string]: `${((p.speed - 0.5) / 1.5) * 100}%` }}
          className="min-w-0 flex-1"
          aria-label="Fine-adjust playback speed"
        />
        <span className="pv-micro w-12 text-right text-accent-bright">{p.speed.toFixed(2)}×</span>
      </span>
    </div>
  );

  const voiceButton = (
    <button className="pv-voice-btn" onClick={() => toggle("voice")} aria-expanded={openPop === "voice"} title="Choose a voice ( V )">
      <span className={`pv-avatar pv-avatar-${(voice?.region ?? "US").toLowerCase()}${voice?.gender === "Male" ? " is-m" : ""}`} aria-hidden>
        {voice?.label.slice(0, 2) ?? "?"}
      </span>
      <span className="text-left leading-tight">
        <span className="pv-micro block text-[9px] text-dim">Voice</span>
        <span className="block text-sm font-semibold">{voice?.label ?? p.voice}</span>
      </span>
    </button>
  );

  const tool = (name: string, label: string, onClick: () => void, on = false, extra?: ReactNode) => (
    <button
      className={`pv-tool${on ? " is-on" : ""}`}
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      title={label}
    >
      <Icon name={name} size={18} />
      {extra}
    </button>
  );

  return (
    <div className="pv-console-wrap">
      <div ref={rootRef} className="pv-console pv-edge" data-spotlight>
        <div className="relative">
          <Voiceprint
            peaks={p.peaks}
            cum={p.cum}
            current={p.currentSentence}
            currentTime={p.currentTime}
            height={52}
            windowSec={12}
            onSeekSentence={p.onSeekSentence}
            onSeekWithin={p.onSeekWithin}
          />
          <span className="pv-synth" aria-live="polite">
            {p.generating || p.bufferedAhead > 0 ? (
              <>
                <span className={`pv-synth-dot${p.generating ? " is-on" : ""}`} />
                {p.bufferedAhead} ahead
              </>
            ) : null}
          </span>
        </div>

        <div className="pv-console-row">
          <div className="pv-now">
            <EngineOrb state={p.orbState} progress={p.orbProgress} size={44} live={p.orbState === "speaking"} />
            <span className="min-w-0">
              <span className="pv-micro block truncate text-accent">{p.sectionTitle || "Ready when you are"}</span>
              <span className="pv-now-text">{p.sentenceText || "Press play to start reading"}</span>
            </span>
          </div>

          <div className="pv-transport" role="group" aria-label="Playback">
            <button onClick={p.onPrevSection} disabled={!p.canPlay} className="pv-icon-btn hidden sm:inline-grid" aria-label="Previous section" title="Previous section ( [ )">
              <Solid path={SOLID.sectionPrev} />
            </button>
            <button onClick={p.onRewind} disabled={!p.canPlay} className="pv-icon-btn" aria-label="Rewind 10 seconds" title="Rewind 10s ( R )">
              <Solid path={SOLID.rewind} />
            </button>
            <button onClick={p.onPrev} disabled={!p.canPlay} className="pv-icon-btn" aria-label="Previous sentence" title="Previous sentence ( ← )">
              <Solid path={SOLID.prev} />
            </button>
            <button
              onClick={p.onToggle}
              disabled={!p.canPlay}
              className={`pv-play${p.isPlaying ? " is-playing" : ""}`}
              style={{ ["--p" as string]: sentencePct }}
              aria-label={p.isPlaying ? "Pause" : "Play"}
              title="Play / Pause ( Space )"
            >
              <span className="pv-play-ring" aria-hidden />
              <span className="pv-play-core">
                <Solid path={p.isPlaying ? SOLID.pause : SOLID.play} size={24} />
              </span>
            </button>
            <button onClick={p.onNext} disabled={!p.canPlay} className="pv-icon-btn" aria-label="Next sentence" title="Next sentence ( → )">
              <Solid path={SOLID.next} />
            </button>
            <button onClick={p.onNextSection} disabled={!p.canPlay} className="pv-icon-btn hidden sm:inline-grid" aria-label="Next section" title="Next section ( ] )">
              <Solid path={SOLID.sectionNext} />
            </button>
          </div>

          <div className="pv-console-tools">
            <button className="pv-ghost pv-sm" onClick={() => toggle("speed")} aria-expanded={openPop === "speed"} aria-label={`Playback speed, ${p.speed.toFixed(2)}×`} title="Playback speed">
              {fmtSpeed(Number(p.speed.toFixed(2)))}×
            </button>
            <div className="hidden md:block">{voiceButton}</div>
            <div className="hidden md:flex items-center gap-1">
              {tool("moon", p.sleep ? "Sleep timer (on)" : "Sleep timer ( S )", () => toggle("sleep"), !!p.sleep, p.sleepRemaining != null ? <span className="pv-micro text-[9px]">{formatClock(p.sleepRemaining)}</span> : null)}
              {tool("map", "Navigator ( N )", p.onMap, p.mapOn)}
              {tool("stage", "Stage ( F )", p.onStage, p.stageOn)}
              {tool("help", "Keyboard shortcuts ( ? )", p.onHelp)}
            </div>
            <button className="pv-icon-btn md:hidden" onClick={() => toggle("more")} aria-expanded={openPop === "more"} aria-label="More controls">
              <Icon name="more" />
            </button>
          </div>
        </div>

        <div className="pv-console-foot">
          <span className="pv-micro tabular-nums text-muted">{formatClock(wallElapsed)}</span>
          <ChapterRail
            stats={p.stats}
            total={p.totalSec}
            elapsed={p.elapsedSec}
            bufferedTo={p.bufferedTo}
            bookmarkTimes={p.bookmarkTimes}
            speed={p.speed}
            onSeekTime={p.onSeekTime}
            onStep={(d) => (d > 0 ? p.onNext() : p.onPrev())}
            onSection={(d) => (d > 0 ? p.onNextSection() : p.onPrevSection())}
          />
          <span className="pv-micro tabular-nums text-muted" title={p.timeEstimated ? "Estimated until all audio is synthesized; adjusted for speed" : "Adjusted for speed"}>
            {p.timeEstimated ? "~" : ""}
            {formatClock(wallRemaining)} left
          </span>
          <span className="pv-micro hidden w-[12ch] text-right text-dim sm:inline" aria-live="polite">
            {status}
          </span>
        </div>

        {openPop === "voice" && (
          <VoiceDeck
            value={p.voice}
            onChange={(id) => {
              p.onVoice(id);
              setOpenPop(null);
            }}
            onPreview={p.onPreview}
            onStopPreview={p.onStopPreview}
            previewing={p.previewing}
            canPreview={!p.isPlaying}
            onClose={() => setOpenPop(null)}
          />
        )}
        {openPop === "sleep" && (
          <SleepPanel
            mode={p.sleep}
            remaining={p.sleepRemaining}
            onMinutes={p.onSleepMinutes}
            onSection={p.onSleepSection}
            onOff={p.onSleepOff}
            onClose={() => setOpenPop(null)}
          />
        )}
        {openPop === "speed" && (
          <div className="pv-pop pv-speed-pop" role="dialog" aria-label="Playback speed">
            <div className="mb-3 flex items-center justify-between gap-3">
              <span className="pv-eyebrow">Speed</span>
              <button className="pv-pop-close" onClick={() => setOpenPop(null)} aria-label="Close speed settings" title="Close">
                <Icon name="x" size={16} />
              </button>
            </div>
            {speedControl}
          </div>
        )}
        {openPop === "more" && (
          <div className="pv-pop pv-more" role="dialog" aria-label="More controls">
            <div className="mb-3">{voiceButton}</div>
            <div className="mb-3">{speedControl}</div>
            <div className="flex flex-wrap gap-2">
              <button className="pv-ghost pv-sm" onClick={() => toggle("sleep")}>
                <Icon name="moon" size={16} /> Sleep{p.sleepRemaining != null ? ` · ${formatClock(p.sleepRemaining)}` : ""}
              </button>
              <button className="pv-ghost pv-sm" onClick={() => { setOpenPop(null); p.onMap(); }}>
                <Icon name="map" size={16} /> Navigator
              </button>
              <button className="pv-ghost pv-sm" onClick={() => { setOpenPop(null); p.onStage(); }}>
                <Icon name="stage" size={16} /> Stage
              </button>
              <button className="pv-ghost pv-sm" onClick={() => { setOpenPop(null); p.onHelp(); }}>
                <Icon name="help" size={16} /> Shortcuts
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
