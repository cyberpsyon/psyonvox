import { formatClock } from "../../lib/navigator";
import type { SleepMode } from "../../lib/sleep";

const MINUTES = [10, 20, 30, 45, 60];

export function SleepPanel({
  mode,
  remaining,
  onMinutes,
  onSection,
  onOff,
  onClose,
}: {
  mode: SleepMode;
  remaining: number | null;
  onMinutes: (m: number) => void;
  onSection: () => void;
  onOff: () => void;
  onClose: () => void;
}) {
  return (
    <div className="pv-pop pv-sleep" role="dialog" aria-label="Sleep timer">
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="pv-eyebrow">Sleep timer</span>
        <button onClick={onClose} className="pv-icon-btn h-8 w-8" aria-label="Close sleep timer">
          ✕
        </button>
      </div>
      <p className="mb-3 text-sm text-muted">
        {mode?.kind === "minutes" && remaining != null
          ? `Pausing in ${formatClock(remaining)}.`
          : mode?.kind === "section"
            ? "Pausing at the end of this section."
            : "Pause reading automatically."}
      </p>
      <div className="flex flex-wrap gap-2">
        {MINUTES.map((m) => (
          <button
            key={m}
            className={`pv-ghost pv-sm${mode?.kind === "minutes" && mode.minutes === m ? " is-on" : ""}`}
            onClick={() => onMinutes(m)}
          >
            {m} min
          </button>
        ))}
        <button className={`pv-ghost pv-sm${mode?.kind === "section" ? " is-on" : ""}`} onClick={onSection}>
          End of section
        </button>
        {mode && (
          <button className="pv-danger pv-sm" onClick={onOff}>
            Turn off
          </button>
        )}
      </div>
    </div>
  );
}
