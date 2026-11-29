/// <reference lib="webworker" />
import { KokoroTTS } from "kokoro-js";
import JSZip from "jszip";
import { chunkLong } from "../lib/segment";
import type { FromWorker, ToWorker } from "../lib/types";
import { encodeWav16 } from "./wav";
import { computePeaks } from "../lib/peaks";
import { buildChapterTag, concat, Mp3Writer, type Chapter } from "./mp3";

let tts: KokoroTTS | null = null;
let loading: Promise<KokoroTTS> | null = null;
// Monotonic token; any running generation loop stops once it no longer matches.
let activeJob = 0;

function post(msg: FromWorker, transfer?: Transferable[]) {
  (self as unknown as Worker).postMessage(msg, transfer ?? []);
}

async function ensureModel(msg: Extract<ToWorker, { type: "init" }>) {
  if (tts) return tts;
  if (loading) return loading;
  loading = KokoroTTS.from_pretrained(msg.modelId, {
    device: msg.device,
    dtype: msg.dtype,
    progress_callback: (p: {
      status?: string;
      file?: string;
      loaded?: number;
      total?: number;
      progress?: number;
    }) => {
      if (p.status === "progress" && p.total) {
        post({
          type: "download",
          file: p.file ?? "",
          loaded: p.loaded ?? 0,
          total: p.total,
          progress: p.progress ?? 0,
        });
      }
    },
  });
  try {
    tts = await loading;
    return tts;
  } catch (err) {
    loading = null; // clear the rejected promise so a fallback attempt can retry
    throw err;
  }
}

const SR = 24000;
const MODEL_MAX_CHARS = 300;
const silence = (seconds: number) => new Float32Array(Math.round(SR * seconds));

/**
 * Synthesize one segment. Long text is split into model-sized pieces and the
 * audio concatenated, so one segment always maps to one chunk and nothing is
 * truncated. Never throws: a failed piece becomes a short silence.
 */
async function synth(
  text: string,
  voice: string,
): Promise<{ samples: Float32Array; failed: boolean }> {
  const pieces = chunkLong(text.trim(), MODEL_MAX_CHARS).filter((p) => /[\p{L}\p{N}]/u.test(p));
  if (pieces.length === 0) return { samples: silence(0.15), failed: false };
  const parts: Float32Array[] = [];
  let failed = false;
  for (const piece of pieces) {
    try {
      // Voice id is validated in the UI; cast past the narrow keyof-VOICES type.
      const audio = await tts!.generate(piece, { voice: voice as never });
      if (audio.audio && audio.audio.length > 0) parts.push(audio.audio);
      else { failed = true; parts.push(silence(0.3)); }
    } catch {
      failed = true;
      parts.push(silence(0.3));
    }
  }
  if (parts.length === 0) return { samples: silence(0.3), failed: true };
  const total = parts.reduce((n, p) => n + p.length, 0);
  const samples = new Float32Array(total);
  let off = 0;
  for (const p of parts) {
    samples.set(p, off);
    off += p.length;
  }
  return { samples, failed };
}

