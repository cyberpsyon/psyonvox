import type { TextItem } from "pdfjs-dist/types/src/display/api";
import type { Token } from "marked";

// Format libraries are dynamically imported so each one downloads only when a
// file of that type is actually opened — keeps the initial bundle small.
let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjs, workerMod] = await Promise.all([
        import("pdfjs-dist"),
        // Vite resolves the pdf.js worker as a dedicated worker bundle.
        import("pdfjs-dist/build/pdf.worker.mjs?worker"),
      ]);
      pdfjs.GlobalWorkerOptions.workerPort = new workerMod.default();
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

export type BlockKind = "heading" | "text" | "code" | "table";
export type Block = { kind: BlockKind; text: string };

export type ExtractResult = {
  blocks: Block[];
  text: string; // flattened, for word count / preview / scanned check
  kind: "pdf" | "markdown" | "text" | "docx" | "pptx" | "epub";
  likelyScanned?: boolean;
  /** Human-readable warnings about content that could not be extracted. */
  notices?: string[];
};

export const ACCEPT = ".pdf,.md,.markdown,.txt,.docx,.pptx,.epub";

// Everything is parsed in memory (and zip-based formats are fully inflated),
// so an oversized or malicious file could exhaust the tab. Refuse early with a
// clear message instead of crashing mid-extraction.
export const MAX_FILE_MB = 250;

export async function extractFile(file: File): Promise<ExtractResult> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    throw new Error(
      `That file is ${Math.round(file.size / 1024 / 1024)} MB. The limit is ${MAX_FILE_MB} MB so the browser tab stays responsive.`,
    );
  }
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return extractPdf(file);
  if (name.endsWith(".docx")) return extractDocx(file);
  if (name.endsWith(".pptx")) return extractPptx(file);
  if (name.endsWith(".epub")) return extractEpub(file);
  if (name.endsWith(".md") || name.endsWith(".markdown")) {
    const blocks = await markdownBlocks(await file.text(), { indentedCodeAsText: false });
    return { blocks, text: flatten(blocks), kind: "markdown" };
  }
  const blocks = plainBlocks(cleanText(await file.text()));
  return { blocks, text: flatten(blocks), kind: "text" };
}

