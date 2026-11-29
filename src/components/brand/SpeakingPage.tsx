// The PsyonVox mark: a page with a folded corner whose last line of text has
// become a sound wave (a document, read aloud). Same drawing in the header
// tile, the drop overlay and (rasterized) the favicon. `live` makes the wave
// ripple; the header plays it once on hover.
export function SpeakingPage({ size = 22, live = false, className = "" }: { size?: number; live?: boolean; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      className={`pv-mark${live ? " is-live" : ""} ${className}`}
    >
      <path d="M5.5 2.75h9.25l3.75 3.75v14.75H5.5z" strokeWidth="1.9" />
      <path d="M14.75 2.75v3.75h3.75" strokeWidth="1.9" />
      <path d="M8.5 9.25h4.5" strokeWidth="1.9" />
      <path d="M8.5 12.75h7" strokeWidth="1.9" />
      <path
        className="pv-mark-wave"
        d="M8 17.25c.8-1.9 1.5-1.9 2.25 0s1.45 1.9 2.25 0 1.45-1.9 2.25 0 1.1 1.2 1.6.4"
        strokeWidth="1.9"
      />
    </svg>
  );
}
