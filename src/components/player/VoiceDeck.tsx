import { VOICES } from "../../lib/voices";

const GROUPS: { label: string; region: "US" | "UK"; gender: "Female" | "Male" }[] = [
  { label: "American, female", region: "US", gender: "Female" },
  { label: "American, male", region: "US", gender: "Male" },
  { label: "British, female", region: "UK", gender: "Female" },
  { label: "British, male", region: "UK", gender: "Male" },
];

/**
 * All 28 Kokoro voices as cards, with a "hear it" preview (Character.AI's
 * voice preview: hear before you choose). Preview borrows the engine, so it
 * is only offered while reading is paused.
 */
export function VoiceDeck({
  value,
  onChange,
  onPreview,
  onStopPreview,
  previewing,
  canPreview,
  onClose,
}: {
  value: string;
  onChange: (id: string) => void;
  onPreview: (id: string) => void;
  onStopPreview: () => void;
  previewing: string | null;
  canPreview: boolean;
  onClose: () => void;
}) {
  return (
    <div className="pv-pop pv-deck pv-scroll" role="dialog" aria-label="Choose a voice">
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="pv-eyebrow">Voice deck</span>
        <button onClick={onClose} className="pv-icon-btn h-8 w-8" aria-label="Close voice deck">
          ✕
        </button>
      </div>
      {!canPreview && <p className="mb-3 text-xs text-muted">Pause reading to preview voices.</p>}
      {GROUPS.map((g) => (
        <div key={g.label} className="mb-4">
          <h4 className="pv-micro mb-2 text-dim">{g.label}</h4>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {VOICES.filter((v) => v.region === g.region && v.gender === g.gender).map((v) => {
              const on = v.id === value;
              const playing = previewing === v.id;
              return (
                <li key={v.id} className={`pv-voice${on ? " is-on" : ""}`}>
                  <button className="pv-voice-main" onClick={() => onChange(v.id)} aria-pressed={on} title={`Use ${v.label}`}>
                    <span className={`pv-avatar pv-avatar-${v.region.toLowerCase()}${v.gender === "Male" ? " is-m" : ""}`} aria-hidden>
                      {v.label.slice(0, 2)}
                    </span>
                    <span className="min-w-0 text-left">
                      <span className="block truncate text-sm font-semibold">
                        {v.label}
                        {v.id === "af_heart" ? " ★" : ""}
                      </span>
                      <span className="pv-micro block text-[9px] text-dim">{on ? "in use" : `${v.region} · ${v.gender}`}</span>
                    </span>
                  </button>
                  <button
                    className={`pv-hear${playing ? " is-playing" : ""}`}
                    disabled={!canPreview}
                    onClick={() => (playing ? onStopPreview() : onPreview(v.id))}
                    aria-label={playing ? `Stop ${v.label} preview` : `Hear ${v.label}`}
                    title={canPreview ? `Hear ${v.label}` : "Pause reading to preview"}
                  >
                    {playing ? (
                      <span className="pv-ticks" aria-hidden>
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                    ) : (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
