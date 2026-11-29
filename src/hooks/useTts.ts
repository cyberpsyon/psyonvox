import { useCallback, useEffect, useRef, useState } from "react";
import type { Chunk, FromWorker, ToWorker } from "../lib/types";
import { approxDownloadMB, type EnginePair } from "../lib/device";
import { DEFAULT_VOICE } from "../lib/voices";
import { sectionJump, type Segment } from "../lib/segment";
import { type Step } from "../lib/schedule";
import type { ExportMode } from "../lib/types";
import { requestPersistentStorage } from "../lib/store";
import { levelAt } from "../lib/peaks";
import { VOICES } from "../lib/voices";

const AHEAD_LOW = 40;
const AHEAD_HIGH = 120;
const KEEP_BEHIND = 40;
const KEEP_AHEAD = 200;

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";

export type ExportOptions = {
  bitrate: number;
  mode: ExportMode;
  sections: { startIndex: number; title: string }[];
  docTitle: string;
};

function triggerDownload(data: ArrayBuffer, mime: string, filename: string) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export type Phase = "idle" | "loading-model" | "ready" | "error";
export type DownloadState = { progress: number; file: string; totalMB: number };

type Internal = {
  els: [HTMLAudioElement, HTMLAudioElement];
  active: 0 | 1;
  urls: (string | undefined)[];
  durations: number[];
  /** Per-sentence amplitude envelopes for the visuals (kept like durations). */
  peaks: (Float32Array | undefined)[];
  count: number;
  segments: Segment[];
  /** Normalized per-segment speech text, kept for on-the-fly voice changes. */
  spoken: string[];
  schedule: Step[];
  stepPtr: number;
  playingIndex: number;
  waitingFor: number | null;
  speed: number;
  voice: string;
  gen: { end: number; next: number } | null;
  exporting: boolean;
};

