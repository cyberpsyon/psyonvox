import { useEffect, useRef } from "react";
import { levelAt } from "../../lib/peaks";
import { prefersReducedMotion } from "../../lib/fx";

/**
 * Stage centrepiece: a ring of bars around the orb, drawn from the current
 * sentence's real envelope (the last ~2 s sweep around the circle), pulsing
 * with the voice. Reduced motion: a static ring.
 */
export function RadialPrint({
  peaks,
  currentTime,
  getLevel,
  size = 340,
}: {
  peaks: Float32Array | undefined;
  currentTime: number;
  getLevel: () => number;
  size?: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ peaks, currentTime, getLevel });
  live.current = { peaks, currentTime, getLevel };

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return undefined;
    const reduce = prefersReducedMotion();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = size * dpr;
    c.height = size * dpr;
    let raf = 0;
    let lvl = 0;
    const N = 96;
    const draw = (now: number) => {
      const { peaks, currentTime, getLevel } = live.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const target = getLevel();
      lvl += (target - lvl) * 0.25;
      const cx = size / 2;
      const r0 = size * 0.27;
      const span = size * 0.2;
      const spin = reduce ? 0 : now / 9000;
      for (let i = 0; i < N; i++) {
        const back = (i / N) * 2; // seconds behind the playhead
        const a = levelAt(peaks, currentTime - back);
        const amp = reduce ? 0.18 : 0.06 + a * (0.55 + lvl * 0.45);
        const ang = (i / N) * Math.PI * 2 - Math.PI / 2 + spin;
        const x0 = cx + Math.cos(ang) * r0;
        const y0 = cx + Math.sin(ang) * r0;
        const x1 = cx + Math.cos(ang) * (r0 + amp * span);
        const y1 = cx + Math.sin(ang) * (r0 + amp * span);
        const fade = 1 - i / N;
        ctx.strokeStyle = `rgba(79,221,191,${0.25 + 0.7 * fade})`;
        ctx.lineWidth = 2.4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  return <canvas ref={ref} aria-hidden style={{ width: size, height: size }} className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />;
}
