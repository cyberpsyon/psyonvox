import { useEffect, useRef } from "react";

const SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ["Space"], action: "Play / pause" },
  { keys: ["←", "→"], action: "Previous / next sentence" },
  { keys: ["[", "]"], action: "Previous / next section" },
  { keys: ["R"], action: "Rewind 10 seconds" },
  { keys: ["B"], action: "Bookmark the current sentence" },
  { keys: ["F"], action: "Focus mode on / off" },
  { keys: ["M"], action: "Document map on / off" },
  { keys: ["?"], action: "Show / hide this list" },
  { keys: ["Esc"], action: "Close this list or focus mode" },
];

/** Modal list of keyboard shortcuts. Opened with "?" or the player-bar button. */
export function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-bg/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-lg border border-border bg-surface p-5 shadow-xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 id="shortcuts-title" className="text-sm font-semibold">
            Keyboard shortcuts
          </h2>
          <button
            ref={closeRef}
            onClick={onClose}
            aria-label="Close"
            className="rounded-md px-2 py-1 text-muted hover:bg-bg hover:text-text"
          >
            ✕
          </button>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {SHORTCUTS.map((s) => (
            <div key={s.action} className="contents">
              <dt className="flex gap-1">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="rounded border border-border bg-bg px-1.5 py-0.5 font-mono text-xs text-text"
                  >
                    {k}
                  </kbd>
                ))}
              </dt>
              <dd className="text-muted">{s.action}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-muted">
          Shortcuts are ignored while typing in a text field.
        </p>
      </div>
    </div>
  );
}
