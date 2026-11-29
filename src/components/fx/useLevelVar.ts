import { useEffect } from "react";
import { prefersReducedMotion } from "../../lib/fx";

/**
 * While audio plays, write the smoothed live voice level (0..1) to
 * `--pv-level` on <html> every frame, so CSS (orb, play button) can breathe
 * with the voice without React re-rendering. Reduced motion: stays 0.
 */
export function useLevelVar(getLevel: () => number, playing: boolean): void {
  useEffect(() => {
    const root = document.documentElement;
    if (!playing || prefersReducedMotion()) {
      root.style.setProperty("--pv-level", "0");
      return undefined;
    }
    let raf = 0;
    let v = 0;
    const tick = () => {
      const target = getLevel();
      v += (target - v) * (target > v ? 0.45 : 0.12); // fast attack, slow release
      root.style.setProperty("--pv-level", v.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      root.style.setProperty("--pv-level", "0");
    };
  }, [getLevel, playing]);
}
