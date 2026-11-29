import { SpeakingPage } from "./SpeakingPage";

/**
 * Glass top bar. Upper left: the speaking-page tile and wordmark, with the
 * same hover as the CyberPsyon, CertRx and Password Validator tiles (tilt,
 * glow, wordmark turns teal) plus the wave rippling once. Clicking it returns
 * to the start screen when a document is open.
 */
export function Header({
  onHome,
  canGoHome,
  engineReady,
  device,
  dtype,
}: {
  onHome: () => void;
  canGoHome: boolean;
  engineReady: boolean;
  device: string;
  dtype: string;
}) {
  return (
    <header className="pv-header">
      <h1 className="m-0">
        <a
          href="/"
          className="pv-brand"
          aria-label={canGoHome ? "PsyonVox, back to the start screen" : "PsyonVox"}
          onClick={(e) => {
            e.preventDefault();
            if (canGoHome) onHome();
          }}
        >
          <span className="pv-brand-tile" aria-hidden>
            <SpeakingPage size={21} />
          </span>
          <span className="pv-brand-word">PsyonVox</span>
        </a>
      </h1>
      <a className="pv-brand-sub hidden sm:inline" href="https://www.cyberpsyon.com" target="_blank" rel="noreferrer">
        by CyberPsyon
      </a>
      <div className="ml-auto flex items-center gap-2">
        <span className="pv-pill is-live hidden md:inline-flex" title="Documents and audio never leave this device">
          <span className="pv-dot" />
          On-device · nothing uploaded
        </span>
        <span className={`pv-pill${engineReady ? " is-live" : ""}`} title={engineReady ? "Voice engine ready" : "Voice engine not loaded"}>
          <span className="pv-dot" />
          {device} · {dtype}
        </span>
      </div>
    </header>
  );
}
