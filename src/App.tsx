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
import { EngineOrb, type OrbState } from "./components/EngineOrb";
import { Launcher } from "./components/Launcher";
import { DocMap } from "./components/DocMap";
import { FocusView } from "./components/FocusView";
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

  // Pasted text from the launcher's compose box.
  const onPasteText = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      const firstLine = text.split(/\n/)[0].replace(/^#{1,6}\s*/, "").trim();
      const name = firstLine ? `Pasted: ${firstLine.slice(0, 48)}` : "Pasted text";
      void ingest(name, text.length, textIdentity(text), extractText(text));
    },
    [ingest],
  );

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

  // Files can be dropped anywhere on the page. A full-page overlay confirms
  // the drop target; drops are always swallowed so the tab never navigates
  // away and loses state.
  const [dragOver, setDragOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragOver(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragOver(false);
    };
    const onOver = (e: DragEvent) => e.preventDefault();
    const onDropAny = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragOver(false);
      const f = e.dataTransfer?.files?.[0];
      if (f) void onFile(f);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDropAny);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDropAny);
    };
  }, [onFile]);

  // Layout toggles: focus mode (session only) and the document map (persisted).
  const [focusOn, setFocusOn] = useState(false);
  const [showMap, setShowMap] = useState(true);
  useEffect(() => {
    void getSetting<boolean>("showMap", true).then(setShowMap);
  }, []);
  const toggleMap = useCallback(() => {
    setShowMap((v) => {
      void setSetting("showMap", !v);
      return !v;
    });
  }, []);
  const hasDoc = !!docText && !scanned && segments.length > 0;
  useEffect(() => {
    if (!hasDoc) setFocusOn(false);
  }, [hasDoc]);

  const onNewDocument = useCallback(() => {
    stopTts();
    setFocusOn(false);
    setDocText("");
    setBlocks([]);
    setFileName("");
    setFileId(null);
    setFileMeta(null);
    setResumeInfo(null);
    setBookmarks([]);
    setExtractNotices([]);
    setScanned(false);
    setFileError(null);
  }, [stopTts]);

  // ---- keyboard shortcuts (space, ←/→ sentence, [ / ] section, R rewind,
  //      B bookmark, F focus, M map, ? help) ----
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
        case "KeyF":
          if (!hasDoc) break;
          e.preventDefault();
          setFocusOn((v) => !v);
          break;
        case "KeyM":
          if (!hasDoc) break;
          e.preventDefault();
          toggleMap();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, nextSentence, prevSentence, jumpSection, rewind, onBookmark, hasDoc, toggleMap]);

  // Engine orb state, shared by the launcher, model panel and player dock.
  const orbState: OrbState =
    tts.phase === "error"
      ? "error"
      : tts.phase === "loading-model"
        ? "loading"
        : tts.phase !== "ready"
          ? "off"
          : tts.buffering
            ? "buffering"
            : tts.isPlaying
              ? "speaking"
              : "ready";
  const orbProgress = tts.download ? tts.download.progress : undefined;

  const currentSectionTitle = useMemo(() => {
    let title = sections[0]?.title ?? "";
    for (const s of sections) {
      if (s.startIndex <= Math.max(0, tts.currentSentence)) title = s.title;
      else break;
    }
    return title;
  }, [sections, tts.currentSentence]);
  const bookmarkIndices = useMemo(() => bookmarks.map((b) => b.index), [bookmarks]);
  const exportPct = tts.exportProgress
    ? Math.round((tts.exportProgress.done / Math.max(1, tts.exportProgress.total)) * 100)
    : 0;

  return (
    <div className="flex min-h-screen flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
          e.target.value = ""; // allow choosing the same file again
        }}
      />

      <header className="border-b border-border/70">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <h1 className="m-0">
          <button
            onClick={hasDoc ? onNewDocument : undefined}
            disabled={!hasDoc}
            className="flex items-center gap-3 text-left disabled:cursor-default"
            title={hasDoc ? "Back to the start screen" : undefined}
          >
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-[9px] border border-border bg-surface text-xl font-bold text-accent">
              Ψ
            </span>
            <span>
              <span className="block font-mono text-lg font-semibold tracking-tight">
                <span className="text-accent">Psyon</span>
                <span className="text-text">Vox</span>
              </span>
              <span className="block text-xs font-normal text-muted">
                Reads your documents aloud, 100% in your browser.
              </span>
            </span>
          </button>
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-accent/30 bg-accent/10 px-3 py-1 font-mono text-xs text-accent-bright">
              On-device · nothing uploaded
            </span>
            <EngineBadge
              ready={tts.phase === "ready"}
              device={resolved.device}
              dtype={resolved.dtype}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        {/* Model / engine panel */}
        {tts.phase !== "ready" && (
          <section className="mx-auto mb-6 flex max-w-3xl gap-4 rounded-2xl border border-border bg-surface p-4">
            <EngineOrb state={orbState} progress={orbProgress} size={44} className="mt-0.5" />
            <div className="min-w-0 flex-1">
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
                  className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg transition-colors hover:bg-accent-bright disabled:opacity-50"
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
              {tts.notice && <p className="mt-3 text-sm text-amber-400">{tts.notice}</p>}
              {tts.phase === "error" && tts.error && (
                <p className="mt-3 text-sm text-red-400">Error: {tts.error}</p>
              )}
            </div>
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

        {/* Extraction status and problems */}
        {(extracting || scanned || fileError || extractNotices.length > 0) && (
          <div className="mx-auto mb-6 flex max-w-3xl flex-col gap-2" aria-live="polite">
            {extracting && (
              <p className="font-mono text-xs text-muted">Extracting… {fileName}</p>
            )}
            {scanned && (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-400">
                This PDF has little or no selectable text. It looks scanned
                (image-only), and OCR isn't available yet, so there's nothing to
                read aloud.
              </p>
            )}
            {extractNotices.map((n) => (
              <p
                key={n}
                className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-400"
              >
                ⚠ {n}
              </p>
            ))}
            {fileError && (
              <p className="rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-sm text-red-300">
                {fileError}
              </p>
            )}
          </div>
        )}

        {!hasDoc ? (
          <Launcher
            orbState={orbState}
            orbProgress={orbProgress}
            extracting={extracting}
            recent={recent}
            onOpenPicker={() => fileInputRef.current?.click()}
            onPasteText={onPasteText}
            onForgetRecent={(id) => void onForgetRecent(id)}
            onClearRecent={() => void Promise.all(recent.map((r) => onForgetRecent(r.fileId)))}
          />
        ) : (
          <div className="pv-fade-in">
            {/* Document header: title, counts, and the main actions */}
            <section className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-border bg-surface/70 p-4">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base font-semibold" title={fileName}>
                  {fileName}
                </h2>
                <p className="font-mono text-xs text-muted">
                  {wordCount.toLocaleString()} words · {segments.length.toLocaleString()}{" "}
                  sentences · {sections.length} section{sections.length === 1 ? "" : "s"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => tts.speak(segments, spoken, schedule, tts.voice)}
                  disabled={tts.phase !== "ready" || tts.generating}
                  title={tts.phase !== "ready" ? "Load the voice model first" : undefined}
                  className="flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-bg transition-colors hover:bg-accent-bright disabled:opacity-50"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <path d="M7 4v16l13-8z" />
                  </svg>
                  {tts.generating ? "Reading…" : "Read aloud"}
                </button>
                {resumeInfo &&
                  resumeInfo.lastIndex < segments.length &&
                  tts.phase === "ready" &&
                  !tts.generating && (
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
                      className="h-10 rounded-xl border border-accent px-4 text-sm font-medium text-accent transition-colors hover:bg-accent hover:text-bg"
                    >
                      Resume at sentence {resumeInfo.lastIndex + 1}
                    </button>
                  )}
                <button
                  onClick={() => void onBookmark()}
                  disabled={tts.currentSentence < 0}
                  title="Bookmark the current sentence ( B )"
                  className="h-10 rounded-xl border border-border px-3 text-sm text-muted transition-colors hover:border-accent hover:text-text disabled:opacity-40"
                >
                  Bookmark
                </button>
                <button
                  onClick={() => setFocusOn(true)}
                  title="Focus mode ( F )"
                  className="h-10 rounded-xl border border-border px-3 text-sm text-muted transition-colors hover:border-accent hover:text-text"
                >
                  Focus
                </button>
                <button
                  onClick={toggleMap}
                  aria-pressed={showMap}
                  title="Document map ( M )"
                  className={`hidden h-10 rounded-xl border px-3 text-sm transition-colors lg:block ${
                    showMap
                      ? "border-accent/60 bg-accent/10 text-accent-bright"
                      : "border-border text-muted hover:border-accent hover:text-text"
                  }`}
                >
                  Map
                </button>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="h-10 rounded-xl border border-border px-3 text-sm text-muted transition-colors hover:border-accent hover:text-text"
                >
                  Open another
                </button>
              </div>
            </section>

            {tts.phase === "ready" && tts.notice && (
              <p className="mb-4 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-400">
                {tts.notice}
              </p>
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

            <div
              className={`grid items-start gap-6 ${
                showMap ? "lg:grid-cols-[minmax(0,1fr)_300px]" : ""
              }`}
            >
              <div className="min-w-0">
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

                {/* Export to MP3 (collapsed by default; opens itself while exporting) */}
                <details
                  className="group mb-6 rounded-lg border border-border bg-surface/60"
                  open={tts.exporting || undefined}
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3">
                    <span className="font-mono text-xs uppercase tracking-wide text-muted">
                      Export to MP3
                    </span>
                    <span className="font-mono text-xs text-muted">
                      {tts.exporting ? `${exportPct}%` : <span className="group-open:rotate-180 inline-block">▾</span>}
                    </span>
                  </summary>
                  <div className="px-4 pb-4">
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
                          <span>{exportPct}%</span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label="Export progress"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={exportPct}
                          className="h-2 overflow-hidden rounded-full bg-bg"
                        >
                          <div
                            className="h-full rounded-full bg-accent transition-[width] duration-200"
                            style={{ width: `${exportPct}%` }}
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
                  </div>
                </details>

                {/* Bookmarks */}
                {bookmarks.length > 0 && (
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
                            <span className="font-mono text-xs text-muted">#{bm.index + 1}</span>{" "}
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

                {/* Reader */}
                <section className="rounded-2xl border border-border bg-surface p-5 sm:p-7">
                  <Reader
                    segments={segments}
                    durations={tts.durations}
                    currentSentence={tts.currentSentence}
                    currentTime={tts.currentTime}
                    textSize={textSize}
                    onSentenceClick={tts.seekToSentence}
                  />
                </section>
              </div>

              {showMap && (
                <aside className="sticky top-4 hidden max-h-[calc(100vh-9rem)] overflow-y-auto rounded-2xl border border-border bg-surface/60 p-5 lg:block">
                  <DocMap
                    segments={segments}
                    sections={sections}
                    currentSentence={tts.currentSentence}
                    bookmarkIndices={bookmarkIndices}
                    includeCode={includeCode}
                    onJump={tts.seekToSentence}
                  />
                </aside>
              )}
            </div>
          </div>
        )}

        <div id="privacy" className="mx-auto max-w-3xl">
          <PrivacyPanel modelReady={tts.phase === "ready"} onDataCleared={onDataCleared} />
        </div>
      </main>

      {dragOver && (
        <div className="pointer-events-none fixed inset-3 z-40 flex items-center justify-center rounded-3xl border-2 border-dashed border-accent bg-bg/85 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4">
            <EngineOrb state="ready" size={72} />
            <p className="text-xl font-semibold">Drop to read it aloud</p>
            <p className="font-mono text-xs text-muted">Stays on this device</p>
          </div>
        </div>
      )}

      {focusOn && hasDoc && (
        <FocusView
          segments={segments}
          durations={tts.durations}
          currentSentence={tts.currentSentence}
          currentTime={tts.currentTime}
          sectionTitle={currentSectionTitle}
          escEnabled={!helpOpen}
          includeCode={includeCode}
          onClose={() => setFocusOn(false)}
          onSentenceClick={tts.seekToSentence}
        />
      )}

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
        orbState={orbState}
        orbProgress={orbProgress}
        focusOn={focusOn}
        onFocusToggle={() => setFocusOn((v) => !v)}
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
