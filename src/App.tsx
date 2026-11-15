import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTts } from "./hooks/useTts";
import { extractFile, extractText } from "./lib/extract";
import { segment } from "./lib/segment";
import {
  approxDownloadMB,
  probeWebGPU,
  resolvePair,
  type DevicePreference,
} from "./lib/device";
import { Reader, type TextSize } from "./components/Reader";
import { PlayerBar } from "./components/PlayerBar";
import { Settings } from "./components/Settings";
import { PrivacyPanel } from "./components/PrivacyPanel";
import { ShortcutsHelp } from "./components/ShortcutsHelp";
import { ACCEPT, type Block, type ExtractResult } from "./lib/extract";
import { linearSchedule } from "./lib/schedule";
import type { ExportMode } from "./lib/types";
import {
  DEFAULT_SPEECH_OPTIONS,
  mergeDict,
  toSpoken,
  type SpeechOptions,
} from "./lib/pronounce";
import {
  addBookmark,
  fileIdentity,
  getProgress,
  getSetting,
  listBookmarks,
  recentFiles,
  removeBookmark,
  removeRecent,
  saveProgress,
  setSetting,
  textIdentity,
  type Bookmark,
  type FileMeta,
} from "./lib/store";

/** Detect a metered / data-saver connection to warn before a big download. */
function isMetered(): boolean {
  const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!c && (c.saveData === true || /2g|3g/.test(c.effectiveType ?? ""));
}

