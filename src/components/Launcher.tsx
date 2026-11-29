import { useState } from "react";
import type { FileMeta } from "../lib/store";
import { EngineOrb, type OrbState } from "./EngineOrb";
import { Kinetic } from "./ui/Kinetic";
import { Icon } from "./ui/Icon";

const SAMPLE = `# How PsyonVox works

PsyonVox reads documents aloud with an open-source voice model that runs entirely inside this browser tab.

Your files are never uploaded. Text is extracted on your device, turned into speech on your device, and played back from memory.

Use the arrow keys to move between sentences, the bracket keys to jump between sections, and the letter F to open the stage. Press N for the navigator, where you can search the whole document and jump straight to any word.`;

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
    <section className="flex flex-col items-center gap-8 pb-6 pt-6 sm:pt-12">
      <div className="pv-rise flex flex-col items-center gap-5 text-center">
        <EngineOrb state={orbState} progress={orbProgress} size={96} />
        <span className="pv-eyebrow">Private text to speech</span>
        <Kinetic
          as="h2"
          text="What do you want to listen to?"
          highlight="listen"
          className="pv-display m-0 max-w-3xl text-[2.1rem] leading-[1.05] text-white sm:text-[3.4rem]"
        />
        <p className="m-0 max-w-xl text-[15px] leading-relaxed text-muted sm:text-base">
          Paste text, or drop a PDF, Word, PowerPoint, EPUB or Markdown file anywhere on this page. A neural voice reads
          it aloud right here, on your device.
        </p>
      </div>

      <div className="pv-glass pv-edge pv-rise w-full max-w-3xl p-4 sm:p-5" data-spotlight style={{ animationDelay: "0.15s" }}>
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
          rows={4}
          placeholder="Paste a chapter, an article, your notes..."
          className="w-full resize-y bg-transparent text-base leading-relaxed text-text outline-none placeholder:text-dim sm:text-lg"
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={onOpenPicker} className="pv-ghost pv-sm">
              <Icon name="clip" size={16} />
              Open file
            </button>
            <button onClick={() => onPasteText(SAMPLE)} className="pv-ghost pv-sm">
              <Icon name="headphones" size={16} />
              Try a sample
            </button>
            {text && <span className="pv-micro text-dim">{text.length.toLocaleString()} chars · Ctrl+Enter</span>}
          </div>
          <button onClick={submit} disabled={extracting} className="pv-btn pv-arrow">
            {extracting ? "Reading file…" : text.trim() ? "Read this text" : "Choose a file"}
          </button>
        </div>
      </div>

      <ol className="pv-steps pv-rise" style={{ animationDelay: "0.3s" }} aria-label="How it works">
        <li>
          <Icon name="file" size={18} />
          <span>
            <b>Drop a file</b>
            <span>PDF, Word, PowerPoint, EPUB, Markdown or text</span>
          </span>
        </li>
        <li>
          <Icon name="cpu" size={18} />
          <span>
            <b>The voice runs here</b>
            <span>Kokoro-82M, inside this browser tab</span>
          </span>
        </li>
        <li>
          <Icon name="shield" size={18} />
          <span>
            <b>Nothing is uploaded</b>
            <span>Text and audio stay on this device</span>
          </span>
        </li>
      </ol>

      {recent.length > 0 && (
        <div className="flex w-full max-w-5xl flex-col gap-3 pt-2">
          <div className="flex items-center justify-between">
            <span className="pv-eyebrow">Continue listening</span>
            <button onClick={onClearRecent} className="pv-micro text-dim hover:text-danger">
              Clear list
            </button>
          </div>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
            {recent.map((r) => {
              const pct = Math.round(((r.lastIndex + 1) / Math.max(1, r.sentenceCount)) * 100);
              return (
                <li key={r.fileId} className="pv-glass pv-recent group" data-spotlight>
                  <span aria-hidden className="pv-ring" style={{ ["--p" as string]: pct / 100 }}>
                    <span>{pct}%</span>
                  </span>
                  <button
                    onClick={onOpenPicker}
                    className="min-w-0 flex-1 text-left after:absolute after:inset-0 after:content-['']"
                    title="Choose this file again to pick up where you left off"
                  >
                    <span className="block truncate text-sm font-semibold text-text">{r.name}</span>
                    <span className="pv-micro block text-dim">
                      sentence {r.lastIndex + 1} / {r.sentenceCount}
                    </span>
                  </button>
                  <button
                    onClick={() => onForgetRecent(r.fileId)}
                    aria-label={`Forget ${r.name}`}
                    title="Forget this file's position and bookmarks"
                    className="pv-icon-btn relative z-[1] h-8 w-8 opacity-70 hover:!text-danger group-hover:opacity-100"
                  >
                    <Icon name="x" size={15} />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-dim">File contents are never stored. Choose or drop the same file again to resume.</p>
        </div>
      )}
    </section>
  );
}
