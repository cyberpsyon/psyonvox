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
- **The Voice Console.** The docked player is built around the voice itself:
  - **Voiceprint.** A dot-matrix waveform of the real audio around the
    playhead. Heard audio is teal, upcoming audio is pale, and sentences
    still being synthesized shimmer. Click anywhere on it to seek.
  - **Chapter Rail.** The whole document as one bar, with each section sized
    by its listening time. It shows what has been heard, what has already
    been synthesized, and your bookmarks. Hover for the section and time; it
    works with the keyboard too.
  - **Transport.** A play button whose ring fills as the sentence plays, an
    orb that swells with the voice, and a "now reading" line.
  - **Speed.** Presets (1x to 2x) plus a fine slider from 0.5x to 2x; pitch
    is preserved.
  - Gapless playback, resume, bookmarks, recent files, and lock-screen and
    headphone controls (Media Session).
- **Voice Deck with preview.** All the Kokoro voices on cards, grouped by
  accent and gender. Press play on any card to hear a short line in that voice
  before you switch (while reading is paused).
- **Sleep timer.** Pause after 10, 20, 30, 45 or 60 minutes, or at the end of
  the current section.
- **The Navigator.** The document map, rebuilt as a tool:
  - Header with overall progress, time listened and time left, plus "Jump
    to now" and "Next unheard".
  - **Outline:** sections with duration and progress, which expand into
    sentence tiles with hover previews.
  - **Search:** find any words; results jump straight to that point in the
    audio, and matches are marked in the text.
  - **Bookmarks:** each one shown with its position.
  - It is a side panel on desktop and a slide-over sheet on phones.
- **Stage.** Full-screen listening view: the orb ringed by a radial voiceprint
  that pulses with the voice, with the current sentence large and centred.
- **Follow along without fighting you.** The reader follows playback. Scroll
  away to read ahead and it stops following; a "Back to reading position" pill
  brings you back.
- **Keyboard shortcuts.** `Space` play/pause, `←`/`→` previous/next sentence,
  `[`/`]` previous/next section, `R` rewind 10 s, `B` bookmark, `F` stage,
  `N` navigator, `/` search, `V` voice deck, `S` sleep timer, `?` shows the
  full list.
- **Text intelligence.** Shared pronunciation dictionary (NIST, ISO, CVE, SIEM,
  and more), user-extendable in Settings; junk-skipping (URLs, citations,
  footnotes); acronym spell-out; code/table blocks announced and skipped (or
  read in full if you prefer); multi-column PDF reading order; scanned-PDF
  detection.
- **MP3 export.** Single file, single file + ID3 chapter markers, or one MP3
  per section zipped (the always-works chapter fallback); 64/96/128 kbps, with
  live progress and cancel.
- **Privacy.** Everything runs locally in the browser. Nothing is uploaded, and
  fonts (Mona Sans and Martian Mono) are self-hosted, so the page itself makes
  no third-party requests. A
  **Privacy & storage** panel shows how much space the site uses and lets you
  delete the cached model or wipe saved positions, bookmarks, and settings.

## How to use

1. **Load the voice model.** On first visit, pick an engine (or leave it on
   Auto) and click **Load voice model**. This is a one-time download of
   ~45-90 MB on the wasm paths or ~330 MB on WebGPU, cached on your device
   afterwards.
2. **Open a document.** Drop it anywhere on the page, click **Open file**, or
   paste text into the box. The extracted text appears in the reader below.
3. **Tune it (optional).** Open **Settings** to toggle junk-skipping, acronym
   spell-out, or code-block reading, pick a reader text size, and add custom
   pronunciations (e.g. `Kubernetes → koo-ber-net-eez`). Overrides affect
   speech only; on-screen text is unchanged.
4. **Hit Read aloud.** The current sentence highlights as it's spoken, with
   estimated word tracking, and the page follows along without fighting your
   own scrolling. Click any sentence to jump there.
5. **Drive it from the Voice Console.** Play/pause, sentence and section skips,
   10-second rewind, speed, the Voice Deck and the sleep timer. Click the
   voiceprint or the Chapter Rail to seek. Open the **Navigator** (`N`) to see
   the outline, search the text (`/`) or manage bookmarks. Media keys and
   lock-screen controls work too.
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

## Design

PsyonVox uses Design System v2 "Blueprint Glass", shared with
[cyberpsyon.com](https://www.cyberpsyon.com), CertRx and Password Validator:
- A dark blueprint grid with teal accents and glass panels.
- Mona Sans for text and headings; Martian Mono for small labels.
- On desktop, a faint WebGL "sound field" behind the page moves with the voice.

The logo is a page whose last line of text is a sound wave. The favicons
(`scripts/make-icons.py`, needs Pillow) follow the family style: a dark square
with teal corner brackets.

Every animation respects `prefers-reduced-motion`. The visuals read a
per-sentence amplitude envelope computed in the worker, so audio still plays
through plain `<audio>` elements and background playback is unaffected.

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
