import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Segment } from "../../lib/segment";
import type { Bookmark } from "../../lib/store";
import { formatClock, snippet, type SearchHit, type SectionStat } from "../../lib/navigator";
import { Segmented } from "../ui/Segmented";
import { Icon } from "../ui/Icon";

export type NavTab = "outline" | "search" | "bookmarks";

/**
 * The Navigator: the document map, made into a tool. Header with overall
 * progress and the two jumps people actually want ("where I am", "next part
 * I haven't heard"); then Outline (sections with time and progress, expandable
 * sentence tiles), Search (text to audio position), and Bookmarks.
 */
export function Navigator({
  segments,
  stats,
  current,
  elapsedSec,
  totalSec,
  speed,
  estimated,
  bookmarks,
  hits,
  query,
  onQuery,
  tab,
  onTab,
  includeCode,
  searchFocusKey,
  onJump,
  onAddBookmark,
  onRemoveBookmark,
  onClose,
}: {
  segments: Segment[];
  stats: SectionStat[];
  current: number;
  elapsedSec: number;
  totalSec: number;
  speed: number;
  estimated: boolean;
  bookmarks: Bookmark[];
  hits: SearchHit[];
  query: string;
  onQuery: (q: string) => void;
  tab: NavTab;
  onTab: (t: NavTab) => void;
  includeCode: boolean;
  /** Changes when "/" is pressed, to focus the search box. */
  searchFocusKey: number;
  onJump: (i: number) => void;
  onAddBookmark: () => void;
  onRemoveBookmark: (id?: number) => void;
  onClose: () => void;
}) {
  const pct = totalSec > 0 ? Math.min(1, elapsedSec / totalSec) : 0;
  const nextUnheard = stats.find((s) => s.state === "next");
  const hitSet = useMemo(() => new Set(hits.map((h) => h.index)), [hits]);
  const bmSet = useMemo(() => new Set(bookmarks.map((b) => b.index)), [bookmarks]);
  const cur = Math.max(0, current);

  return (
    <nav aria-label="Navigator" className="pv-nav">
      <div className="pv-nav-head">
        <span className="pv-ring" style={{ ["--p" as string]: pct }} aria-hidden>
          <span>{Math.round(pct * 100)}%</span>
        </span>
        <div className="min-w-0 flex-1">
          <span className="pv-eyebrow">Navigator</span>
          <p className="m-0 mt-1 text-sm text-text">
            <b className="font-semibold">{formatClock(elapsedSec / speed)}</b> listened
            <span className="text-muted">
              {" "}
              · {estimated ? "~" : ""}
              {formatClock(Math.max(0, totalSec - elapsedSec) / speed)} left
            </span>
          </p>
          <p className="pv-micro m-0 mt-0.5 text-dim">
            Sentence {current >= 0 ? (current + 1).toLocaleString() : "0"} of {segments.length.toLocaleString()}
          </p>
        </div>
        <button className="pv-icon-btn" onClick={onClose} aria-label="Close navigator" title="Close ( N )">
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="flex flex-wrap gap-2 px-4 pb-3">
        <button className="pv-ghost pv-sm" onClick={() => onJump(cur)} disabled={current < 0} title="Scroll the reader to the current sentence">
          <Icon name="target" size={15} /> Jump to now
        </button>
        <button
          className="pv-ghost pv-sm"
          onClick={() => nextUnheard && onJump(nextUnheard.startIndex)}
          disabled={!nextUnheard}
          title={nextUnheard ? `Play "${nextUnheard.title}"` : "Everything has been heard"}
        >
          <Icon name="skip" size={15} /> Next unheard
        </button>
      </div>
      <div className="px-4 pb-3">
        <Segmented<NavTab>
          label="Navigator view"
          value={tab}
          onChange={onTab}
          className="w-full [&>button]:flex-1"
          options={[
            { value: "outline", label: "Outline" },
            { value: "search", label: hits.length ? `Search · ${hits.length}` : "Search" },
            { value: "bookmarks", label: bookmarks.length ? `Bookmarks · ${bookmarks.length}` : "Bookmarks" },
          ]}
        />
      </div>
      <div className="pv-nav-body pv-scroll">
        {tab === "outline" && (
          <Outline
            segments={segments}
            stats={stats}
            current={current}
            speed={speed}
            hitSet={hitSet}
            bmSet={bmSet}
            includeCode={includeCode}
            onJump={onJump}
          />
        )}
        {tab === "search" && (
          <SearchTab segments={segments} stats={stats} hits={hits} query={query} onQuery={onQuery} focusKey={searchFocusKey} onJump={onJump} />
        )}
        {tab === "bookmarks" && (
          <Bookmarks
            bookmarks={bookmarks}
            total={segments.length}
            stats={stats}
            current={current}
            onJump={onJump}
            onAdd={onAddBookmark}
            onRemove={onRemoveBookmark}
          />
        )}
      </div>
    </nav>
  );
}