async function generate(msg: Extract<ToWorker, { type: "generate" }>) {
  if (!tts) {
    post({ type: "error", message: "Model not loaded yet." });
    return;
  }
  const myJob = ++activeJob;
  const { sentences, startIndex, endIndex, have } = msg;
  // One generate() per sentence keeps a stable 1:1 index mapping to the
  // pre-split display, which powers exact highlighting, resume, and sections.
  // A single bad sentence must never halt the rest of the document: it gets a
  // short silent placeholder so the playback queue keeps flowing, and the UI
  // is told which indices were skipped.
  for (let i = startIndex; i < Math.min(endIndex, sentences.length); i++) {
    if (have[i]) continue;
    if (myJob !== activeJob) return; // cancelled / superseded
    const text = sentences[i];
    const { samples, failed } = await synth(text, msg.voice);
    if (myJob !== activeJob) return;
    // Re-encode to 16-bit PCM (see wav.ts) — kokoro's float WAV is unreliable
    // in the browser <audio> element.
    const wav = encodeWav16(samples, SR);
    const duration = samples.length / SR;
    const peaks = computePeaks(samples, SR);
    post(
      { type: "chunk", jobId: msg.jobId, chunk: { index: i, text, wav, duration, peaks } },
      [wav, peaks.buffer],
    );
    if (failed) post({ type: "sentence-error", jobId: msg.jobId, index: i });
    // Let queued cancel and seek messages run before starting another sentence.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  if (myJob === activeJob) post({ type: "done", jobId: msg.jobId });
}

function safeName(s: string): string {
  return (s || "psyonvox").replace(/[/\\?%*:|"<>]/g, "-").replace(/\s+/g, " ").trim().slice(0, 80);
}

type SectionRange = { start: number; end: number; title: string };

function sectionRanges(
  sections: { startIndex: number; title: string }[],
  total: number,
  docTitle: string,
): SectionRange[] {
  if (sections.length === 0) return [{ start: 0, end: total, title: docTitle }];
  const sorted = [...sections].sort((a, b) => a.startIndex - b.startIndex);
  return sorted.map((s, i) => ({
    start: s.startIndex,
    end: i + 1 < sorted.length ? sorted[i + 1].startIndex : total,
    title: s.title,
  }));
}

async function exportAudio(msg: Extract<ToWorker, { type: "export" }>) {
  if (!tts) {
    post({ type: "error", message: "Model not loaded yet." });
    return;
  }
  const myJob = ++activeJob;
  const { sentences, voice, bitrate, mode, sections, docTitle } = msg;
  const total = sentences.length;
  let failedCount = 0;
  const gen = async (i: number) => { const r = await synth(sentences[i], voice); if (r.failed) failedCount++; return r.samples; };

  try {
    if (mode === "zip") {
      const zip = new JSZip();
      const ranges = sectionRanges(sections, total, docTitle);
      let done = 0;
      for (let s = 0; s < ranges.length; s++) {
        const { start, end, title } = ranges[s];
        const writer = new Mp3Writer(SR, bitrate);
        for (let i = start; i < end; i++) {
          if (myJob !== activeJob) return;
          writer.add(await gen(i));
          post({ type: "export-progress", jobId: msg.jobId, done: ++done, total });
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
        zip.file(`${String(s + 1).padStart(2, "0")} ${safeName(title)}.mp3`, writer.finish());
      }
      const data = (await zip.generateAsync({ type: "arraybuffer" })) as ArrayBuffer;
      post(
        { type: "export-done", jobId: msg.jobId, failed: failedCount, data, mime: "application/zip", filename: `${safeName(docTitle)}.zip` },
        [data],
      );
      return;
    }

    // single MP3, optionally with ID3 chapters at section starts
    const writer = new Mp3Writer(SR, bitrate);
    const sectionAt = new Map(sections.map((s) => [s.startIndex, s.title]));
    const chapters: Chapter[] = [];
    let chapStartMs = 0;
    let chapTitle = sectionAt.get(0) ?? docTitle;
    for (let i = 0; i < total; i++) {
      if (myJob !== activeJob) return;
      if (mode === "chapters" && i > 0 && sectionAt.has(i)) {
        const nowMs = Math.round(writer.seconds * 1000);
        chapters.push({ startMs: chapStartMs, endMs: nowMs, title: chapTitle });
        chapStartMs = nowMs;
        chapTitle = sectionAt.get(i)!;
      }
      writer.add(await gen(i));
      post({ type: "export-progress", jobId: msg.jobId, done: i + 1, total });
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    const mp3 = writer.finish();
    let out = mp3;
    if (mode === "chapters") {
      chapters.push({ startMs: chapStartMs, endMs: Math.round(writer.seconds * 1000), title: chapTitle });
      out = concat([buildChapterTag(chapters, docTitle), mp3]);
    }
    const data = out.buffer.slice(
      out.byteOffset,
      out.byteOffset + out.byteLength,
    ) as ArrayBuffer;
    post(
      { type: "export-done", jobId: msg.jobId, failed: failedCount, data, mime: "audio/mpeg", filename: `${safeName(docTitle)}.mp3` },
      [data],
    );
  } catch (err) {
    if (myJob === activeJob) post({ type: "error", message: (err as Error).message ?? String(err) });
  }
}

self.addEventListener("message", async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  try {
    switch (msg.type) {
      case "init":
        await ensureModel(msg);
        post({ type: "ready" });
        break;
      case "generate":
        await generate(msg);
        break;
      case "export":
        await exportAudio(msg);
        break;
      case "cancel":
        activeJob++; // invalidate any running loop
        break;
    }
  } catch (err) {
    post({ type: "error", message: (err as Error).message ?? String(err) });
  }
});
