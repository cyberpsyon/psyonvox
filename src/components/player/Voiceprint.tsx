import { useEffect, useRef } from "react";
import { levelAt, PEAK_RATE } from "../../lib/peaks";
import { timeToSentence } from "../../lib/navigator";
import { prefersReducedMotion } from "../../lib/fx";

/**
 * The Voiceprint: a dot-matrix waveform of the real audio around the
 * playhead (Perplexity voice mode's dotted wave, applied to a document).
 * Heard audio is teal, upcoming audio is pale, sentences not synthesized yet
 * shimmer as dim dots. Sentence boundaries get a tick. Click to seek: inside
 * the current sentence it scrubs, elsewhere it jumps to that sentence.
 * Decorative for assistive tech; the Chapter Rail is the accessible scrubber.
 */
export function Voiceprint({
  peaks,
  cum,
  current,
  currentTime,
  windowSec = 20,
  height = 56,
  onSeekSentence,
  onSeekWithin,
}: {
  peaks: (Float32Array | undefined)[];
  /** Prefix sums of per-sentence seconds (navigator.cumulative). */
  cum: number[];
  current: number;
  currentTime: number;
  windowSec?: number;
  height?: number;
  onSeekSentence: (i: number) => void;
  onSeekWithin: (t: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ peaks, cum, current, currentTime, windowSec });
  live.current = { peaks, cum, current, currentTime, windowSec };
  const rafRef = useRef(0);
  const drawRef = useRef<((now: number) => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const reduce = prefersReducedMotion();

    const draw = (now: number) => {
      const { peaks, cum, current, currentTime, windowSec } = live.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const n = cum.length - 1;
      if (n <= 0 || w === 0) return;

      const cur = Math.max(0, current);
      const playT = cum[cur] + (current >= 0 ? currentTime : 0);
      const step = 4; // px between dot columns
      const rowGap = 4;
      const maxRows = Math.max(2, Math.floor((h - 10) / rowGap / 2));
      const mid = h / 2;
      const shimmer = reduce ? 0.5 : 0.5 + 0.5 * Math.sin(now / 380);

      let lastS = -1;
      for (let x = step / 2; x < w; x += step) {
        const tc = playT + ((x - w / 2) / w) * windowSec;
        if (tc < 0 || tc > cum[n]) continue;
        const s = timeToSentence(cum, tc);
        const local = tc - cum[s];
        const p = peaks[s];
        const past = tc <= playT;
        if (s !== lastS) {
          if (lastS !== -1) {
            ctx.fillStyle = "rgba(226,232,240,0.22)";
            ctx.fillRect(x - step / 2, h - 5, 1, 5);
          }
          lastS = s;
        }
        if (!p) {
          // Not synthesized yet: a single dim dot, gently shimmering.
          ctx.fillStyle = `rgba(148,163,184,${0.12 + 0.18 * shimmer * (((x / step) | 0) % 3 === 0 ? 1 : 0.4)})`;
          ctx.beginPath();
          ctx.arc(x, mid, 1, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        const amp = levelAt(p, local, PEAK_RATE);
        const rows = Math.max(1, Math.round(amp * maxRows));
        const near = Math.max(0, 1 - Math.abs(x - w / 2) / (w / 2));
        for (let r = -rows; r <= rows; r++) {
          const y = mid + r * rowGap;
          if (past) ctx.fillStyle = `rgba(37,194,160,${0.35 + 0.6 * near})`;
          else ctx.fillStyle = `rgba(226,232,240,${0.16 + 0.5 * near})`;
          ctx.beginPath();
          ctx.arc(x, y, r === 0 ? 1.4 : 1.15, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Playhead.
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "rgba(79,221,191,0)");
      grad.addColorStop(0.5, "rgba(79,221,191,1)");
      grad.addColorStop(1, "rgba(79,221,191,0)");
      ctx.fillStyle = grad;
      ctx.shadowColor = "rgba(79,221,191,0.9)";
      ctx.shadowBlur = 10;
      ctx.fillRect(w / 2 - 1, 2, 2, h - 4);
      ctx.shadowBlur = 0;
    };

    drawRef.current = draw;

    // Redraw every frame while the tab is visible (the shimmer moves);
    // with reduced motion, only when props change (handled below).
    const loop = (now: number) => {
      draw(now);
      if (!reduce) rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    const onVis = () => {
      cancelAnimationFrame(rafRef.current);
      if (!document.hidden) rafRef.current = requestAnimationFrame(loop);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      drawRef.current = null;
      cancelAnimationFrame(rafRef.current);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  // Reduced motion: the loop does not run, so redraw on data changes.
  useEffect(() => {
    if (prefersReducedMotion()) drawRef.current?.(0);
  }, [peaks, cum, current, currentTime]);

  const seek = (clientX: number) => {
    const canvas = canvasRef.current;
    const n = cum.length - 1;
    if (!canvas || n <= 0) return;
    const r = canvas.getBoundingClientRect();
    const cur = Math.max(0, current);
    const playT = cum[cur] + (current >= 0 ? currentTime : 0);
    const tc = Math.max(0, Math.min(cum[n] - 0.01, playT + ((clientX - r.left - r.width / 2) / r.width) * windowSec));
    const s = timeToSentence(cum, tc);
    if (s === current) onSeekWithin(tc - cum[s]);
    else onSeekSentence(s);
  };

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pv-voiceprint"
      style={{ height }}
      onClick={(e) => seek(e.clientX)}
      title="Click to jump in the audio"
    />
  );
}