/** Pasted text is treated as markdown only on clear evidence. */
function looksLikeMarkdown(raw: string): boolean {
  if (/^(#{1,6}\s+\S|```)/m.test(raw)) return true;
  const listy = raw.match(/^(?:[-*+]\s\S|\d+\.\s\S|>\s)/gm) ?? [];
  return listy.length >= 3;
}

/** Pasted (or otherwise raw) text: parse as markdown when it looks like it. */
export async function extractText(raw: string): Promise<ExtractResult> {
  if (looksLikeMarkdown(raw)) {
    const blocks = await markdownBlocks(raw, { indentedCodeAsText: true });
    return { blocks, text: flatten(blocks), kind: "markdown" };
  }
  const blocks = plainBlocks(cleanText(raw));
  return { blocks, text: flatten(blocks), kind: "text" };
}

// ---------- Word (.docx) ----------
async function extractDocx(file: File): Promise<ExtractResult> {
  const mammoth = (await import("mammoth")).default;
  const { value } = await mammoth.extractRawText({
    arrayBuffer: await file.arrayBuffer(),
  });
  const blocks = plainBlocks(cleanText(value));
  return { blocks, text: flatten(blocks), kind: "docx" };
}

// ---------- PowerPoint (.pptx) ----------
async function extractPptx(file: File): Promise<ExtractResult> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideNames = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => slideNum(a) - slideNum(b));
  const parser = new DOMParser();
  const blocks: Block[] = [];
  let failedSlides = 0;
  for (let i = 0; i < slideNames.length; i++) {
    blocks.push({ kind: "heading", text: `Slide ${i + 1}` });
    try {
      const xml = await zip.file(slideNames[i])!.async("string");
      const doc = parser.parseFromString(xml, "application/xml");
      const runs = Array.from(doc.getElementsByTagName("a:t"))
        .map((n) => n.textContent ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (runs) blocks.push({ kind: "text", text: runs });
    } catch {
      failedSlides++; // keep the deck readable even if one slide's XML is bad
    }
  }
  const notices =
    failedSlides > 0
      ? [`${failedSlides} slide${failedSlides === 1 ? "" : "s"} could not be parsed and ${failedSlides === 1 ? "was" : "were"} skipped.`]
      : [];
  return { blocks, text: flatten(blocks), kind: "pptx", notices };
}

function slideNum(name: string): number {
  return Number(name.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
}

const HTML_SKIP = new Set(["script", "style", "head", "svg", "math", "nav", "template", "noscript"]);
const HTML_BLOCK = new Set([
  "p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "div", "section",
  "article", "aside", "header", "footer", "main", "ul", "ol", "dl", "dt", "dd",
  "table", "thead", "tbody", "tr", "td", "th", "figure", "figcaption", "pre",
  "body", "html", "br", "hr",
]);

const tagOf = (el: Element) => el.localName.toLowerCase();

function hasBlockDescendant(el: Element): boolean {
  for (const d of Array.from(el.querySelectorAll("*"))) {
    if (HTML_BLOCK.has(tagOf(d))) return true;
  }
  return false;
}

/** Flatten an HTML/XHTML subtree into reading blocks. Every text node is emitted once. */
export function htmlBlocks(root: Element): Block[] {
  const blocks: Block[] = [];
  const inlineText = (el: Element): string => {
    if (HTML_SKIP.has(tagOf(el))) return "";
    return Array.from(el.childNodes).map((node) =>
      node.nodeType === 3 ? node.textContent ?? "" : node.nodeType === 1 ? inlineText(node as Element) : "",
    ).join("");
  };
  const push = (text: string, tag: string) => {
    const t = text.replace(/\s+/g, " ").trim();
    if (t) blocks.push({ kind: /^h[1-6]$/.test(tag) ? "heading" : "text", text: t });
  };
  const walk = (el: Element) => {
    const tag = tagOf(el);
    if (HTML_SKIP.has(tag)) return;
    if (!hasBlockDescendant(el)) {
      push(inlineText(el), tag);
      return;
    }
    let inline = "";
    const flush = () => {
      push(inline, tag);
      inline = "";
    };
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 3) {
        inline += node.textContent ?? "";
      } else if (node.nodeType === 1) {
        const child = node as Element;
        const ctag = tagOf(child);
        if (HTML_SKIP.has(ctag)) continue;
        if (HTML_BLOCK.has(ctag) || hasBlockDescendant(child)) {
          flush();
          walk(child);
        } else {
          inline += inlineText(child);
        }
      }
    }
    flush();
  };
  walk(root);
  return blocks;
}

// ---------- EPUB ----------
async function extractEpub(file: File): Promise<ExtractResult> {
  // epubjs types are loose; treat the module as dynamic.
  const mod = (await import("epubjs")) as unknown as { default: (input: ArrayBuffer) => EpubBook };
  const book = mod.default(await file.arrayBuffer());
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      book.ready,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("This EPUB could not be opened. It may be damaged or DRM-protected.")), 30000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  const blocks: Block[] = [];
  let skipped = 0;
  for (const item of book.spine.spineItems) {
    try {
      const loaded = await item.load(book.load.bind(book));
      const root: Element | null =
        "body" in loaded && loaded.body
          ? loaded.body
          : ((loaded as Element).querySelector?.("body") ?? (loaded as Element));
      if (root) blocks.push(...htmlBlocks(root));
    } catch {
      skipped++; // skip an unreadable section rather than fail the whole book
    } finally {
      item.unload?.();
    }
  }
  try { book.destroy?.(); } catch { /* extraction already complete */ }
  const notices =
    skipped > 0
      ? [`${skipped} book section${skipped === 1 ? "" : "s"} could not be read and ${skipped === 1 ? "was" : "were"} skipped.`]
      : [];
  return { blocks, text: flatten(blocks), kind: "epub", notices };
}

type EpubBook = {
  ready: Promise<unknown>;
  load: (path: string) => unknown;
  spine: { spineItems: EpubItem[] };
  destroy?: () => void;
};
type EpubItem = {
  load: (fn: (path: string) => unknown) => Promise<Document | Element>;
  unload?: () => void;
};

function flatten(blocks: Block[]): string {
  return blocks.map((b) => b.text).join("\n\n");
}

