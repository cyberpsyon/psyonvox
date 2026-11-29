import { useState } from "react";
import type { SpeechOptions } from "../lib/pronounce";
import type { TextSize } from "./Reader";
import { Segmented } from "./ui/Segmented";
import { Icon } from "./ui/Icon";

const TEXT_SIZES: { id: TextSize; label: string }[] = [
  { id: "s", label: "S" },
  { id: "m", label: "M" },
  { id: "l", label: "L" },
  { id: "xl", label: "XL" },
];

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="pv-switch text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="pv-switch-track" aria-hidden />
      <span>
        <span className="text-text">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}

export function Settings({
  opts,
  onOpts,
  includeCode,
  onIncludeCode,
  userTerms,
  onAddTerm,
  onRemoveTerm,
  textSize,
  onTextSize,
}: {
  opts: SpeechOptions;
  onOpts: (o: SpeechOptions) => void;
  includeCode: boolean;
  onIncludeCode: (v: boolean) => void;
  userTerms: Record<string, string>;
  onAddTerm: (term: string, say: string) => void;
  onRemoveTerm: (term: string) => void;
  textSize: TextSize;
  onTextSize: (s: TextSize) => void;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [say, setSay] = useState("");

  const add = () => {
    const t = term.trim();
    const s = say.trim();
    if (!t || !s) return;
    onAddTerm(t, s);
    setTerm("");
    setSay("");
  };

  return (
    <section className="pv-glass mb-4 overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-5 py-4 text-left"
      >
        <span className="text-accent">
          <Icon name="sliders" size={18} />
        </span>
        <span className="flex-1">
          <span className="block text-sm font-semibold">Reading settings</span>
          <span className="block text-xs text-muted">Pronunciation, what gets read, text size</span>
        </span>
        <span className={`pv-acc-caret text-muted${open ? " rotate-180" : ""}`} aria-hidden>
          ▾
        </span>
      </button>

      {open && (
        <div className="border-t border-white/5 px-5 py-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Toggle
              label="Skip junk"
              hint="URLs, citations like [12] or (Smith, 2020), footnote markers"
              checked={opts.stripJunk}
              onChange={(v) => onOpts({ ...opts, stripJunk: v })}
            />
            <Toggle
              label="Spell out acronyms"
              hint="Unknown all-caps read letter-by-letter"
              checked={opts.spellUnknownAcronyms}
              onChange={(v) => onOpts({ ...opts, spellUnknownAcronyms: v })}
            />
            <Toggle
              label="Read code blocks"
              hint="Off = announce “code block” and skip"
              checked={includeCode}
              onChange={onIncludeCode}
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <h4 className="pv-micro text-muted">
              Reader text size
            </h4>
            <Segmented<TextSize>
              label="Reader text size"
              value={textSize}
              onChange={onTextSize}
              options={TEXT_SIZES.map((t) => ({ value: t.id, label: t.label }))}
            />
          </div>

          <div className="mt-5">
            <h4 className="pv-micro mb-2 text-muted">
              Custom pronunciations
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Term (e.g. Kubernetes)"
                className="pv-input min-w-0 flex-1"
              />
              <span className="text-muted">→</span>
              <input
                value={say}
                onChange={(e) => setSay(e.target.value)}
                placeholder="Say it as (e.g. koo-ber-net-eez)"
                onKeyDown={(e) => e.key === "Enter" && add()}
                className="pv-input min-w-0 flex-1"
              />
              <button
                onClick={add}
                className="pv-btn pv-sm"
              >
                Add
              </button>
            </div>

            {Object.keys(userTerms).length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {Object.entries(userTerms).map(([t, s]) => (
                  <li
                    key={t}
                    className="flex items-center gap-2 rounded-full border border-border bg-bg/80 py-1 pl-3 pr-1 text-sm"
                  >
                    <span className="text-[13px]">
                      {t} → {s}
                    </span>
                    <button
                      onClick={() => onRemoveTerm(t)}
                      aria-label={`Remove ${t}`}
                      className="pv-icon-btn h-7 w-7 hover:!text-danger"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-muted">
              Overrides apply to speech only; the on-screen text is unchanged. The
              base dictionary already covers NIST, ISO, CVE, SIEM, and more.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
