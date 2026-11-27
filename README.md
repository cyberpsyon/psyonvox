# PsyonVox

**Browser-based, privacy-first text-to-speech reader for study material.** Load a
PDF, Word doc, PowerPoint, EPUB, or Markdown file and it reads aloud using the
open-source **Kokoro-82M** voice model running **entirely in your browser**. It
is free, private (your files never leave your device), and shareable as a static
site. A companion **Python batch script** converts whole folders to MP3 locally
at full speed.

Built by [CyberPsyon](https://cyberpsyon.com). **Try it live: [voice.cyberpsyon.com](https://voice.cyberpsyon.com)**

## Features

- **Universal input.** PDF, Markdown, TXT, Word (`.docx`), PowerPoint (`.pptx`),
  EPUB. Format parsers are lazy-loaded, so the app starts fast and only fetches
  the parser a file actually needs.
- **In-browser TTS.** Kokoro-82M via `kokoro-js`; all generation runs in a Web
  Worker so the UI never freezes. Auto-selects WebGPU (fp32) when available,
  otherwise wasm (q8), with a manual override, including a **wasm lite (q4,
  ~45 MB)** engine for metered connections that the app suggests automatically
  when it detects data-saver mode. The model downloads once and is cached on the
  device.
- **Real audiobook player.** Gapless streaming playback, 27+ voices grouped by
  accent and gender, one-tap **speed presets (1x / 1.25x / 1.5x / 2x)** plus a
  fine-adjust slider (0.5x to 2x, pitch-preserved), follow-along **sentence
  highlighting** with estimated word tracking, a document progress bar with
  sentence counter, sentence/section navigation, 10-second rewind,
  click-any-sentence, resume + bookmarks + recent files, and Media Session
  (lock-screen / headphone) controls.
- **Keyboard shortcuts.** `Space` play/pause, `←`/`→` previous/next sentence,
  `[`/`]` previous/next section, `R` rewind 10 s, `B` bookmark, `F` focus mode,
  `M` document map, `?` shows the full list.
- **Focus mode and document map.** Focus mode shows the current sentence large
  and centered with the estimated word highlight, neighbours faded around it.
  The document map shows every sentence as a tile (heard, current, bookmarked,
  skipped) and jumps playback to any tile you click. A live engine orb shows
  whether the voice model is loading, ready, generating, or speaking.
- **Text intelligence.** Shared pronunciation dictionary (NIST, ISO, CVE, SIEM,
  and more), user-extendable in Settings; junk-skipping (URLs, citations,
  footnotes); acronym spell-out; code/table blocks announced and skipped (or
  read in full if you prefer); multi-column PDF reading order; scanned-PDF
  detection.
- **MP3 export.** Single file, single file + ID3 chapter markers, or one MP3
  per section zipped (the always-works chapter fallback); 64/96/128 kbps, with
  live progress and cancel.
- **Privacy.** Everything runs locally in the browser. Nothing is uploaded, and
  fonts are bundled so the page makes no third-party requests at all. A
  **Privacy & storage** panel shows how much space the site uses and lets you
  delete the cached model or wipe saved positions, bookmarks, and settings.

## How to use

1. **Load the voice model.** On first visit, pick an engine (or leave it on
   Auto) and click **Load voice model**. This is a one-time download of
   ~45-90 MB on the wasm paths or ~330 MB on WebGPU, cached on your device
   afterwards.
2. **Open a document.** Drag and drop it anywhere on the dropzone, or click the
   dropzone to browse. The extracted text appears in the reader below.
3. **Tune it (optional).** Open **Settings** to toggle junk-skipping, acronym
   spell-out, or code-block reading, pick a reader text size, and add custom
   pronunciations (e.g. `Kubernetes → koo-ber-net-eez`). Overrides affect
   speech only; on-screen text is unchanged.
4. **Hit Read aloud.** The current sentence highlights as it's spoken, with
   estimated word tracking, and the page follows along without fighting your
   own scrolling. Click any sentence to jump there.
5. **Drive it from the player bar.** Play/pause, sentence and section skips,
   10-second rewind, speed presets or the fine slider, and the voice picker.
   The thin bar along the top of the player shows overall document progress.
   Media keys and lock-screen controls work too.
6. **Come back later.** Progress is saved automatically. Reopen the same file
   and a **Resume at sentence N** button picks up where you left off; bookmarks
   mark spots to jump back to. Only positions are stored, never file contents.
   Your engine choice is remembered too, and once the model has loaded once it
   loads automatically on the next visit (from the on-device cache).
7. **Export to MP3.** Choose a format (single file, chaptered file, or
   per-section ZIP) and bitrate, then **Export**. Generation runs at full speed
   independent of playback and can be cancelled mid-way.

**Word tracking is estimated.** Kokoro emits no word timestamps, so each
sentence's duration is spread across its words by length. Sentence highlighting
is exact; word highlighting is a close approximation.

## Quickstart: web app

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build
```

## Quickstart: Python batch script

Converts a folder of documents to MP3 recursively (mirrored output), resumable.
Full details in [`scripts/psyonvox-batch/README.md`](scripts/psyonvox-batch/README.md).

```bash
# System deps first: espeak-ng and ffmpeg
cd scripts/psyonvox-batch
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python psyonvox_batch.py /path/to/materials --out ./audiobooks --voice af_heart
```

Both the web app and the batch script read the same
[`shared/pronunciations.json`](shared/pronunciations.json), so pronunciation is
consistent across the two.

## Deploy

`npm run build` produces a static `dist/`. Host it on any static host
(Cloudflare Pages, Netlify, GitHub Pages, etc.). No server required.

`public/_headers` ships a strict Content Security Policy plus the usual
hardening headers (no framing, no referrer, nosniff, cross-origin opener
isolation). Cloudflare Pages and Netlify apply it automatically; on other hosts
copy those headers into your server config. The CSP allows outbound connections
only to Hugging Face (model download) and jsDelivr (onnxruntime fallback).

Files larger than 250 MB are refused before parsing so a single document cannot
exhaust the tab.

## Privacy

Documents are parsed on-device and audio is generated on-device by a model that
runs in your browser. Nothing is uploaded; your files never leave your device.
Resume positions, bookmarks, and settings live in your browser's local storage;
file contents are never stored. The only network requests the app makes are the
one-time model download from Hugging Face and the initial page load. The
**Privacy & storage** panel at the bottom of the page shows what is stored and
clears it on request.

## Credits

- Voice model: **Kokoro-82M** by hexgrad (Apache-2.0).
- In-browser inference: **kokoro-js** / transformers.js by Xenova.
- PDF: **pdf.js**. Word: **mammoth**. Markdown: **marked**. MP3: **@breezystack/lamejs**.

## License

MIT (see [LICENSE](LICENSE)). Kokoro is Apache-2.0 (compatible).