function sectionOf(stats: SectionStat[], i: number): SectionStat | undefined {
  let s: SectionStat | undefined = stats[0];
  for (const x of stats) if (x.startIndex <= i) s = x;
  return s;
}

/* ---------------- Outline ---------------- */

function Outline({
  segments,
  stats,
  current,
  speed,
  hitSet,
  bmSet,
  includeCode,
  onJump,
}: {
  segments: Segment[];
  stats: SectionStat[];
  current: number;
  speed: number;
  hitSet: Set<number>;
  bmSet: Set<number>;
  includeCode: boolean;
  onJump: (i: number) => void;
}) {
  const nowIdx = stats.findIndex((s) => s.state === "now");
  const [open, setOpen] = useState<Set<number>>(() => new Set(nowIdx >= 0 ? [nowIdx] : [0]));
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // The current section opens itself and scrolls into view as playback moves.
  useEffect(() => {
    if (nowIdx < 0) return;
    setOpen((o) => (o.has(nowIdx) ? o : new Set(o).add(nowIdx)));
    rowRefs.current[nowIdx]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [nowIdx]);
  const [tip, setTip] = useState<{ i: number; x: number; y: number } | null>(null);

  const onRowKey = (e: React.KeyboardEvent, i: number) => {
    const go = (j: number) => {
      e.preventDefault();
      rowRefs.current[Math.max(0, Math.min(stats.length - 1, j))]?.focus();
    };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(stats.length - 1);
    else if (e.key === "ArrowRight") setOpen((o) => new Set(o).add(i));
    else if (e.key === "ArrowLeft")
      setOpen((o) => {
        const n = new Set(o);
        n.delete(i);
        return n;
      });
    else return;
    e.stopPropagation();
  };

  return (
    <ol className="pv-outline" onPointerLeave={() => setTip(null)}>
      {stats.map((s, i) => {
        const isOpen = open.has(i);
        return (
          <li key={s.startIndex} className={`pv-sec is-${s.state}`}>
            <div className="pv-sec-row">
              <button
                className="pv-sec-toggle"
                aria-expanded={isOpen}
                aria-label={isOpen ? `Collapse ${s.title}` : `Expand ${s.title}`}
                tabIndex={-1}
                onClick={() =>
                  setOpen((o) => {
                    const n = new Set(o);
                    if (n.has(i)) n.delete(i);
                    else n.add(i);
                    return n;
                  })
                }
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M6 4l4 4-4 4" />
                </svg>
              </button>
              <button
                ref={(el) => {
                  rowRefs.current[i] = el;
                }}
                className="pv-sec-main"
                onClick={() => onJump(s.startIndex)}
                onKeyDown={(e) => onRowKey(e, i)}
                title={`Play from "${s.title}"`}
              >
                <span className="flex items-center gap-2">
                  <span className="pv-sec-badge">{s.state === "done" ? "heard" : s.state === "now" ? "now" : formatClock(s.seconds / speed)}</span>
                  <span className="pv-sec-title">{s.title}</span>
                </span>
                <span className="pv-sec-bar" aria-hidden>
                  <span style={{ width: `${Math.round(s.heard * 100)}%` }} />
                </span>
              </button>
            </div>
            {isOpen && (
              <Tiles
                segments={segments}
                start={s.startIndex}
                end={s.end}
                cur={current < s.startIndex ? -1 : current >= s.end ? s.end : current}
                hits={hitSet}
                bms={bmSet}
                includeCode={includeCode}
                onJump={onJump}
                onTip={setTip}
              />
            )}
          </li>
        );
      })}
      {tip && segments[tip.i] && (
        <li className="pv-tile-tip" style={{ left: tip.x, top: tip.y }} aria-hidden>
          <span className="pv-micro text-accent">#{tip.i + 1}</span>
          <span className="block">{segments[tip.i].text.slice(0, 140)}{segments[tip.i].text.length > 140 ? "…" : ""}</span>
        </li>
      )}
    </ol>
  );
}

const Tiles = memo(function Tiles({
  segments,
  start,
  end,
  cur,
  hits,
  bms,
  includeCode,
  onJump,
  onTip,
}: {
  segments: Segment[];
  start: number;
  end: number;
  cur: number;
  hits: Set<number>;
  bms: Set<number>;
  includeCode: boolean;
  onJump: (i: number) => void;
  onTip: (t: { i: number; x: number; y: number } | null) => void;
}) {
  const tiles = [];
  for (let i = start; i < end; i++) {
    const seg = segments[i];
    const skipped = seg.kind === "table" || (seg.kind === "code" && !includeCode);
    let cls = "pv-tile ";
    if (i === cur) cls += "pv-tile--now";
    else if (skipped) cls += "pv-tile--skip";
    else if (i < cur) cls += "pv-tile--heard";
    else cls += "pv-tile--todo";
    if (bms.has(i)) cls += " pv-tile--bm";
    if (hits.has(i)) cls += " pv-tile--hit";
    tiles.push(<span key={i} data-i={i} className={cls} />);
  }
  // Mouse/touch only: thousands of tab stops would be hostile; the section
  // rows and the reader itself are the keyboard paths.
  return (
    <div
      aria-hidden
      className="pv-tiles"
      onClick={(e) => {
        const t = (e.target as HTMLElement).dataset.i;
        if (t != null) onJump(Number(t));
      }}
      onPointerOver={(e) => {
        const el = e.target as HTMLElement;
        const t = el.dataset.i;
        if (t == null) return;
        const host = el.closest(".pv-outline")!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        onTip({ i: Number(t), x: Math.min(r.left - host.left, host.width - 230), y: r.bottom - host.top + 6 });
      }}
    >
      {tiles}
    </div>
  );
});

/* ---------------- Search ---------------- */

function SearchTab({
  segments,
  stats,
  hits,
  query,
  onQuery,
  focusKey,
  onJump,
}: {
  segments: Segment[];
  stats: SectionStat[];
  hits: SearchHit[];
  query: string;
  onQuery: (q: string) => void;
  focusKey: number;
  onJump: (i: number) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const [sel, setSel] = useState(0);
  useEffect(() => {
    inputRef.current?.focus();
  }, [focusKey]);
  useEffect(() => setSel(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-k="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  return (
    <div className="px-4 pb-4">
      <label className="pv-search">
        <Icon name="search" size={17} />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setSel((s) => Math.min(hits.length - 1, s + 1));
            else if (e.key === "ArrowUp") setSel((s) => Math.max(0, s - 1));
            else if (e.key === "Enter" && hits[sel]) onJump(hits[sel].index);
            else if (e.key === "Escape" && query) onQuery("");
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
          placeholder="Find words in the document"
          aria-label="Search the document"
          aria-controls="pv-hits"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-dim"
        />
      </label>
      <p className="pv-micro mb-2 mt-2 text-dim" aria-live="polite">
        {query.trim().length < 2
          ? "Type at least 2 letters · ↑ ↓ then Enter to play"
          : hits.length === 0
            ? "No matches"
            : `${hits.length}${hits.length >= 300 ? "+" : ""} match${hits.length === 1 ? "" : "es"} · Enter plays the selected one`}
      </p>
      <ol id="pv-hits" ref={listRef} className="flex flex-col gap-1.5">
        {hits.map((h, k) => {
          const [a, m, b] = snippet(segments[h.index].text, h.start, h.end);
          return (
            <li key={h.index}>
              <button
                data-k={k}
                className={`pv-hit${k === sel ? " is-sel" : ""}`}
                onClick={() => onJump(h.index)}
                onMouseEnter={() => setSel(k)}
              >
                <span className="pv-micro flex justify-between gap-2 text-dim">
                  <span className="truncate">{sectionOf(stats, h.index)?.title}</span>
                  <span className="text-accent">#{h.index + 1}</span>
                </span>
                <span className="mt-1 block text-sm text-text/90">
                  {a}
                  <mark className="pv-mark-hit">{m}</mark>
                  {b}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ---------------- Bookmarks ---------------- */

function Bookmarks({
  bookmarks,
  total,
  stats,
  current,
  onJump,
  onAdd,
  onRemove,
}: {
  bookmarks: Bookmark[];
  total: number;
  stats: SectionStat[];
  current: number;
  onJump: (i: number) => void;
  onAdd: () => void;
  onRemove: (id?: number) => void;
}) {
  const sorted = [...bookmarks].sort((a, b) => a.index - b.index);
  return (
    <div className="px-4 pb-4">
      <button className="pv-btn pv-sm mb-3 w-full" onClick={onAdd} disabled={current < 0} title="Bookmark the current sentence ( B )">
        <Icon name="bookmark" size={16} /> Bookmark this sentence
      </button>
      {sorted.length === 0 ? (
        <p className="text-sm text-muted">No bookmarks yet. Press B while listening to drop one here.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {sorted.map((bm) => (
            <li key={bm.id ?? bm.index} className="pv-bm">
              <button className="min-w-0 flex-1 text-left" onClick={() => onJump(bm.index)} title={bm.label}>
                <span className="pv-micro flex justify-between gap-2 text-dim">
                  <span className="truncate">{sectionOf(stats, bm.index)?.title}</span>
                  <span className="text-amber">#{bm.index + 1}</span>
                </span>
                <span className="mt-1 block truncate text-sm">{bm.label}</span>
                <span className="pv-bm-rail" aria-hidden>
                  <span style={{ left: `${(bm.index / Math.max(1, total - 1)) * 100}%` }} />
                </span>
              </button>
              <button className="pv-icon-btn h-8 w-8 hover:!text-danger" onClick={() => onRemove(bm.id)} aria-label={`Remove bookmark at sentence ${bm.index + 1}`}>
                <Icon name="x" size={15} />
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
