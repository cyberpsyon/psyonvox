export function Footer() {
  return (
    <footer className="pv-footer">
      <span className="pv-footer-word" aria-hidden>
        PSYONVOX
      </span>
      <p className="m-0 text-sm text-muted">
        Reads your documents aloud with an open voice model that runs in this browser tab. Nothing is uploaded.
      </p>
      <p className="m-0 mt-2 text-xs text-dim">
        Built by{" "}
        <a className="text-accent hover:underline" href="https://www.cyberpsyon.com" target="_blank" rel="noreferrer">
          CyberPsyon
        </a>
      </p>
    </footer>
  );
}
