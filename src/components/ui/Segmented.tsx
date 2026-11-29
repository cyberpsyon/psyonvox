import { useRef } from "react";
import { useSegmentThumb } from "./useSegmentThumb";

/** Segmented control with a sliding thumb. Buttons carry aria-pressed. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  className = "",
  disabled,
}: {
  options: { value: T; label: string; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const live = useSegmentThumb(ref, value);
  return (
    <div ref={ref} role="group" aria-label={label} className={`pv-seg${live ? " is-live" : ""} ${className}`}>
      <span aria-hidden className={`pv-seg-thumb${live ? " is-on" : ""}`} />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            disabled={disabled}
            title={o.title}
            aria-pressed={on}
            data-seg-on={on ? "true" : "false"}
            className={`pv-seg-btn${on ? " is-on" : ""} disabled:opacity-50`}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