// ---------- Markdown: use the real token structure ----------
export async function markdownBlocks(md: string, opts: { indentedCodeAsText: boolean }): Promise<Block[]> {
  const { marked } = await import("marked");
  const tokens = marked.lexer(md);
  const blocks: Block[] = [];
  const walk = (toks: Token[]) => {
    for (const t of toks) {
      switch (t.type) {
        case "heading":
          blocks.push({ kind: "heading", text: cleanInline(t.text) });
          break;
        case "paragraph":
          blocks.push({ kind: "text", text: cleanInline(t.text) });
          break;
        case "text":
          if ("text" in t && t.text) blocks.push({ kind: "text", text: cleanInline(t.text) });
          break;
        case "code":
          if (opts.indentedCodeAsText && t.codeBlockStyle === "indented") blocks.push(...plainBlocks(cleanText(t.text)));
          else blocks.push({ kind: "code", text: t.text });
          break;
        case "table":
          blocks.push({ kind: "table", text: t.raw });
          break;
        case "blockquote":
          if ("tokens" in t && t.tokens) walk(t.tokens);
          break;
        case "list":
          for (const item of t.items) {
            walk(item.tokens);
          }
          break;
        case "html": {
          const text = cleanInline(t.text.replace(/<[^>]+>/g, " "));
          if (text) blocks.push({ kind: "text", text });
          break;
        }
        case "space":
        case "hr":
        case "def":
          break;
        default:
          if ("text" in t && typeof t.text === "string" && t.text.trim()) {
            blocks.push({ kind: "text", text: cleanInline(t.text) });
          }
          break;
      }
    }
  };
  walk(tokens);
  return blocks;
}

