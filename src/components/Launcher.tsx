import { useState } from "react";
import type { FileMeta } from "../lib/store";
import { EngineOrb, type OrbState } from "./EngineOrb";

const SAMPLE = `# How PsyonVox works

PsyonVox reads documents aloud with an open-source voice model that runs entirely inside this browser tab.

Your files are never uploaded. Text is extracted on your device, turned into speech on your device, and played back from memory.

Use the arrow keys to move between sentences, the bracket keys to jump between sections, and the letter F to switch into focus mode.`;

/**
 * Empty-state launcher: one compose box (paste or open a file), quick-start
 * chips, and "Continue listening" cards with progress rings. Files can be
 * dropped anywhere on the page (handled by App).
 */
export function Launcher({
  orbState,
  orbProgress,
  extracting,
  recent,
  onOpenPicker,
  onPasteText,
  onForgetRecent,
  onClearRecent,
}: {
  orbState: OrbState;
  orbProgress?: number;
  extracting: boolean;
  recent: FileMeta[];
  onOpenPicker: () => void;
  onPasteText: (text: string) => void;
  onForgetRecent: (id: string) => void;
  onClearRecent: () => void;
}) {
  const [text, setText] = useState("");
  const submit = () => {
    const t = text.trim();
    if (t) onPasteText(t);
    else onOpenPicker();
  };

  return (
    <section className="pv-fade-in flex flex-col items-center gap-7 pb-6 pt-6 sm:pt-10">
      <EngineOrb state={orbState} progress={orbProgress} size={88} />
      <div className="flex flex-col items-center gap-2 text-center">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-[2.6rem] sm:leading-tight">
          What do you want to listen to?
        </h2>
        <p className="max-w-xl text-sm text-muted sm:text-base">
          Paste text, or drop a PDF, Word, PowerPoint, EPUB or Markdown file anywhere on
          this page. It is read aloud right here, on your device.
        </p>
      </div>

      <div className="w-full max-w-3xl rounded-[24px] bg-gradient-to-r from-accent via-border to-accent-bright p-[1.5px]">
        <div className="flex flex-col gap-3 rounded-[22.5px] bg-surface p-4 sm:p-5">
          <label htmlFor="pv-compose" className="sr-only">
            Text to read aloud
          </label>
          <textarea
            id="pv-compose"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                submit();
              }
            }}
            rows={3}
            placeholder="Paste a chapter, an article, your notes..."
            className="w-full resize-y bg-transparent text-base leading-relaxed text-text outline-none placeholder:text-muted/70 sm:text-lg"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={onOpenPicker}
                className="flex h-10 items-center gap-2 rounded-xl border border-border bg-bg px-3.5 text-sm text-text/85 transition-colors hover:border-accent hover:text-text"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M21.4 11.1 12.2 20.3a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
                </svg>
                Open file
              </button>
              <button
                onClick={() => onPasteText(SAMPLE)}
                className="flex h-10 items-center rounded-xl border border-border bg-bg px-3.5 text-sm text-text/85 transition-colors hover:border-accent hover:text-text"
              >
                Try a sample
              </button>
              {text && (
                <span className="font-mono text-xs text-muted">
                  {text.length.toLocaleString()} chars
                </span>
              )}
            </div>
            <button
              onClick={submit}
              disabled={extracting}
              className="flex h-11 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-bg transition-colors hover:bg-accent-bright disabled:opacity-50"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M7 4v16l13-8z" />
              </svg>
              {extracting ? "Reading file…" : text.trim() ? "Read this text" : "Choose a file"}
            </button>
          </div>
        </div>
      </div>

      {recent.length > 0 && (
        <div className="flex w-full max-w-5xl flex-col gap-3 pt-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium uppercase tracking-widest text-muted">
              Continue listening
            </h3>
            <button onClick={onClearRecent} className="text-xs text-muted hover:text-red-400">
              Clear list
            </button>
          </div>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
            {recent.map((r) => {
              const pct = Math.round(((r.lastIndex + 1) / Math.max(1, r.sentenceCount)) * 100);
              return (
                <li
                  key={r.fileId}
                  className="group relative flex items-center gap-3 rounded-2xl border border-border bg-surface p-4 transition hover:-translate-y-0.5 hover:border-accent"
                >
                  <span
                    aria-hidden
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
                    style={{ background: `conic-gradient(#3ddc97 ${pct * 3.6}deg, #243149 0deg)` }}
                  >
                    <span className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-surface font-mono text-[11px] text-accent-bright">
                      {pct}%
                    </span>
                  </span>
                  <button
                    onClick={onOpenPicker}
                    className="min-w-0 flex-1 text-left after:absolute after:inset-0 after:content-['']"
                    title="Choose this file again to pick up where you left off"
                  >
                    <span className="block truncate text-sm font-medium text-text">{r.name}</span>
                    <span className="block font-mono text-xs text-muted">
                      sentence {r.lastIndex + 1} / {r.sentenceCount}
                    </span>
                  </button>
                  <button
                    onClick={() => onForgetRecent(r.fileId)}
                    aria-label={`Forget ${r.name}`}
                    title="Forget this file's position and bookmarks"
                    className="relative z-[1] rounded-md p-1 text-muted opacity-60 hover:text-red-400 group-hover:opacity-100"
                  >
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted">
            File contents are never stored. Choose or drop the same file again to resume.
          </p>
        </div>
      )}
    </section>
  );
}