export default function App() {
  const tts = useTts();
  const [pref, setPref] = useState<DevicePreference>("auto");
  const [fileName, setFileName] = useState("");
  const [docText, setDocText] = useState("");
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [extractNotices, setExtractNotices] = useState<string[]>([]);
  const [scanned, setScanned] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [webgpu, setWebgpu] = useState(false);
  const [webgpuProbed, setWebgpuProbed] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  // persistence
  const [fileId, setFileId] = useState<string | null>(null);
  const [fileMeta, setFileMeta] = useState<{ size: number; hash: string } | null>(null);
  const [resumeInfo, setResumeInfo] = useState<FileMeta | null>(null);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [recent, setRecent] = useState<FileMeta[]>([]);
  const metered = useMemo(() => isMetered(), []);

  // speech settings (persisted)
  const [speechOpts, setSpeechOpts] = useState<SpeechOptions>(DEFAULT_SPEECH_OPTIONS);
  const [includeCode, setIncludeCode] = useState(false);
  const [userTerms, setUserTerms] = useState<Record<string, string>>({});
  const [textSize, setTextSize] = useState<TextSize>("m");
  // Engine choice sticks across visits; once the model has loaded successfully
  // it is in Cache Storage, so later visits load it automatically (cheap).
  const [modelLoadedOnce, setModelLoadedOnce] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const loadSettings = useCallback(async () => {
    const [o, c, t, ts, ep, once] = await Promise.all([
      getSetting<SpeechOptions>("speechOpts", DEFAULT_SPEECH_OPTIONS),
      getSetting<boolean>("includeCode", false),
      getSetting<Record<string, string>>("userTerms", {}),
      getSetting<TextSize>("textSize", "m"),
      getSetting<DevicePreference>("enginePref", "auto"),
      getSetting<boolean>("modelLoadedOnce", false),
    ]);
    setSpeechOpts(o);
    setIncludeCode(c);
    setUserTerms(t);
    setTextSize(ts);
    setPref(ep);
    setModelLoadedOnce(once);
    setSettingsLoaded(true);
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (settingsLoaded) void setSetting("speechOpts", speechOpts);
  }, [speechOpts, settingsLoaded]);
  useEffect(() => {
    if (settingsLoaded) void setSetting("includeCode", includeCode);
  }, [includeCode, settingsLoaded]);
  useEffect(() => {
    if (settingsLoaded) void setSetting("userTerms", userTerms);
  }, [userTerms, settingsLoaded]);
  useEffect(() => {
    if (settingsLoaded) void setSetting("textSize", textSize);
  }, [textSize, settingsLoaded]);
  useEffect(() => {
    if (settingsLoaded) void setSetting("enginePref", pref);
  }, [pref, settingsLoaded]);
  useEffect(() => {
    if (tts.phase === "ready" && !modelLoadedOnce) {
      setModelLoadedOnce(true);
      void setSetting("modelLoadedOnce", true);
    }
  }, [tts.phase, modelLoadedOnce]);

  const dict = useMemo(() => mergeDict(userTerms), [userTerms]);

  // Real capability probe — navigator.gpu can exist without a working adapter.
  useEffect(() => {
    let alive = true;
    void probeWebGPU().then((ok) => {
      if (!alive) return;
      setWebgpu(ok);
      setWebgpuProbed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const resolved = resolvePair(pref, webgpu);

  // Auto-load on return visits: the model is already cached, so this costs a
  // few seconds of CPU, not a download. Skipped on metered connections in case
  // the cache was evicted, and never repeated within a session.
  const autoLoadedRef = useRef(false);
  const { loadModel, phase } = tts;
  useEffect(() => {
    if (autoLoadedRef.current) return;
    if (!settingsLoaded || !webgpuProbed || !modelLoadedOnce || metered) return;
    if (phase !== "idle") return;
    autoLoadedRef.current = true;
    loadModel(resolvePair(pref, webgpu));
  }, [settingsLoaded, webgpuProbed, modelLoadedOnce, metered, phase, pref, webgpu, loadModel]);
  const segments = useMemo(() => segment(blocks), [blocks]);
  const spoken = useMemo(
    () => segments.map((s) => toSpoken(s, dict, speechOpts, includeCode)),
    [segments, dict, speechOpts, includeCode],
  );
  const { updateSpoken } = tts;
  useEffect(() => {
    updateSpoken(spoken);
  }, [spoken, updateSpoken]);
  const schedule = useMemo(() => linearSchedule(segments.length), [segments.length]);
  const canPlay = tts.currentSentence >= 0 || tts.durations.some((d) => d != null);

  // export config
  const [bitrate, setBitrate] = useState(96);
  const [exportMode, setExportMode] = useState<ExportMode>("single");
  const docTitle = useMemo(() => fileName.replace(/\.[^.]+$/, "") || "psyonvox", [fileName]);
  const sections = useMemo(() => {
    const out: { startIndex: number; title: string }[] = [];
    let last = -1;
    for (const s of segments) {
      if (s.section !== last) {
        last = s.section;
        out.push({
          startIndex: s.index,
          title: s.kind === "heading" ? s.text : `Section ${s.section + 1}`,
        });
      }
    }
    return out;
  }, [segments]);
  // Elapsed / total audio seconds. Durations are exact once a sentence is
  // generated; the ungenerated tail is estimated from the observed
  // seconds-per-character rate (marked as estimated for the "~" prefix).
  const timeInfo = useMemo(() => {
    if (segments.length === 0) return null;
    let knownDur = 0;
    let knownChars = 0;
    for (let i = 0; i < segments.length; i++) {
      const d = tts.durations[i];
      if (d != null) {
        knownDur += d;
        knownChars += spoken[i].length;
      }
    }
    const rate = knownChars > 0 ? knownDur / knownChars : 0.065; // s per char
    let total = 0;
    let elapsed = 0;
    let estimated = false;
    for (let i = 0; i < segments.length; i++) {
      let d = tts.durations[i];
      if (d == null) {
        d = spoken[i].length * rate;
        estimated = true;
      }
      total += d;
      if (tts.currentSentence >= 0 && i < tts.currentSentence) elapsed += d;
    }
    if (tts.currentSentence >= 0) elapsed += tts.currentTime;
    return { elapsed, total, estimated };
  }, [segments, spoken, tts.durations, tts.currentSentence, tts.currentTime]);

  const wordCount = useMemo(
    () => (docText ? docText.replace(/\s+/g, " ").trim().split(" ").length : 0),
    [docText],
  );

  // Load recent-files list on mount.
  useEffect(() => {
    void recentFiles().then(setRecent);
  }, []);

  const stopTts = tts.stop;
  // Shared document-ingest path for files and pasted text: identical identity,
  // resume, bookmarks, and notice handling for both sources.
  const ingest = useCallback(
    async (
      name: string,
      size: number,
      identity: Promise<{ fileId: string; hash: string }>,
      extraction: Promise<ExtractResult>,
    ) => {
      stopTts(); // kill the previous document's audio + queue before switching
      setFileError(null);
      setExtractNotices([]);
      setScanned(false);
      setExtracting(true);
      setFileName(name);
      setResumeInfo(null);
      setBookmarks([]);
      try {
        const [{ fileId: id, hash }, res] = await Promise.all([identity, extraction]);
        if (res.blocks.length === 0 && !res.likelyScanned) {
          throw new Error("No readable text was found in this document.");
        }
        setDocText(res.text);
        setBlocks(res.blocks);
        setFileId(id);
        setFileMeta({ size, hash });
        setExtractNotices(res.notices ?? []);
        if (res.likelyScanned) setScanned(true);
        // Prior progress / bookmarks for this exact document.
        const count = segment(res.blocks).length;
        const [progress, bms] = await Promise.all([getProgress(id), listBookmarks(id)]);
        const stale = !!progress && progress.sentenceCount !== count;
        if (progress && !stale && progress.lastIndex > 0) setResumeInfo(progress);
        if (stale) {
          setExtractNotices((n) => [
            ...n,
            "Your saved position for this document came from an older version and was reset.",
          ]);
        }
        setBookmarks(bms.map((b) => ({ ...b, index: Math.min(b.index, Math.max(0, count - 1)) })));
      } catch (err) {
        setFileError((err as Error).message ?? "Could not read that document.");
        setDocText("");
        setBlocks([]);
      } finally {
        setExtracting(false);
      }
    },
    [stopTts],
  );

  const onFile = useCallback(
    (file: File) => ingest(file.name, file.size, fileIdentity(file), extractFile(file)),
    [ingest],
  );

  // Pasted-text input (toggle inside the dropzone).
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const onPasteSubmit = useCallback(() => {
    const text = pasteText.trim();
    if (!text) return;
    const firstLine = text.split(/\n/)[0].replace(/^#{1,6}\s*/, "").trim();
    const name = firstLine ? `Pasted: ${firstLine.slice(0, 48)}` : "Pasted text";
    setPasteOpen(false);
    void ingest(name, text.length, textIdentity(text), extractText(text));
  }, [pasteText, ingest]);

  // Persist resume position as the active sentence advances (debounced).
  useEffect(() => {
    if (!fileId || !fileMeta || tts.currentSentence < 0 || segments.length === 0) return;
    const t = setTimeout(() => {
      void saveProgress({
        fileId,
        name: fileName,
        size: fileMeta.size,
        hash: fileMeta.hash,
        sentenceCount: segments.length,
        lastIndex: tts.currentSentence,
        updatedAt: Date.now(),
      }).then(() => recentFiles().then(setRecent));
    }, 800);
    return () => clearTimeout(t);
  }, [tts.currentSentence, fileId, fileMeta, fileName, segments.length]);

  // Tab title follows the document so it is findable among many tabs.
  useEffect(() => {
    document.title = fileName ? `${fileName} · PsyonVox` : "PsyonVox: Read Aloud";
  }, [fileName]);

  // Closing the tab mid-export silently throws away minutes of generation.
  useEffect(() => {
    if (!tts.exporting) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [tts.exporting]);

  // Media Session metadata (title on the lock screen).
  useEffect(() => {
    if ("mediaSession" in navigator && fileName) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: fileName,
        artist: "PsyonVox",
        album: "Read aloud",
      });
    }
  }, [fileName]);

  const onBookmark = useCallback(async () => {
    if (!fileId || tts.currentSentence < 0) return;
    const seg = segments[tts.currentSentence];
    await addBookmark({
      fileId,
      index: tts.currentSentence,
      label: seg ? seg.text.slice(0, 60) : `Sentence ${tts.currentSentence + 1}`,
      createdAt: Date.now(),
    });
    setBookmarks(await listBookmarks(fileId));
  }, [fileId, tts.currentSentence, segments]);

  const onForgetRecent = useCallback(async (id: string) => {
    await removeRecent(id);
    setRecent(await recentFiles());
    if (id === fileId) {
      setResumeInfo(null);
      setBookmarks([]);
    }
  }, [fileId]);

  // After "Clear saved data": drop in-memory copies of everything persisted.
  const onDataCleared = useCallback(() => {
    setRecent([]);
    setResumeInfo(null);
    setBookmarks([]);
    setUserTerms({});
    setSpeechOpts(DEFAULT_SPEECH_OPTIONS);
    setIncludeCode(false);
    setTextSize("m");
    // modelLoadedOnce stays as-is in memory: the model really is loaded, and
    // leaving the state untouched means the flag is not written back to the
    // freshly cleared store, so the next visit asks before loading.
  }, []);

  const onRemoveBookmark = useCallback(
    async (id?: number) => {
      if (id == null || !fileId) return;
      await removeBookmark(id);
      setBookmarks(await listBookmarks(fileId));
    },
    [fileId],
  );

  const onAddTerm = useCallback((term: string, say: string) => {
    setUserTerms((prev) => ({ ...prev, [term]: say }));
  }, []);
  const onRemoveTerm = useCallback((term: string) => {
    setUserTerms((prev) => {
      const next = { ...prev };
      delete next[term];
      return next;
    });
  }, []);

  const [dragOver, setDragOver] = useState(false);
  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer.files?.[0];
      if (f) void onFile(f);
    },
    [onFile],
  );

  // A file dropped outside the dropzone would otherwise navigate the tab away
  // and lose all app state — swallow drops everywhere else.
  useEffect(() => {
    const prevent = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);

  // ---- keyboard shortcuts (space, ←/→ sentence, [ / ] section, R rewind,
  //      B bookmark, ? help) ----
  const { toggle, nextSentence, prevSentence, jumpSection, rewind } = tts;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA")
        return;
      if (e.key === "?") {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser chords alone
      switch (e.code) {
        case "Space":
          e.preventDefault();
          toggle();
          break;
        case "ArrowRight":
          e.preventDefault();
          nextSentence();
          break;
        case "ArrowLeft":
          e.preventDefault();
          prevSentence();
          break;
        case "BracketRight":
          e.preventDefault();
          jumpSection(1);
          break;
        case "BracketLeft":
          e.preventDefault();
          jumpSection(-1);
          break;
        case "KeyR":
          e.preventDefault();
          rewind(10);
          break;
        case "KeyB":
          e.preventDefault();
          void onBookmark();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, nextSentence, prevSentence, jumpSection, rewind, onBookmark]);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border bg-surface/60">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div>
            <h1 className="font-mono text-xl font-semibold tracking-tight">
              <span className="text-accent">Psyon</span>
              <span className="text-text">Vox</span>
            </h1>
            <p className="text-xs text-muted">
              Reads your documents aloud, 100% in your browser. Files never leave
              your device.
            </p>
          </div>
          <EngineBadge
            ready={tts.phase === "ready"}
            device={resolved.device}
            dtype={resolved.dtype}
          />
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
        {/* Model / engine panel */}
        {tts.phase !== "ready" && (
          <section className="mb-6 rounded-lg border border-border bg-surface p-4">
            <h2 className="mb-1 text-sm font-semibold">Voice model</h2>
            <p className="mb-3 text-sm text-muted">
              First load downloads the Kokoro-82M model (~{approxDownloadMB(resolved)} MB)
              once, then it's cached on this device.{" "}
              {webgpu
                ? "WebGPU detected."
                : "WebGPU not detected, so the wasm path is used."}
            </p>
            {metered && (
              <p className="mb-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-400">
                You appear to be on a metered / data-saver connection. Consider the
                <span className="font-medium"> wasm lite (q4, ~45 MB)</span> engine
                below to save data.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted">Engine</span>
                <select
                  value={pref}
                  disabled={tts.phase === "loading-model"}
                  onChange={(e) => setPref(e.target.value as DevicePreference)}
                  className="rounded-md border border-border bg-bg px-2 py-1.5 outline-none focus:border-accent disabled:opacity-50"
                >
                  <option value="auto">Auto {webgpu ? "(WebGPU)" : "(wasm)"}</option>
                  <option value="webgpu">WebGPU · fp32 · ~330 MB</option>
                  <option value="wasm">wasm · q8 · ~90 MB</option>
                  <option value="wasm-lite">wasm lite · q4 · ~45 MB</option>
                </select>
              </label>
              <button
                onClick={() => tts.loadModel(resolved)}
                disabled={tts.phase === "loading-model"}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg transition-colors hover:bg-accent-bright disabled:opacity-50"
              >
                {tts.phase === "loading-model"
                  ? modelLoadedOnce
                    ? "Loading cached model…"
                    : "Loading…"
                  : "Load voice model"}
              </button>
            </div>

            {tts.download && (
              <div className="mt-4">
                <div className="mb-1 flex justify-between font-mono text-xs text-muted">
                  <span>
                    Downloading model · ~{tts.download.totalMB || approxDownloadMB(resolved)} MB
                  </span>
                  <span>{Math.round(tts.download.progress * 100)}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Model download progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(tts.download.progress * 100)}
                  className="h-2 overflow-hidden rounded-full bg-bg"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-200"
                    style={{ width: `${Math.round(tts.download.progress * 100)}%` }}
                  />
                </div>
              </div>
            )}
            {tts.notice && (
              <p className="mt-3 text-sm text-amber-400">{tts.notice}</p>
            )}
            {tts.phase === "error" && tts.error && (
              <p className="mt-3 text-sm text-red-400">Error: {tts.error}</p>
            )}
          </section>
        )}

        {/* Runtime errors after the model is ready (generation / export). The
            model panel above is hidden by then, so they need their own home. */}
        {tts.phase === "ready" && tts.error && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-3 rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-sm text-red-300"
          >
            <span className="flex-1">{tts.error}</span>
            <button
              onClick={tts.clearError}
              aria-label="Dismiss error"
              className="text-red-300/70 hover:text-red-200"
            >
              ✕
            </button>
          </div>
        )}

        {/* File input */}
        <section
          onDrop={onDrop}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={(e) => {
            // Ignore leave events fired when moving over child elements.
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`mb-6 cursor-pointer rounded-lg border border-dashed p-6 text-center transition-colors ${
            dragOver
              ? "border-accent bg-accent/10"
              : "border-border bg-surface/40 hover:border-accent/50"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
            }}
          />
          <p className="mb-4 text-base text-text">
            Drop a document here to read it aloud
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="rounded-md border border-accent px-4 py-2 text-sm font-medium text-accent transition-colors hover:bg-accent hover:text-bg"
            >
              Choose a file
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setPasteOpen((v) => !v);
              }}
              aria-expanded={pasteOpen}
              className="rounded-md border border-border px-4 py-2 text-sm text-muted transition-colors hover:border-accent hover:text-accent"
            >
              {pasteOpen ? "Hide paste box" : "Paste text instead"}
            </button>
          </div>
          <p className="mt-4 text-xs text-muted">
            PDF · Markdown · TXT · Word · PowerPoint · EPUB · pasted text
          </p>
          {fileName && (
            <p className="mt-3 font-mono text-xs text-muted">
              {extracting ? "Extracting… " : ""}
              {fileName}
            </p>
          )}
          {scanned && (
            <p className="mt-3 text-sm text-amber-400">
              This PDF has little or no selectable text. It looks scanned
              (image-only), and OCR isn't available yet, so there's nothing to
              read aloud.
            </p>
          )}
          {extractNotices.map((n) => (
            <p key={n} className="mt-3 text-sm text-amber-400">
              ⚠ {n}
            </p>
          ))}
          {fileError && <p className="mt-3 text-sm text-red-400">{fileError}</p>}
        </section>

        {/* Paste-text panel (kept outside the dropzone so clicks and drops
            inside it never trigger the file picker) */}
        {pasteOpen && (
          <section className="mb-6 rounded-lg border border-border bg-surface/60 p-4">
            <h3 className="mb-2 font-mono text-xs uppercase tracking-wide text-muted">
              Paste text
            </h3>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Paste anything here: notes, an article, a study guide. Markdown is detected automatically."
              rows={8}
              className="w-full resize-y rounded-md border border-border bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent"
            />
            <div className="mt-3 flex items-center gap-3">
              <button
                onClick={onPasteSubmit}
                disabled={!pasteText.trim() || extracting}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg transition-colors hover:bg-accent-bright disabled:opacity-50"
              >
                Read this text
              </button>
              <button
                onClick={() => {
                  setPasteOpen(false);
                  setPasteText("");
                }}
                className="rounded-md border border-border px-3 py-2 text-sm text-muted transition-colors hover:border-accent hover:text-text"
              >
                Cancel
              </button>
              <span className="ml-auto font-mono text-xs text-muted">
                {pasteText.length.toLocaleString()} chars
              </span>
            </div>
          </section>
        )}

        {/* Recent files (resume when reopened — file contents aren't stored) */}
        {!docText && recent.length > 0 && (
          <section className="mb-6 rounded-lg border border-border bg-surface/60 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-mono text-xs uppercase tracking-wide text-muted">
                Recent files
              </h3>
              <button
                onClick={() => void Promise.all(recent.map((r) => onForgetRecent(r.fileId)))}
                className="text-xs text-muted hover:text-red-400"
              >
                Clear list
              </button>
            </div>
            <ul className="flex flex-col gap-1 text-sm">
              {recent.map((r) => (
                <li key={r.fileId} className="flex items-center justify-between gap-3">
                  <span className="truncate text-text/80">{r.name}</span>
                  <span className="flex items-center gap-3 whitespace-nowrap font-mono text-xs text-muted">
                    sentence {r.lastIndex + 1} / {r.sentenceCount}
                    <button
                      onClick={() => void onForgetRecent(r.fileId)}
                      aria-label={`Forget ${r.name}`}
                      title="Forget this file's position and bookmarks"
                      className="text-muted hover:text-red-400"
                    >
                      ✕
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">
              Choose or drop the same file again to pick up where you left off.
              File contents are never stored.
            </p>
          </section>
        )}

        {/* Settings */}
        {docText && !scanned && (
          <Settings
            opts={speechOpts}
            onOpts={setSpeechOpts}
            includeCode={includeCode}
            onIncludeCode={setIncludeCode}
            userTerms={userTerms}
            onAddTerm={onAddTerm}
            onRemoveTerm={onRemoveTerm}
            textSize={textSize}
            onTextSize={setTextSize}
          />
        )}

        {/* Read-aloud trigger */}
        {docText && !scanned && (
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <button
              onClick={() => tts.speak(segments, spoken, schedule, tts.voice)}
              disabled={tts.phase !== "ready" || tts.generating}
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg transition-colors hover:bg-accent-bright disabled:opacity-50"
            >
              {tts.generating ? "Reading…" : "▶ Read aloud"}
            </button>
            {resumeInfo && resumeInfo.lastIndex < segments.length && tts.phase === "ready" && !tts.generating && (
              <button
                onClick={() =>
                  tts.speak(
                    segments,
                    spoken,
                    linearSchedule(segments.length),
                    tts.voice,
                    resumeInfo.lastIndex,
                  )
                }
                className="rounded-md border border-accent px-4 py-2 text-sm font-medium text-accent transition-colors hover:bg-accent hover:text-bg"
              >
                ⤾ Resume at sentence {resumeInfo.lastIndex + 1}
              </button>
            )}
            <button
              onClick={() => void onBookmark()}
              disabled={tts.currentSentence < 0}
              className="rounded-md border border-border px-3 py-2 text-sm text-muted transition-colors hover:border-accent hover:text-text disabled:opacity-40"
            >
              ＋ Bookmark
            </button>
            {tts.phase !== "ready" && (
              <span className="text-xs text-muted">Load the voice model first.</span>
            )}
            <span className="font-mono text-xs text-muted">
              {wordCount.toLocaleString()} words · {segments.length.toLocaleString()}{" "}
              sentences
            </span>
          </div>
        )}

        {/* Export to MP3 */}
        {docText && !scanned && (
          <section className="mb-6 rounded-lg border border-border bg-surface/60 p-4">
            <h3 className="mb-3 font-mono text-xs uppercase tracking-wide text-muted">
              Export to MP3
            </h3>
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted">Format</span>
                <select
                  value={exportMode}
                  onChange={(e) => setExportMode(e.target.value as ExportMode)}
                  disabled={tts.exporting}
                  className="rounded-md border border-border bg-bg px-2 py-1.5 outline-none focus:border-accent disabled:opacity-50"
                >
                  <option value="single">Single MP3 (whole document)</option>
                  <option value="chapters">Single MP3 + chapter markers</option>
                  <option value="zip">One MP3 per section (ZIP)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted">Bitrate</span>
                <select
                  value={bitrate}
                  onChange={(e) => setBitrate(Number(e.target.value))}
                  disabled={tts.exporting}
                  className="rounded-md border border-border bg-bg px-2 py-1.5 outline-none focus:border-accent disabled:opacity-50"
                >
                  <option value={64}>64 kbps (small, fine for voice)</option>
                  <option value={96}>96 kbps</option>
                  <option value={128}>128 kbps</option>
                </select>
              </label>
              {tts.exporting ? (
                <button
                  onClick={tts.cancelExport}
                  className="rounded-md border border-red-400/50 px-4 py-2 text-sm font-medium text-red-400 transition-colors hover:bg-red-400/10"
                >
                  Cancel
                </button>
              ) : (
                <button
                  onClick={() =>
                    tts.exportAudio(spoken, tts.voice, {
                      bitrate,
                      mode: exportMode,
                      sections,
                      docTitle,
                    })
                  }
                  disabled={tts.phase !== "ready"}
                  className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg transition-colors hover:bg-accent-bright disabled:opacity-50"
                >
                  Export
                </button>
              )}
            </div>

            {tts.exporting && tts.exportProgress && (
              <div className="mt-4">
                <div className="mb-1 flex justify-between font-mono text-xs text-muted">
                  <span>
                    Generating audio · {tts.exportProgress.done}/
                    {tts.exportProgress.total} sentences
                  </span>
                  <span>
                    {Math.round(
                      (tts.exportProgress.done / Math.max(1, tts.exportProgress.total)) * 100,
                    )}
                    %
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Export progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(
                    (tts.exportProgress.done / Math.max(1, tts.exportProgress.total)) * 100,
                  )}
                  className="h-2 overflow-hidden rounded-full bg-bg"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-200"
                    style={{
                      width: `${Math.round(
                        (tts.exportProgress.done / Math.max(1, tts.exportProgress.total)) * 100,
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <p className="mt-3 text-xs text-muted">
              {exportMode === "chapters"
                ? "Chapter markers (ID3 CHAP) are honored by some players and ignored by others. Use the per-section ZIP if your player skips them."
                : exportMode === "zip"
                  ? "One MP3 per detected section, bundled in a ZIP: the always-works way to get chapters."
                  : "Regenerates the whole document as one MP3 at full speed (independent of the player)."}
            </p>
          </section>
        )}

        {/* Bookmarks */}
        {docText && bookmarks.length > 0 && (
          <div className="mb-4 rounded-lg border border-border bg-surface/60 p-3">
            <h3 className="mb-2 font-mono text-xs uppercase tracking-wide text-muted">
              Bookmarks
            </h3>
            <ul className="flex flex-col gap-1">
              {bookmarks.map((bm) => (
                <li key={bm.id} className="flex items-center gap-2 text-sm">
                  <button
                    onClick={() => tts.seekToSentence(bm.index)}
                    className="flex-1 truncate text-left text-text/80 hover:text-accent-bright"
                    title={bm.label}
                  >
                    <span className="font-mono text-xs text-muted">
                      #{bm.index + 1}
                    </span>{" "}
                    {bm.label}
                  </button>
                  <button
                    onClick={() => void onRemoveBookmark(bm.id)}
                    aria-label="Remove bookmark"
                    className="text-muted hover:text-red-400"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {tts.phase === "ready" && tts.notice && (
          <p className="mb-4 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-400">{tts.notice}</p>
        )}

        {/* Sentences the TTS engine couldn't voice (replaced with silence) */}
        {tts.failedSentences.length > 0 && (
          <p className="mb-4 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-400">
            {tts.failedSentences.length} sentence
            {tts.failedSentences.length === 1 ? "" : "s"} could not be voiced and{" "}
            {tts.failedSentences.length === 1 ? "was" : "were"} replaced with a
            short pause (first at sentence {Math.min(...tts.failedSentences) + 1}).
            The text is still shown in the reader.
          </p>
        )}

        {/* Reader */}
        <section className="rounded-lg border border-border bg-surface p-5">
          <Reader
            segments={segments}
            durations={tts.durations}
            currentSentence={tts.currentSentence}
            currentTime={tts.currentTime}
            textSize={textSize}
            onSentenceClick={tts.seekToSentence}
          />
        </section>

        <PrivacyPanel modelReady={tts.phase === "ready"} onDataCleared={onDataCleared} />
      </main>

      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />

      <PlayerBar
        isPlaying={tts.isPlaying}
        buffering={tts.buffering}
        generating={tts.generating}
        canPlay={canPlay}
        speed={tts.speed}
        voice={tts.voice}
        currentSentence={tts.currentSentence}
        total={segments.length}
        elapsedSec={timeInfo?.elapsed ?? 0}
        totalSec={timeInfo?.total ?? 0}
        timeEstimated={timeInfo?.estimated ?? false}
        onToggle={tts.toggle}
        onPrev={tts.prevSentence}
        onNext={tts.nextSentence}
        onPrevSection={() => tts.jumpSection(-1)}
        onNextSection={() => tts.jumpSection(1)}
        onRewind={() => tts.rewind(10)}
        onSpeed={tts.setSpeed}
        onVoice={tts.changeVoice}
        onHelp={() => setHelpOpen(true)}
      />
    </div>
  );
}

function EngineBadge({
  ready,
  device,
  dtype,
}: {
  ready: boolean;
  device: string;
  dtype: string;
}) {
  return (
    <span
      className={`rounded-full border px-3 py-1 font-mono text-xs ${
        ready
          ? "border-accent/40 bg-accent/10 text-accent-bright"
          : "border-border bg-bg text-muted"
      }`}
    >
      {ready ? "● " : "○ "}
      {device} · {dtype}
    </span>
  );
}