export function cleanInline(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1") // images -> alt text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links -> label
    .replace(/`([^`]+)`/g, "$1") // inline code
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2") // strong
    .replace(/(^|[\s(["'])([*_])(?=\S)(.+?)(?<=\S)\2(?=[\s)\].,;:!?"']|$)/g, "$1$3") // emphasis
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "$1") // strikethrough
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- Plain text / PDF-derived text: heuristic headings ----------
const BULLET_RE = /^(?:[-*+•·▪◦‣]|\d+[.)]|[a-z][.)]|\([a-z0-9]+\))\s/i;

/** A short line that could be a heading, judged on its own. */
function headingCandidate(line: string): boolean {
  if (line.length > 64 || /[.!?,;:]$/.test(line)) return false;
  if (!/[A-Za-z]/.test(line)) return false;
  const words = line.split(/\s+/);
  if (words.length > 10) return false;
  if (/^\d+(\.\d+)*\s+[A-Z]/.test(line)) return true; // "1.2 Access Control"
  if (BULLET_RE.test(line)) return false;
  if (line === line.toUpperCase()) return true; // ALL CAPS
  if (words.length > 8 || !/^[A-Z0-9"“(]/.test(line)) return false;
  // Title Case: most significant words capitalized.
  const big = words.filter((w) => w.replace(/[^A-Za-z]/g, "").length > 3);
  if (big.length === 0) return words.length <= 3;
  const capped = big.filter((w) => /^[^A-Za-z]*[A-Z]/.test(w)).length;
  return capped / big.length >= 0.6;
}

export function plainBlocks(text: string): Block[] {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const cand = lines.map(headingCandidate);
  return lines.map((line, i) => {
    // A heading introduces body text. A candidate inside a run of other
    // short candidates is a list, not a heading. Numbered and ALL CAPS
    // headings are exempt from the run rule.
    const strong = /^\d+(\.\d+)*\s+[A-Z]/.test(line) || line === line.toUpperCase();
    const inRun = (cand[i - 1] ?? false) || (cand[i + 1] ?? false);
    const hasBodyAfter = i + 1 < lines.length;
    const heading = cand[i] && hasBodyAfter && (strong || !inRun);
    return { kind: heading ? "heading" : "text", text: line };
  });
}

// ---------- PDF ----------
async function extractPdf(file: File): Promise<ExtractResult> {
  const pdfjsLib = await loadPdfjs();
  const data = await file.arrayBuffer();
  // isEvalSupported: false keeps pdf.js from compiling font programs with
  // new Function(); text extraction never needs it and CSP forbids eval.
  const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
  const pageTexts: string[] = [];

  // One bad page must not lose the rest of the document: extract per page,
  // count what couldn't be read, and surface it so missing content is visible
  // instead of silent.
  let emptyPages = 0;
  let failedPages = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    try {
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = content.items
        .filter((i): i is TextItem => "str" in i && i.str.trim().length > 0)
        .map((i) => ({
          x: i.transform[4],
          y: i.transform[5],
          w: i.width,
          h: i.height || Math.abs(i.transform[3]) || 10,
          str: i.str,
        }));
      if (items.length === 0) {
        emptyPages++;
        pageTexts.push("");
        continue;
      }
      pageTexts.push(readColumns(items, viewport.width));
    } catch {
      failedPages++;
      pageTexts.push("");
    }
  }

  const joined = pageTexts.join("\n\n");
  const cleaned = cleanText(stripPdfNoise(joined));
  const likelyScanned = cleaned.replace(/\s/g, "").length < 20 && doc.numPages > 0;
  const notices: string[] = [];
  if (!likelyScanned && emptyPages > 0)
    notices.push(
      `${emptyPages} of ${doc.numPages} page${doc.numPages === 1 ? "" : "s"} had no selectable text (likely images or scans), so that content is not in the reader.`,
    );
  if (failedPages > 0)
    notices.push(
      `${failedPages} page${failedPages === 1 ? "" : "s"} could not be parsed and ${failedPages === 1 ? "was" : "were"} skipped.`,
    );
  return {
    blocks: plainBlocks(cleaned),
    text: cleaned,
    kind: "pdf",
    likelyScanned,
    notices,
  };
}

export type PdfItem = { x: number; y: number; w: number; h: number; str: string };

/**
 * Detect a two-column layout and read left column fully before the right.
 * Falls back to single-column when there's no clear vertical gutter.
 */
function readColumns(items: PdfItem[], pageWidth: number): string {
  const center = pageWidth / 2;
  const margin = pageWidth * 0.04;
  let left = 0;
  let right = 0;
  let span = 0;
  for (const it of items) {
    const start = it.x;
    const end = it.x + it.w;
    if (end < center + margin && start < center - margin) left++;
    else if (start > center - margin && end > center + margin && start >= center - margin)
      right++;
    if (start < center - margin && end > center + margin) span++;
  }
  const twoCol =
    span < items.length * 0.08 &&
    left > items.length * 0.2 &&
    right > items.length * 0.2;

  if (!twoCol) return linesToText(items);

  const leftItems = items.filter((it) => it.x + it.w / 2 < center);
  const rightItems = items.filter((it) => it.x + it.w / 2 >= center);
  return `${linesToText(leftItems)}\n${linesToText(rightItems)}`;
}

function joinLineParts(parts: PdfItem[]): string {
  const sorted = [...parts].sort((a, b) => a.x - b.x);
  let out = "";
  let prev: PdfItem | null = null;
  for (const p of sorted) {
    if (prev) {
      const gap = p.x - (prev.x + prev.w);
      const h = Math.max(prev.h, p.h) || 10;
      // A visible gap between runs is a word space unless one already exists.
      if (gap > h * 0.15 && !/\s$/.test(out) && !/^\s/.test(p.str)) out += " ";
    }
    out += p.str;
    prev = p;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Group items into visual lines by y, order top-to-bottom, left-to-right. */
export function linesToText(items: PdfItem[]): string {
  const lines: { y: number; parts: PdfItem[] }[] = [];
  for (const it of items) {
    const line = lines.find((l) => Math.abs(l.y - it.y) < 3);
    if (line) line.parts.push(it);
    else lines.push({ y: it.y, parts: [it] });
  }
  lines.sort((a, b) => b.y - a.y);
  return lines
    .map((l) => joinLineParts(l.parts))
    .filter(Boolean)
    .join("\n");
}

/** Remove page numbers and obvious running headers/footers. */
function stripPdfNoise(text: string): string {
  return text
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      if (!t) return true;
      if (/^(page\s+)?\d{1,4}(\s*[/of]{1,2}\s*\d{1,4})?$/i.test(t)) return false;
      return true;
    })
    .join("\n");
}

/**
 * Normalize whitespace, rejoin hyphenated line breaks, and join wrapped lines
 * while preserving paragraph breaks.
 */
export function cleanText(raw: string): string {
  let t = raw.replace(/\r\n?/g, "\n");
  t = t.replace(/(\w)-\n(\w)/g, "$1$2"); // dehyphenate line breaks
  t = t.replace(/\n{3,}/g, "\n\n"); // collapse to paragraph breaks
  t = t.replace(/([^\n.!?:;])\n(?!\n)(\S)/g, "$1 $2"); // join wrapped lines
  t = t.replace(/[ \t]{2,}/g, " ");
  return t.trim();
}