export function useTts() {
  const workerRef = useRef<Worker | null>(null);
  const jobRef = useRef(0);
  const iRef = useRef<Internal | null>(null);
  const apiRef = useRef<{ goToStep: (p: number) => void; pump: () => void }>({ goToStep: () => {}, pump: () => {} });
  const attemptRef = useRef<EnginePair | null>(null);
  const triedFallbackRef = useRef(false);
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearStallTimer = () => {
    if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
    stallTimerRef.current = null;
  };
  // If no bytes flow within the window, the fetch is almost certainly blocked
  // (extension / ad-blocker / VPN / network filter) — say so instead of hanging.
  const startStallTimer = () => {
    clearStallTimer();
    stallTimerRef.current = setTimeout(() => {
      stallTimerRef.current = null;
      setDownload(null);
      setPhase("error");
      setError(
        "The voice model didn't start downloading (no data after 30s). Something is blocking it, usually a browser extension (ad-blocker, media/video helper), a VPN, or a network filter. Try an incognito window, whitelist huggingface.co, or clear this site's data, then Load again.",
      );
    }, 30_000);
  };

  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [download, setDownload] = useState<DownloadState | null>(null);

  const [durations, setDurations] = useState<number[]>([]);
  const [generating, setGenerating] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentSentence, setCurrentSentence] = useState(-1);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeedState] = useState(1);
  const [voice, setVoice] = useState(DEFAULT_VOICE);
  const [failedSentences, setFailedSentences] = useState<number[]>([]);
  const [exporting, setExporting] = useState(false);
  const [peaks, setPeaks] = useState<(Float32Array | undefined)[]>([]);
  // Voice preview: its own job id and its own <audio>, outside the reading queue.
  const previewJobRef = useRef(0);
  const previewElRef = useRef<HTMLAudioElement | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    const els: [HTMLAudioElement, HTMLAudioElement] = [new Audio(), new Audio()];
    els.forEach((el) => {
      el.preload = "auto";
      el.preservesPitch = true;
    });
    const st: Internal = {
      els,
      active: 0,
      urls: [],
      durations: [],
      peaks: [],
      count: 0,
      segments: [],
      spoken: [],
      schedule: [],
      stepPtr: -1,
      playingIndex: -1,
      waitingFor: null,
      speed: 1,
      voice: DEFAULT_VOICE,
      gen: null,
      exporting: false,
    };
    iRef.current = st;

    const activeEl = () => st.els[st.active];
    const idleEl = () => st.els[st.active === 0 ? 1 : 0];

    const nextSpeakStep = (afterPtr: number): number => {
      for (let p = afterPtr + 1; p < st.schedule.length; p++) return p;
      return -1;
    };

    const preloadNext = () => {
      const p = nextSpeakStep(st.stepPtr);
      if (p < 0) return;
      const url = st.urls[st.schedule[p].index];
      if (url) {
        const el = idleEl();
        if (el.src !== url) {
          el.src = url;
          el.load(); // decode ahead so the boundary flip is gapless
        }
      }
    };

    const playSeg = (index: number) => {
      const url = st.urls[index];
      st.playingIndex = index;
      pump();
      if (!url) {
        activeEl().pause();
        st.waitingFor = index;
        setBuffering(true);
        setIsPlaying(true);
        setCurrentSentence(index);
        setCurrentTime(0);
        return;
      }
      st.waitingFor = null;
      setBuffering(false);
      if (idleEl().src === url) {
        activeEl().pause();
        st.active = st.active === 0 ? 1 : 0; // gapless flip
      }
      const el = activeEl();
      if (el.src !== url) el.src = url;
      el.playbackRate = st.speed;
      el.preservesPitch = true;
      setCurrentSentence(index);
      setCurrentTime(0);
      setIsPlaying(true);
      void el.play().catch(() => setIsPlaying(false));
      preloadNext();
    };

    const executeStep = () => {
      if (st.stepPtr < 0 || st.stepPtr >= st.schedule.length) {
        setIsPlaying(false);
        setCurrentSentence(-1);
        setCurrentTime(0);
        st.playingIndex = -1;
        return;
      }
      playSeg(st.schedule[st.stepPtr].index);
    };

    const stepForward = () => {
      st.stepPtr++;
      executeStep();
    };

    const goToStep = (p: number) => {
      st.stepPtr = p;
      executeStep();
    };


    els.forEach((el) => {
      el.addEventListener("ended", () => {
        if (el === activeEl()) stepForward();
      });
    });

    const worker = new Worker(new URL("../worker/tts.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;

    const pump = () => {
      if (st.count === 0 || st.exporting || st.schedule.length === 0) return;
      const play = Math.max(0, st.playingIndex >= 0 ? st.playingIndex : 0);
    
      // Drop audio far from the playhead. Durations are kept for the clock.
      const inUse = new Set(st.els.map((el) => el.src).filter(Boolean));
      for (let i = 0; i < st.count; i++) {
        const url = st.urls[i];
        if (!url) continue;
        if ((i < play - KEEP_BEHIND || i >= play + KEEP_AHEAD) && !inUse.has(url)) {
          URL.revokeObjectURL(url);
          st.urls[i] = undefined;
        }
      }
    
      // First missing index inside the low-water window.
      let missing = -1;
      const lowEnd = Math.min(st.count, play + AHEAD_LOW);
      for (let i = play; i < lowEnd; i++) {
        if (!st.urls[i]) {
          missing = i;
          break;
        }
      }
      if (missing < 0) return; // enough is buffered
    
      // An active job that will deliver `missing` within two sentences is fine.
      if (st.gen && missing >= st.gen.next && missing - st.gen.next <= 2 && missing < st.gen.end)
        return;
    
      const end = Math.min(st.count, play + AHEAD_HIGH);
      const jobId = ++jobRef.current;
      st.gen = { end, next: missing };
      setGenerating(true);
      worker.postMessage({ type: "cancel" } satisfies ToWorker);
      worker.postMessage({
        type: "generate",
        jobId,
        sentences: st.spoken,
        voice: st.voice,
        startIndex: missing,
        endIndex: end,
        have: Array.from({ length: st.count }, (_, i) => !!st.urls[i]),
      } satisfies ToWorker);
    };
    apiRef.current = { goToStep, pump };

    worker.addEventListener("message", (e: MessageEvent<FromWorker>) => {
      const msg = e.data;
      switch (msg.type) {
        case "download":
          clearStallTimer(); // bytes are flowing — not blocked
          setDownload({
            progress: msg.progress / 100,
            file: msg.file,
            totalMB: Math.round(msg.total / 1_000_000),
          });
          break;
        case "ready":
          clearStallTimer();
          attemptRef.current = null;
          setPhase("ready");
          setDownload(null);
          // The model is now in Cache Storage; ask the browser to keep it.
          void requestPersistentStorage();
          break;
        case "error": {
          clearStallTimer();
          const attempt = attemptRef.current;
          if (attempt?.device === "webgpu" && !triedFallbackRef.current) {
            triedFallbackRef.current = true;
            const fb = { device: "wasm", dtype: "q8" } as const;
            attemptRef.current = { device: fb.device, dtype: fb.dtype };
            setNotice(
              "WebGPU unavailable on this browser. Falling back to the wasm engine (~90 MB).",
            );
            setError(null);
            setPhase("loading-model");
            setDownload({
              progress: 0,
              file: "",
              totalMB: approxDownloadMB(attemptRef.current),
            });
            startStallTimer();
            worker.postMessage({
              type: "init",
              modelId: MODEL_ID,
              device: fb.device,
              dtype: fb.dtype,
            } satisfies ToWorker);
          } else {
            st.gen = null;
            st.exporting = false;
            setError(msg.message);
            setPhase((p) => (p === "loading-model" ? "error" : p));
            setGenerating(false);
            setExporting(false);
            setExportProgress(null);
            pump();
          }
          break;
        }
        case "export-progress":
          if (msg.jobId !== jobRef.current) return;
          setExportProgress({ done: msg.done, total: msg.total });
          break;
        case "export-done":
          if (msg.jobId !== jobRef.current) return;
          triggerDownload(msg.data, msg.mime, msg.filename);
          if (msg.failed > 0) setNotice(`Export finished. ${msg.failed} sentence${msg.failed === 1 ? "" : "s"} could not be voiced and ${msg.failed === 1 ? "was" : "were"} replaced with a short pause.`);
          setExporting(false);
          st.exporting = false;
          setExportProgress(null);
          pump();
          break;
        case "chunk": {
          if (previewJobRef.current && msg.jobId === previewJobRef.current) {
            // Voice preview: play once on its own element, never queued.
            const pel = previewElRef.current;
            if (pel) {
              if (pel.src) URL.revokeObjectURL(pel.src);
              pel.src = URL.createObjectURL(new Blob([msg.chunk.wav], { type: "audio/wav" }));
              void pel.play().catch(() => setPreviewing(null));
            }
            return;
          }
          if (msg.jobId !== jobRef.current) return;
          const c: Chunk = msg.chunk;
          const url = URL.createObjectURL(new Blob([c.wav], { type: "audio/wav" }));
          st.urls[c.index] = url;
          if (st.gen) st.gen.next = c.index + 1;
          st.durations[c.index] = c.duration;
          st.peaks[c.index] = c.peaks;
          setPeaks((prev) => {
            const copy = prev.slice();
            copy[c.index] = c.peaks;
            return copy;
          });
          setDurations((prev) => {
            const copy = prev.slice();
            copy[c.index] = c.duration;
            return copy;
          });
          if (st.waitingFor === c.index) playSeg(c.index);
          else preloadNext();
          pump();
          break;
        }
        case "sentence-error":
          if (msg.jobId !== jobRef.current) return;
          setFailedSentences((prev) => [...prev, msg.index]);
          break;
        case "done":
          if (previewJobRef.current && msg.jobId === previewJobRef.current) {
            previewJobRef.current = 0;
            st.gen = null;
            pump(); // resume buffering the document after the preview line
            return;
          }
          if (msg.jobId !== jobRef.current) return;
          st.gen = null;
          setGenerating(false);
          pump();
          break;
      }
    });

    if (import.meta.env.DEV) {
      (window as unknown as { __psyonvox?: unknown }).__psyonvox = {
        buffered: () => st.urls.filter(Boolean).length,
        durations: () => st.durations.slice(),
        playing: () => st.playingIndex,
        gen: () => st.gen,
      };
    }

    return () => {
      clearStallTimer();
      worker.terminate();
      els.forEach((el) => el.pause());
      st.urls.forEach((u) => u && URL.revokeObjectURL(u));
    };
  }, []);

  // rAF loop drives smooth in-sentence time for estimated word tracking.
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    const tick = () => {
      const st = iRef.current;
      if (st) setCurrentTime(st.els[st.active].currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  const send = (msg: ToWorker, transfer?: Transferable[]) =>
    workerRef.current?.postMessage(msg, transfer ?? []);

  const loadModel = useCallback((pair: EnginePair) => {
    setError(null);
    setNotice(null);
    triedFallbackRef.current = false;
    attemptRef.current = pair;
    setPhase("loading-model");
    setDownload({ progress: 0, file: "", totalMB: approxDownloadMB(pair) });
    startStallTimer();
    send({ type: "init", modelId: MODEL_ID, device: pair.device, dtype: pair.dtype });
  }, []);

  /**
   * Begin reading. `schedule` defines playback order; `spoken` is the per-segment
   * normalized text sent to Kokoro; `segments` drives display. `startStep`
   * resumes at a schedule step.
   */
  const speak = useCallback(
    (
      segments: Segment[],
      spoken: string[],
      schedule: Step[],
      voiceId: string,
      startStep = 0,
    ) => {
      const st = iRef.current;
      if (!st || st.exporting || phase !== "ready" || segments.length === 0 || schedule.length === 0)
        return;
      send({ type: "cancel" });
      st.els.forEach((el) => el.pause());
      st.urls.forEach((u) => u && URL.revokeObjectURL(u));
      st.urls = new Array(segments.length);
      st.durations = new Array(segments.length);
      st.peaks = new Array(segments.length);
      st.count = segments.length;
      st.segments = segments;
      st.spoken = spoken;
      st.voice = voiceId;
      st.gen = null;
      st.schedule = schedule;
      st.stepPtr = startStep - 1;
      st.playingIndex = -1;
      st.waitingFor = null;
      st.active = 0;
      setDurations([]);
      setPeaks([]);
      setFailedSentences([]);
      setCurrentSentence(-1);
      setCurrentTime(0);
      setBuffering(true);
      setGenerating(true);
      ++jobRef.current;
      apiRef.current.goToStep(Math.max(0, startStep));
    },
    [phase],
  );

  /**
   * Hard stop: cancel generation, silence both elements, drop the whole blob
   * queue. Called when a new document replaces the current one so the old
   * book can't keep talking (or resume) over the new text.
   */
  const stop = useCallback(() => {
    jobRef.current++; // orphan any chunks still in flight from the old job
    send({ type: "cancel" });
    const st = iRef.current;
    if (st) {
      st.els.forEach((el) => {
        el.pause();
        el.removeAttribute("src");
        el.load();
      });
      st.urls.forEach((u) => u && URL.revokeObjectURL(u));
      st.urls = [];
      st.durations = [];
      st.peaks = [];
      st.count = 0;
      st.segments = [];
      st.spoken = [];
      st.schedule = [];
      st.gen = null;
      st.stepPtr = -1;
      st.playingIndex = -1;
      st.waitingFor = null;
      st.active = 0;
    }
    setDurations([]);
      setPeaks([]);
    setFailedSentences([]);
    setIsPlaying(false);
    setBuffering(false);
    setGenerating(false);
    setCurrentSentence(-1);
    setCurrentTime(0);
  }, []);

  const play = useCallback(() => {
    const st = iRef.current;
    if (!st) return;
    const el = st.els[st.active];
    if (el.src) {
      setIsPlaying(true);
      void el.play().catch(() => setIsPlaying(false));
    } else if (st.schedule.length > 0) {
      apiRef.current.goToStep(Math.max(0, st.stepPtr));
    }
  }, []);

  const pause = useCallback(() => {
    const st = iRef.current;
    if (!st) return;
    st.els[st.active].pause();
    setIsPlaying(false);
  }, []);

  const toggle = useCallback(() => {
    if (isPlaying) pause();
    else play();
  }, [isPlaying, play, pause]);

  const seekToSentence = useCallback((segIndex: number) => {
    const st = iRef.current;
    if (!st) return;
    let best = -1;
    for (let p = 0; p < st.schedule.length; p++) {
      if (st.schedule[p].index === segIndex) {
        best = p;
        break;
      }
      if (st.schedule[p].index <= segIndex) best = p;
    }
    if (best >= 0) apiRef.current.goToStep(best);
  }, []);

  const nextSentence = useCallback(() => {
    const st = iRef.current;
    if (st && st.stepPtr + 1 < st.schedule.length) apiRef.current.goToStep(st.stepPtr + 1);
  }, []);

  const prevSentence = useCallback(() => {
    const st = iRef.current;
    if (st) apiRef.current.goToStep(Math.max(0, st.stepPtr - 1));
  }, []);

  const jumpSection = useCallback(
    (dir: 1 | -1) => {
      const st = iRef.current;
      if (!st) return;
      const target = sectionJump(st.segments, Math.max(0, st.playingIndex), dir);
      seekToSentence(target);
    },
    [seekToSentence],
  );

  const rewind = useCallback((seconds = 10) => {
    const st = iRef.current;
    if (!st || st.playingIndex < 0) return;
    let acc = st.els[st.active].currentTime;
    let p = st.stepPtr;
    while (acc < seconds && p > 0) {
      p--;
      acc += st.durations[st.schedule[p].index] ?? 0;
    }
    apiRef.current.goToStep(p);
  }, []);

  /**
   * Switch voice mid-document. Each voice needs its own generated audio, so
   * the old blob queue is discarded and generation restarts at the current
   * sentence in the new voice (the current sentence restarts from its top).
   * With no active document this only updates the voice for the next Read.
   */
  const changeVoice = useCallback(
    (voiceId: string) => {
      setVoice(voiceId);
      const st = iRef.current;
      if (st) st.voice = voiceId;
      if (
        !st ||
        st.exporting ||
        phase !== "ready" ||
        st.schedule.length === 0 ||
        st.spoken.length === 0 ||
        st.stepPtr < 0
      )
        return;
      send({ type: "cancel" });
      st.els.forEach((el) => el.pause());
      st.urls.forEach((u) => u && URL.revokeObjectURL(u));
      st.urls = new Array(st.count);
      st.gen = null;
      st.durations = new Array(st.count);
      st.peaks = new Array(st.count);
      st.waitingFor = null;
      setDurations([]);
      setPeaks([]);
      setFailedSentences([]);
      setBuffering(true);
      setGenerating(true);
      const startStep = Math.min(st.stepPtr, st.schedule.length - 1);
      ++jobRef.current;
      apiRef.current.goToStep(startStep);
    },
    [phase],
  );

  const setSpeed = useCallback((x: number) => {
    setSpeedState(x);
    const st = iRef.current;
    if (st) {
      st.speed = x;
      st.els.forEach((el) => {
        el.playbackRate = x;
        el.preservesPitch = true;
      });
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  /** Live voice level (0..1) of the playing sentence, read per frame by the visuals. */
  const getLevel = useCallback((): number => {
    const st = iRef.current;
    if (!st || st.playingIndex < 0) return 0;
    const el = st.els[st.active];
    if (el.paused) return 0;
    return levelAt(st.peaks[st.playingIndex], el.currentTime);
  }, []);

  /** Scrub inside the current sentence (seconds from its start). */
  const seekWithin = useCallback((seconds: number) => {
    const st = iRef.current;
    if (!st || st.playingIndex < 0) return;
    const el = st.els[st.active];
    if (!el.src) return;
    const d = st.durations[st.playingIndex] ?? el.duration;
    el.currentTime = Math.max(0, Math.min(Number.isFinite(d) ? d - 0.05 : seconds, seconds));
    setCurrentTime(el.currentTime);
  }, []);

  /**
   * Speak one short line in another voice so it can be heard before
   * switching. Only while reading is paused or idle: it borrows the worker,
   * then normal buffering resumes.
   */
  const previewVoice = useCallback(
    (voiceId: string) => {
      const st = iRef.current;
      if (!st || phase !== "ready" || st.exporting) return;
      if (!st.els[st.active].paused) return;
      if (!previewElRef.current) {
        const el = new Audio();
        el.addEventListener("ended", () => setPreviewing(null));
        el.addEventListener("error", () => setPreviewing(null));
        previewElRef.current = el;
      }
      previewElRef.current.pause();
      const name = VOICES.find((v) => v.id === voiceId)?.label ?? "this voice";
      const jobId = ++jobRef.current;
      previewJobRef.current = jobId;
      st.gen = null;
      setGenerating(false);
      setPreviewing(voiceId);
      send({ type: "cancel" });
      send({
        type: "generate",
        jobId,
        sentences: [`Hi, I'm ${name}. This is how I would read your document.`],
        voice: voiceId,
        startIndex: 0,
        endIndex: 1,
        have: [false],
      });
    },
    [phase],
  );

  const stopPreview = useCallback(() => {
    previewElRef.current?.pause();
    setPreviewing(null);
  }, []);

  const cancelExport = useCallback(() => {
    send({ type: "cancel" }); // bumps the worker's activeJob; the export loop bails
    const st = iRef.current;
    if (st) st.exporting = false;
    setExporting(false);
    setExportProgress(null);
    apiRef.current.pump();
  }, []);

  const exportAudio = useCallback(
    (spoken: string[], voiceId: string, opts: ExportOptions) => {
      const st = iRef.current;
      if (!st || phase !== "ready" || spoken.length === 0 || exporting) return;
      send({ type: "cancel" });
      st.exporting = true;
      st.gen = null;
      setGenerating(false);
      st.els.forEach((el) => el.pause());
      setIsPlaying(false);
      setExporting(true);
      setExportProgress({ done: 0, total: spoken.length });
      const jobId = ++jobRef.current;
      send({
        type: "export",
        jobId,
        sentences: spoken,
        voice: voiceId,
        bitrate: opts.bitrate,
        mode: opts.mode,
        sections: opts.sections,
        docTitle: opts.docTitle,
      });
    },
    [phase, exporting],
  );

  /** Apply new speech text mid-document: drop audio whose text changed. */
  const updateSpoken = useCallback((spoken: string[]) => {
    const st = iRef.current;
    if (!st || st.count === 0 || spoken.length !== st.count) return;
    if (st.exporting) { st.spoken = spoken; return; }
    let changed = false;
    const idle = st.els[st.active === 0 ? 1 : 0];
    for (let i = 0; i < st.count; i++) {
      if (spoken[i] === st.spoken[i]) continue;
      changed = true;
      if (i === st.playingIndex) continue; // let the current sentence finish
      const url = st.urls[i];
      if (url) {
        if (idle.src === url) {
          idle.removeAttribute("src");
          idle.load();
        }
        URL.revokeObjectURL(url);
        st.urls[i] = undefined;
      }
    }
    st.spoken = spoken;
    if (!changed) return;
    jobRef.current++; // orphan chunks made from the old text
    send({ type: "cancel" });
    st.gen = null;
    apiRef.current.pump();
  }, []);

  // ---- Media Session ----
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    ms.setActionHandler("play", () => play());
    ms.setActionHandler("pause", () => pause());
    ms.setActionHandler("previoustrack", () => prevSentence());
    ms.setActionHandler("nexttrack", () => nextSentence());
    ms.setActionHandler("seekbackward", () => rewind(10));
    return () => {
      (["play", "pause", "previoustrack", "nexttrack", "seekbackward"] as const).forEach(
        (a) => ms.setActionHandler(a, null),
      );
    };
  }, [play, pause, prevSentence, nextSentence, rewind]);

  useEffect(() => {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
    }
  }, [isPlaying]);

  return {
    peaks,
    previewing,
    getLevel,
    seekWithin,
    previewVoice,
    stopPreview,
    phase,
    error,
    notice,
    download,
    durations,
    generating,
    isPlaying,
    buffering,
    currentSentence,
    currentTime,
    speed,
    voice,
    failedSentences,
    exporting,
    exportProgress,
    setVoice,
    changeVoice,
    clearError,
    loadModel,
    speak,
    updateSpoken,
    exportAudio,
    cancelExport,
    stop,
    play,
    pause,
    toggle,
    seekToSentence,
    nextSentence,
    prevSentence,
    jumpSection,
    rewind,
    setSpeed,
  };
}
