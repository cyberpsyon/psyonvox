// Motion layer (TypeScript port of CertRx's fx.js / cyberpsyon.com's reveal
// module): scroll reveals, pointer spotlight, header scroll progress.
// Everything respects prefers-reduced-motion.

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

let observer: IntersectionObserver | null = null;

/** Reveal [data-reveal] nodes as they scroll in. Safe to call after every render. */
export function scanReveals(): void {
  if (typeof document === "undefined") return;
  const els = document.querySelectorAll<HTMLElement>("[data-reveal]:not(.reveal-in)");
  if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
    els.forEach((el) => el.classList.add("reveal-in"));
    return;
  }
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("reveal-in");
            observer?.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.06 },
    );
  }
  els.forEach((el) => {
    if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add("reveal-in");
    else observer!.observe(el);
  });
  document.documentElement.classList.add("reveal-ready");
}

let installed = false;

/** Pointer spotlight on [data-spotlight] and --scroll on <html>. Installed once. */
export function installFx(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const root = document.documentElement;
  const fine = window.matchMedia("(pointer: fine)");
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const max = root.scrollHeight - window.innerHeight;
      root.style.setProperty("--scroll", max > 0 ? (window.scrollY / max).toFixed(4) : "0");
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  onScroll();
  document.addEventListener(
    "pointermove",
    (e) => {
      if (!fine.matches || !(e.target instanceof Element)) return;
      const spot = e.target.closest<HTMLElement>("[data-spotlight]");
      if (!spot) return;
      const r = spot.getBoundingClientRect();
      spot.style.setProperty("--mx", `${e.clientX - r.left}px`);
      spot.style.setProperty("--my", `${e.clientY - r.top}px`);
    },
    { passive: true },
  );
}
