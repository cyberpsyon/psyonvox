import type { Device, Dtype } from "./device";

/** A generated sentence chunk delivered from the worker to the player. */
export type Chunk = {
  index: number;
  text: string;
  /** WAV audio (44-byte header + PCM) as a transferable ArrayBuffer. */
  wav: ArrayBuffer;
  /** Audio duration in seconds, derived from sample count / sampling rate. */
  duration: number;
  /** Amplitude envelope (0..1, PEAK_RATE bins per second) for the visuals. */
  peaks: Float32Array;
};

// ---- Main thread -> Worker ----
export type ToWorker =
  | {
      type: "init";
      modelId: string;
      device: Device;
      dtype: Dtype;
    }
  | {
      type: "generate";
      jobId: number;
      /** Pre-split sentences; chunk[i] maps 1:1 to sentences[i]. */
      sentences: string[];
      voice: string;
      /** Generate starting from this index (buffer-ahead / resume). */
      startIndex: number;
      endIndex: number; /** exclusive */
      have: boolean[]; /** indices that already have audio and are skipped */
    }
  | {
      type: "export";
      jobId: number;
      sentences: string[];
      voice: string;
      bitrate: number; // kbps
      mode: ExportMode;
      sections: { startIndex: number; title: string }[];
      docTitle: string;
    }
  | { type: "cancel" };

export type ExportMode = "single" | "chapters" | "zip";

// ---- Worker -> Main thread ----
export type FromWorker =
  | { type: "download"; loaded: number; total: number; progress: number; file: string }
  | { type: "ready" }
  | { type: "error"; message: string }
  | { type: "chunk"; jobId: number; chunk: Chunk }
  /** A sentence failed to generate; a silent placeholder chunk was emitted. */
  | { type: "sentence-error"; jobId: number; index: number }
  | { type: "done"; jobId: number }
  | { type: "export-progress"; jobId: number; done: number; total: number }
  | {
      type: "export-done";
      failed: number;
      jobId: number;
      data: ArrayBuffer;
      mime: string;
      filename: string;
    };
