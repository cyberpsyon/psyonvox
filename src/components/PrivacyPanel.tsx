import { useCallback, useEffect, useState } from "react";
import {
  clearAllData,
  clearModelCache,
  requestPersistentStorage,
  storageInfo,
  type StorageInfo,
} from "../lib/store";

function fmtMB(bytes: number): string {
  const mb = bytes / 1_000_000;
  if (mb >= 1000) return `${(mb / 1000).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

/**
 * "What is this site storing on my device, and how do I get rid of it?"
 * Everything here acts on the browser only: there is no server to talk to.
 */
export function PrivacyPanel({
  modelReady,
  onDataCleared,
}: {
  modelReady: boolean;
  /** Called after saved progress / bookmarks / settings are wiped. */
  onDataCleared: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const refresh = useCallback(() => {
    void storageInfo().then(setInfo);
  }, []);

  useEffect(() => {
    if (open) refresh();
  }, [open, refresh, modelReady]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setStatus(null);
    try {
      await fn();
      setStatus(label);
    } catch (err) {
      setStatus(`Failed: ${(err as Error).message ?? String(err)}`);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  return (
    <section className="pv-glass mt-8 overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-5 py-4 text-sm font-semibold"
      >
        <span>Privacy &amp; storage</span>
        <span className="font-mono text-xs text-muted">{open ? "▾" : "▸"}</span>
      </button>

      {open && (
        <div className="border-t border-white/5 px-5 py-5 text-sm">
          <p className="mb-3 text-muted">
            Nothing is uploaded. Documents are parsed on this device and audio is
            generated on this device. The browser keeps three things: the voice
            model (so it downloads once), reading positions and bookmarks (keyed
            by a content hash, never the text itself), and your settings.
          </p>

          {info && (
            <div className="pv-micro mb-4 text-muted">
              <div className="mb-1 flex justify-between">
                <span>This site is using {fmtMB(info.usage)} of browser storage</span>
                <span>{info.quota > 0 ? `${fmtMB(info.quota)} available` : ""}</span>
              </div>
              {info.quota > 0 && (
                <div
                  role="progressbar"
                  aria-label="Browser storage used by this site"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round((info.usage / info.quota) * 100)}
                  className="pv-rail-track"
                >
                  <div
                    className="pv-rail-fill"
                    style={{ width: `${Math.max(1, Math.min(100, (info.usage / info.quota) * 100))}%` }}
                  />
                </div>
              )}
              <p className="mt-2">
                {info.persisted
                  ? "Storage is marked persistent: the browser will not evict the cached model under pressure."
                  : "Storage is not yet marked persistent, so the browser may evict the cached model when space is tight."}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {info && !info.persisted && (
              <button
                disabled={busy}
                onClick={() =>
                  run("Persistence requested. Some browsers grant it silently, others only after you bookmark or install the site.", async () => {
                    await requestPersistentStorage();
                  })
                }
                className="pv-ghost pv-sm"
              >
                Keep model cached
              </button>
            )}
            <button
              disabled={busy}
              onClick={() =>
                run("Cached voice model deleted. It will download again on the next load.", clearModelCache)
              }
              className="pv-ghost pv-sm"
            >
              Delete cached voice model
            </button>
            {confirmWipe ? (
              <span className="flex items-center gap-2">
                <button
                  disabled={busy}
                  onClick={() => {
                    setConfirmWipe(false);
                    void run("Saved positions, bookmarks, and settings cleared.", async () => {
                      await clearAllData();
                      onDataCleared();
                    });
                  }}
                  className="pv-danger pv-sm"
                >
                  Yes, clear everything
                </button>
                <button
                  onClick={() => setConfirmWipe(false)}
                  className="pv-ghost pv-sm"
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                disabled={busy}
                onClick={() => setConfirmWipe(true)}
                className="pv-danger pv-sm"
              >
                Clear saved data
              </button>
            )}
          </div>

          {status && (
            <p role="status" className="mt-3 text-xs text-accent-bright">
              {status}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
