// Amplitude envelope of a generated sentence, for the visuals (Voiceprint,
// orb, Stage ring, sound field). Computed once per sentence in the worker
// from the synthesized samples, so the player never routes audio through Web
// Audio: lock-screen / background playback stays exactly as before.

/** Envelope bins per second of audio (25 ms bins). */
export const PEAK_RATE = 40;

/** RMS level that maps to a full-height bar; Kokoro speech sits near 0.05..0.25. */
const REF_RMS = 0.2;

/**
 * RMS per bin, mapped to 0..1 with a fixed reference (not per-sentence max,
 * so a quiet sentence looks quiet) and a soft curve for readable bars.
 */
export function computePeaks(samples: Float32Array, sampleRate: number, rate = PEAK_RATE): Float32Array {
  const bin = Math.max(1, Math.round(sampleRate / rate));
  const n = Math.max(1, Math.ceil(samples.length / bin));
  const out = new Float32Array(n);
  for (let b = 0; b < n; b++) {
    const start = b * bin;
    const end = Math.min(samples.length, start + bin);
    let sum = 0;
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    out[b] = Math.min(1, Math.pow(rms / REF_RMS, 0.75));
  }
  return out;
}

/** Envelope value at `t` seconds into a sentence (0 outside the audio). */
export function levelAt(peaks: Float32Array | undefined, t: number, rate = PEAK_RATE): number {
  if (!peaks || peaks.length === 0 || !(t >= 0)) return 0;
  const i = Math.floor(t * rate);
  return i < peaks.length ? peaks[i] : 0;
}
