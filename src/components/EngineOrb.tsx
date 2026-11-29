export type OrbState = "off" | "loading" | "ready" | "speaking" | "buffering" | "error";

const LABELS: Record<OrbState, string> = {
  off: "Voice engine not loaded",
  loading: "Voice engine loading",
  ready: "Voice engine ready",
  speaking: "Speaking",
  buffering: "Generating audio",
  error: "Voice engine error",
};

/**
 * Living status orb for the voice engine. Its motion mirrors what the engine
 * is doing: dim when unloaded, a progress ring while the model downloads, a
 * slow breathe when ready, a livelier pulse while speaking. Purely visual;
 * reduced-motion users get a static orb via the global media query.
 */
export function EngineOrb({
  state,
  progress,
  size = 40,
  className = "",
  live = false,
}: {
  /** Follow the live voice level (--pv-level) while speaking. */
  live?: boolean;
  state: OrbState;
  /** 0..1 download progress while loading; undefined = indeterminate. */
  progress?: number;
  size?: number;
  className?: string;
}) {
  const pct = progress == null ? null : Math.max(0, Math.min(1, progress));
  const label =
    state === "loading" && pct != null
      ? `${LABELS.loading}, ${Math.round(pct * 100)}%`
      : LABELS[state];
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`pv-orb-wrap pv-orb--${state} ${className}`}
      style={{ width: size, height: size, ...(live ? { ["--pv-orb-level" as string]: "var(--pv-level)" } : {}) }}
    >
      {state === "loading" && (
        <span
          className={`pv-orb-ring${pct == null ? " pv-orb-ring--spin" : ""}`}
          style={{
            background:
              pct == null
                ? "conic-gradient(#4fddbf 0deg 90deg, #1f2c40 90deg)"
                : `conic-gradient(#4fddbf ${pct * 360}deg, #1f2c40 0deg)`,
          }}
        />
      )}
      {state === "speaking" && <span className="pv-orb-halo" />}
      <span className="pv-orb">
        <span className="pv-orb-swirl" />
      </span>
    </span>
  );
}
