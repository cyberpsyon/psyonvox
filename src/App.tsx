import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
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
import { Settings } from "./components/Settings";
import { PrivacyPanel } from "./components/PrivacyPanel";
import { ShortcutsHelp } from "./components/ShortcutsHelp";
import { EngineOrb, type OrbState } from "./components/EngineOrb";
import { Launcher } from "./components/Launcher";
import { FocusView } from "./components/FocusView";
import { Header } from "./components/brand/Header";
import { Footer } from "./components/brand/Footer";
import { SpeakingPage } from "./components/brand/SpeakingPage";
import { VoiceConsole } from "./components/player/VoiceConsole";
import { Navigator, type NavTab } from "./components/navigator/Navigator";
import { SoundField } from "./components/fx/SoundField";
import { useLevelVar } from "./components/fx/useLevelVar";
import { Segmented } from "./components/ui/Segmented";
import { Icon } from "./components/ui/Icon";
import { installFx, scanReveals } from "./lib/fx";
import {
  cumulative,
  formatClock,
  searchSegments,
  sectionStats,
  sentenceSeconds,
  timeToSentence,
} from "./lib/navigator";
import { shouldSleep, sleepRemaining, startMinutes, startSection, type SleepMode } from "./lib/sleep";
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

  // Layout toggles: Stage (session only) and the Navigator (persisted on
  // desktop; a slide-over sheet on smaller screens, opened per session).
  const [focusOn, setFocusOn] = useState(false);
  const [showMap, setShowMap] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    void getSetting<boolean>("showMap", true).then(setShowMap);
  }, []);
  const toggleMap = useCallback(() => {
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      setSheetOpen((v) => !v);
      return;
    }
    setShowMap((v) => {
      void setSetting("showMap", !v);
      return !v;
    });
  }, []);
  const navOpen = wide ? showMap : sheetOpen;
  const hasDoc = !!docText && !scanned && segments.length > 0;
  useEffect(() => {
    if (!hasDoc) {
      setFocusOn(false);
      setSheetOpen(false);
    }
  }, [hasDoc]);

  // Navigator state: tab, search (deferred so typing stays smooth on large
  // documents), and a key that focuses the search box when "/" is pressed.
  const [navTab, setNavTab] = useState<NavTab>("outline");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [searchFocusKey, setSearchFocusKey] = useState(0);
  const hits = useMemo(() => searchSegments(segments, deferredQuery), [segments, deferredQuery]);
  // Bumped on every jump so the Reader resumes following along.
  const [followKey, setFollowKey] = useState(0);
  const [openPop, setOpenPop] = useState<"voice" | "sleep" | "speed" | "more" | null>(null);

  const jumpTo = useCallback(
    (i: number) => {
      tts.seekToSentence(i);
      setFollowKey((k) => k + 1);
      if (!window.matchMedia("(min-width: 1024px)").matches) setSheetOpen(false);
    },
    [tts.seekToSentence],
  );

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
    setQuery("");
  }, [stopTts]);

  // Timeline: exact seconds per generated sentence, estimates for the rest.
  const timeline = useMemo(() => {
    const { secs, estimated } = sentenceSeconds(
      spoken.map((t) => t.length),
      tts.durations,
    );
    return { cum: cumulative(secs), estimated };
  }, [spoken, tts.durations]);
  const cur = tts.currentSentence;
  // Time into the current sentence. While the next sentence is still being
  // synthesized the hook has already advanced the index but currentTime still
  // belongs to the previous one, so only trust it once this sentence exists.
  const curDur = cur >= 0 ? tts.durations[cur] : undefined;
  const curT = curDur != null ? Math.min(tts.currentTime, curDur) : 0;
  const stats = useMemo(
    () => sectionStats(sections, segments.length, timeline.cum, Math.max(0, cur)),
    [sections, segments.length, timeline.cum, cur],
  );
  const currentSectionIndex = Math.max(0, stats.findIndex((x) => x.state === "now"));
  // How far synthesis has got past the playhead (contiguous).
  const buffer = useMemo(() => {
    const from = Math.max(0, cur);
    let i = from;
    while (i < segments.length && tts.durations[i] != null) i++;
    return { to: timeline.cum[i] ?? 0, ahead: Math.max(0, i - from - (cur >= 0 ? 1 : 0)) };
  }, [cur, segments.length, tts.durations, timeline.cum]);
  const bookmarkTimes = useMemo(() => bookmarks.map((b) => timeline.cum[b.index] ?? 0), [bookmarks, timeline.cum]);

  // Sleep timer.
  const [sleep, setSleep] = useState<SleepMode>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!sleep) return undefined;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [sleep]);
  const { pause } = tts;
  useEffect(() => {
    if (sleep && shouldSleep(sleep, nowMs, currentSectionIndex)) {
      pause();
      setSleep(null);
    }
  }, [sleep, nowMs, currentSectionIndex, pause]);
  useEffect(() => {
    if (!hasDoc) setSleep(null);
  }, [hasDoc]);

  // Live voice level drives CSS (--pv-level) and the sound field.
  useLevelVar(tts.getLevel, tts.isPlaying);

  // Motion layer: spotlight + scroll progress once; reveals on view changes.
  useEffect(() => installFx(), []);
  useEffect(() => {
    scanReveals();
  }, [hasDoc, tts.phase]);

  // ---- keyboard shortcuts (space, ←/→ sentence, [ / ] section, R rewind,
  //      B bookmark, F stage, N/M navigator, / search, V voice, S sleep, ? help) ----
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
      if (e.key === "/" && hasDoc) {
        e.preventDefault();
        if (window.matchMedia("(min-width: 1024px)").matches) {
          setShowMap(true);
        } else setSheetOpen(true);
        setNavTab("search");
        setSearchFocusKey((k) => k + 1);
        return;
      }
      switch (e.code) {
        case "Space":
          e.preventDefault();
          toggle();
          break;
        case "ArrowRight":
          e.preventDefault();
          nextSentence();
          setFollowKey((k) => k + 1);
          break;
        case "ArrowLeft":
          e.preventDefault();
          prevSentence();
          setFollowKey((k) => k + 1);
          break;
        case "BracketRight":
          e.preventDefault();
          jumpSection(1);
          setFollowKey((k) => k + 1);
          break;
        case "BracketLeft":
          e.preventDefault();
          jumpSection(-1);
          setFollowKey((k) => k + 1);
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
        case "KeyN":
          if (!hasDoc) break;
          e.preventDefault();
          toggleMap();
          break;
        case "KeyV":
          if (!hasDoc) break;
          e.preventDefault();
          setOpenPop((p) => (p === "voice" ? null : "voice"));
          break;
        case "KeyS":
          if (!hasDoc) break;
          e.preventDefault();
          setOpenPop((p) => (p === "sleep" ? null : "sleep"));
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

  const currentSectionTitle = stats[currentSectionIndex]?.title ?? "";
  const exportPct = tts.exportProgress
    ? Math.round((tts.exportProgress.done / Math.max(1, tts.exportProgress.total)) * 100)
    : 0;
  const listenMinutes = Math.max(1, Math.round((timeline.cum[segments.length] ?? 0) / tts.speed / 60));

  const ENGINES: { value: DevicePreference; label: string; title: string }[] = [
    { value: "auto", label: `Auto · ${webgpu ? "WebGPU" : "wasm"}`, title: "Pick the best engine for this device" },
    { value: "webgpu", label: "WebGPU · 330 MB", title: "fp32 on the GPU: fastest where supported" },
    { value: "wasm", label: "wasm · 90 MB", title: "q8 on the CPU: works everywhere" },
    { value: "wasm-lite", label: "Lite · 45 MB", title: "q4 on the CPU: smallest download" },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <SoundField getLevel={tts.getLevel} />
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

      <Header
        onHome={onNewDocument}
        canGoHome={hasDoc}
        engineReady={tts.phase === "ready"}
        device={resolved.device}
        dtype={resolved.dtype}
      />

      <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6">
        {/* Engine bay: the voice model panel */}
        {tts.phase !== "ready" && (
          <section className="pv-glass pv-edge pv-rise mx-auto mb-6 flex max-w-3xl flex-col gap-4 p-5 sm:flex-row sm:p-6" data-spotlight>
            <EngineOrb state={orbState} progress={orbProgress} size={64} className="self-center sm:self-start" />
            <div className="min-w-0 flex-1">
              <span className="pv-eyebrow">Engine bay</span>
              <h2 className="pv-display mb-1 mt-2 text-xl text-white">Load the voice model</h2>
              <p className="mb-4 text-sm leading-relaxed text-muted">
                The first load downloads Kokoro-82M (~{approxDownloadMB(resolved)} MB) once; after that it is cached on
                this device and starts in seconds.{" "}
                {webgpu ? "WebGPU detected." : "WebGPU not detected, so the wasm engine is used."}
              </p>
              {metered && (
                <p className="pv-alert mb-4">
                  You appear to be on a metered or data-saver connection. The Lite engine (~45 MB) saves data.
                </p>
              )}
              <div className="flex flex-col gap-3">
                <Segmented<DevicePreference>
                  label="Voice engine"
                  value={pref}
                  onChange={setPref}
                  disabled={tts.phase === "loading-model"}
                  className="max-w-full flex-wrap !rounded-[22px]"
                  options={ENGINES}
                />
                <div>
                  <button
                    onClick={() => tts.loadModel(resolved)}
                    disabled={tts.phase === "loading-model"}
                    className="pv-btn pv-arrow"
                  >
                    {tts.phase === "loading-model"
                      ? modelLoadedOnce
                        ? "Loading cached model…"
                        : "Loading…"
                      : "Load voice model"}
                  </button>
                </div>
              </div>

              {tts.download && (
                <div className="mt-5">
                  <div className="pv-micro mb-1.5 flex justify-between text-muted">
                    <span>Downloading · ~{tts.download.totalMB || approxDownloadMB(resolved)} MB</span>
                    <span className="text-accent-bright">{Math.round(tts.download.progress * 100)}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Model download progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(tts.download.progress * 100)}
                    className="pv-rail-track"
                  >
                    <div className="pv-rail-fill" style={{ width: `${Math.round(tts.download.progress * 100)}%` }} />
                  </div>
                </div>
              )}
              {tts.notice && <p className="pv-alert mt-4">{tts.notice}</p>}
              {tts.phase === "error" && tts.error && <p className="pv-alert is-error mt-4">Error: {tts.error}</p>}
            </div>
          </section>
        )}

        {/* Runtime errors after the model is ready (generation / export). The
            model panel above is hidden by then, so they need their own home. */}
        {tts.phase === "ready" && tts.error && (
          <div role="alert" className="pv-alert is-error mb-6">
            <span className="flex-1">{tts.error}</span>
            <button onClick={tts.clearError} aria-label="Dismiss error" className="opacity-70 hover:opacity-100">
              <Icon name="x" size={16} />
            </button>
          </div>
        )}

        {/* Extraction status and problems */}
        {(extracting || scanned || fileError || extractNotices.length > 0) && (
          <div className="mx-auto mb-6 flex max-w-3xl flex-col gap-2" aria-live="polite">
            {extracting && <p className="pv-micro text-muted">Extracting… {fileName}</p>}
            {scanned && (
              <p className="pv-alert">
                This PDF has little or no selectable text. It looks scanned (image-only), and OCR isn't available yet, so
                there's nothing to read aloud.
              </p>
            )}
            {extractNotices.map((n) => (
              <p key={n} className="pv-alert">
                {n}
              </p>
            ))}
            {fileError && <p className="pv-alert is-error">{fileError}</p>}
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
            {/* Document header: title, stats, and the main actions */}
            <section className="pv-glass pv-edge mb-4 p-5 sm:p-6" data-spotlight>
              <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
                <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                  <span className="pv-eyebrow">Now open</span>
                  <h2 className="pv-display mb-3 mt-2 truncate text-2xl text-white sm:text-[1.9rem]" title={fileName}>
                    {fileName}
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <span className="pv-chip"><b>{wordCount.toLocaleString()}</b> words</span>
                    <span className="pv-chip"><b>{segments.length.toLocaleString()}</b> sentences</span>
                    <span className="pv-chip"><b>{sections.length}</b> section{sections.length === 1 ? "" : "s"}</span>
                    <span className="pv-chip" title={`At ${tts.speed}× speed${timeline.estimated ? ", estimated" : ""}`}>
                      <b>{timeline.estimated ? "~" : ""}{formatClock(listenMinutes * 60).replace(/:00$/, "")}</b>
                      {listenMinutes >= 60 ? "" : " min"} listen
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => {
                      tts.speak(segments, spoken, schedule, tts.voice);
                      setFollowKey((k) => k + 1);
                    }}
                    disabled={tts.phase !== "ready" || tts.generating}
                    title={tts.phase !== "ready" ? "Load the voice model first" : undefined}
                    className="pv-btn pv-arrow"
                  >
                    {tts.generating ? "Reading…" : "Read aloud"}
                  </button>
                  {resumeInfo && resumeInfo.lastIndex < segments.length && tts.phase === "ready" && !tts.generating && (
                    <button
                      onClick={() => {
                        tts.speak(segments, spoken, linearSchedule(segments.length), tts.voice, resumeInfo.lastIndex);
                        setFollowKey((k) => k + 1);
                      }}
                      className="pv-ghost"
                    >
                      Resume at sentence {resumeInfo.lastIndex + 1}
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-white/5 pt-4">
                <button onClick={() => void onBookmark()} disabled={tts.currentSentence < 0} title="Bookmark the current sentence ( B )" className="pv-ghost pv-sm">
                  <Icon name="bookmark" size={15} /> Bookmark
                </button>
                <button onClick={() => setFocusOn(true)} title="Stage ( F )" className="pv-ghost pv-sm">
                  <Icon name="stage" size={15} /> Stage
                </button>
                <button onClick={toggleMap} aria-pressed={navOpen} title="Navigator ( N )" className={`pv-ghost pv-sm${navOpen ? " is-on" : ""}`}>
                  <Icon name="map" size={15} /> Navigator
                </button>
                <button
                  onClick={() => {
                    if (wide) setShowMap(true);
                    else setSheetOpen(true);
                    setNavTab("search");
                    setSearchFocusKey((k) => k + 1);
                  }}
                  title="Search the document ( / )"
                  className="pv-ghost pv-sm"
                >
                  <Icon name="search" size={15} /> Search
                </button>
                <button onClick={() => fileInputRef.current?.click()} className="pv-ghost pv-sm">
                  <Icon name="file" size={15} /> Open another
                </button>
              </div>
            </section>

            {tts.phase === "ready" && tts.notice && <p className="pv-alert mb-4">{tts.notice}</p>}

            {/* Sentences the TTS engine couldn't voice (replaced with silence) */}
            {tts.failedSentences.length > 0 && (
              <p className="pv-alert mb-4">
                {tts.failedSentences.length} sentence
                {tts.failedSentences.length === 1 ? "" : "s"} could not be voiced and{" "}
                {tts.failedSentences.length === 1 ? "was" : "were"} replaced with a short pause (first at sentence{" "}
                {Math.min(...tts.failedSentences) + 1}). The text is still shown in the reader.
              </p>
            )}

            <div className={`grid items-start gap-6 ${navOpen && wide ? "lg:grid-cols-[minmax(0,1fr)_360px]" : ""}`}>
              <div className="min-w-0">
                <div className="grid gap-4 xl:grid-cols-2">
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
                  <details className="pv-glass pv-acc mb-4 overflow-hidden" open={tts.exporting || undefined}>
                    <summary className="flex items-center gap-3 px-5 py-4">
                      <span className="text-accent">
                        <Icon name="download" size={18} />
                      </span>
                      <span className="flex-1">
                        <span className="block text-sm font-semibold">Export to MP3</span>
                        <span className="block text-xs text-muted">Save the whole document as audio</span>
                      </span>
                      {tts.exporting ? (
                        <span className="pv-ring !h-9 !w-9" style={{ ["--p" as string]: exportPct / 100 }} aria-hidden>
                          <span className="!text-[9px]">{exportPct}</span>
                        </span>
                      ) : (
                        <span className="pv-acc-caret text-muted" aria-hidden>▾</span>
                      )}
                    </summary>
                    <div className="border-t border-white/5 px-5 pb-5 pt-4">
                      <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Export format">
                        {(
                          [
                            { id: "single", t: "Single MP3", d: "The whole document" },
                            { id: "chapters", t: "With chapters", d: "One MP3 + chapter markers" },
                            { id: "zip", t: "Per section", d: "One MP3 each, in a ZIP" },
                          ] as { id: ExportMode; t: string; d: string }[]
                        ).map((f) => (
                          <button
                            key={f.id}
                            className={`pv-format${exportMode === f.id ? " is-on" : ""}`}
                            aria-pressed={exportMode === f.id}
                            disabled={tts.exporting}
                            onClick={() => setExportMode(f.id)}
                          >
                            <span className="text-sm font-semibold">{f.t}</span>
                            <span className="text-xs text-muted">{f.d}</span>
                          </button>
                        ))}
                      </div>
                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <span className="pv-micro text-muted">Bitrate</span>
                        <Segmented<number>
                          label="Bitrate"
                          value={bitrate}
                          onChange={setBitrate}
                          disabled={tts.exporting}
                          options={[
                            { value: 64, label: "64k", title: "Small, fine for voice" },
                            { value: 96, label: "96k" },
                            { value: 128, label: "128k" },
                          ]}
                        />
                        <span className="flex-1" />
                        {tts.exporting ? (
                          <button onClick={tts.cancelExport} className="pv-danger pv-sm">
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
                            className="pv-btn pv-sm"
                          >
                            Export
                          </button>
                        )}
                      </div>

                      {tts.exporting && tts.exportProgress && (
                        <div className="mt-4">
                          <div className="pv-micro mb-1.5 flex justify-between text-muted">
                            <span>
                              Generating audio · {tts.exportProgress.done}/{tts.exportProgress.total} sentences
                            </span>
                            <span className="text-accent-bright">{exportPct}%</span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label="Export progress"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={exportPct}
                            className="pv-rail-track"
                          >
                            <div className="pv-rail-fill" style={{ width: `${exportPct}%` }} />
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
                </div>

                {/* Reader */}
                <section className="pv-glass pv-page" aria-label="Document text">
                  <Reader
                    segments={segments}
                    durations={tts.durations}
                    currentSentence={tts.currentSentence}
                    currentTime={curT}
                    textSize={textSize}
                    query={deferredQuery}
                    followKey={followKey}
                    playing={tts.isPlaying}
                    onSentenceClick={jumpTo}
                  />
                </section>
              </div>

              {navOpen && (
                <>
                  {!wide && <div className="fixed inset-0 z-[29] bg-black/50" onClick={() => setSheetOpen(false)} aria-hidden />}
                  <aside className="pv-glass pv-edge pv-nav-panel">
                    <Navigator
                      segments={segments}
                      stats={stats}
                      current={tts.currentSentence}
                      elapsedSec={(timeline.cum[Math.max(0, cur)] ?? 0) + curT}
                      totalSec={timeline.cum[segments.length] ?? 0}
                      speed={tts.speed}
                      estimated={timeline.estimated}
                      bookmarks={bookmarks}
                      hits={hits}
                      query={query}
                      onQuery={setQuery}
                      tab={navTab}
                      onTab={setNavTab}
                      includeCode={includeCode}
                      searchFocusKey={searchFocusKey}
                      onJump={jumpTo}
                      onAddBookmark={() => void onBookmark()}
                      onRemoveBookmark={(id) => void onRemoveBookmark(id)}
                      onClose={toggleMap}
                    />
                  </aside>
                </>
              )}
            </div>
          </div>
        )}

        <div id="privacy" className="mx-auto mt-6 max-w-3xl">
          <PrivacyPanel modelReady={tts.phase === "ready"} onDataCleared={onDataCleared} />
        </div>
      </main>

      <Footer />

      {dragOver && (
        <div className="pv-drop">
          <div className="flex flex-col items-center gap-5">
            <span className="pv-drop-tile">
              <SpeakingPage size={52} live />
            </span>
            <p className="pv-display m-0 text-2xl text-white">Drop to read it aloud</p>
            <p className="pv-micro m-0 text-muted">Stays on this device</p>
          </div>
        </div>
      )}

      {focusOn && hasDoc && (
        <FocusView
          segments={segments}
          durations={tts.durations}
          currentSentence={tts.currentSentence}
          currentTime={curT}
          sectionTitle={currentSectionTitle}
          escEnabled={!helpOpen && !openPop}
          includeCode={includeCode}
          onClose={() => setFocusOn(false)}
          onSentenceClick={jumpTo}
          peaks={tts.peaks}
          getLevel={tts.getLevel}
          orbState={orbState}
        />
      )}

      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />

      {hasDoc && (
        <VoiceConsole
          isPlaying={tts.isPlaying}
          buffering={tts.buffering}
          generating={tts.generating}
          canPlay={canPlay}
          speed={tts.speed}
          voice={tts.voice}
          currentSentence={tts.currentSentence}
          currentTime={curT}
          currentDuration={tts.durations[Math.max(0, cur)] ?? 0}
          total={segments.length}
          sectionTitle={cur >= 0 ? currentSectionTitle : ""}
          sentenceText={cur >= 0 ? (segments[cur]?.text ?? "") : ""}
          peaks={tts.peaks}
          cum={timeline.cum}
          stats={stats}
          elapsedSec={(timeline.cum[Math.max(0, cur)] ?? 0) + curT}
          totalSec={timeline.cum[segments.length] ?? 0}
          timeEstimated={timeline.estimated}
          bufferedTo={buffer.to}
          bufferedAhead={buffer.ahead}
          bookmarkTimes={bookmarkTimes}
          orbState={orbState}
          orbProgress={orbProgress}
          previewing={tts.previewing}
          sleep={sleep}
          sleepRemaining={sleepRemaining(sleep, nowMs)}
          mapOn={navOpen}
          stageOn={focusOn}
          openPop={openPop}
          setOpenPop={setOpenPop}
          onToggle={tts.toggle}
          onPrev={() => {
            tts.prevSentence();
            setFollowKey((k) => k + 1);
          }}
          onNext={() => {
            tts.nextSentence();
            setFollowKey((k) => k + 1);
          }}
          onPrevSection={() => {
            tts.jumpSection(-1);
            setFollowKey((k) => k + 1);
          }}
          onNextSection={() => {
            tts.jumpSection(1);
            setFollowKey((k) => k + 1);
          }}
          onRewind={() => tts.rewind(10)}
          onSpeed={tts.setSpeed}
          onVoice={tts.changeVoice}
          onPreview={tts.previewVoice}
          onStopPreview={tts.stopPreview}
          onSeekSentence={jumpTo}
          onSeekWithin={tts.seekWithin}
          onSeekTime={(t) => jumpTo(timeToSentence(timeline.cum, t))}
          onSleepMinutes={(m) => {
            setNowMs(Date.now());
            setSleep(startMinutes(m, Date.now()));
          }}
          onSleepSection={() => setSleep(startSection(currentSectionIndex))}
          onSleepOff={() => setSleep(null)}
          onMap={toggleMap}
          onStage={() => setFocusOn((v) => !v)}
          onHelp={() => setHelpOpen(true)}
        />
      )}
    </div>
  );
}
