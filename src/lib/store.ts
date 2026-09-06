import { openDB, type DBSchema, type IDBPDatabase } from "idb";

// Schema is versioned from day one so future features can migrate without
// corrupting existing users' saved state. Bump DB_VERSION + add an upgrade
// branch; never mutate an existing store's shape in place.
const DB_NAME = "psyonvox";
const DB_VERSION = 2;

export type FileMeta = {
  fileId: string; // name + size + content hash — survives renames sensibly
  name: string;
  size: number;
  hash: string;
  sentenceCount: number;
  lastIndex: number;
  updatedAt: number;
};

export type Bookmark = {
  id?: number;
  fileId: string;
  index: number;
  label: string;
  createdAt: number;
};

interface PsyonVoxDB extends DBSchema {
  files: { key: string; value: FileMeta };
  bookmarks: {
    key: number;
    value: Bookmark;
    indexes: { byFile: string };
  };
  settings: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<PsyonVoxDB>> | null = null;

function db() {
  if (!dbPromise) {
    dbPromise = openDB<PsyonVoxDB>(DB_NAME, DB_VERSION, {
      upgrade(database, oldVersion) {
        if (oldVersion < 1) {
          database.createObjectStore("files", { keyPath: "fileId" });
          const bm = database.createObjectStore("bookmarks", {
            keyPath: "id",
            autoIncrement: true,
          });
          bm.createIndex("byFile", "fileId");
        }
        if (oldVersion < 2) {
          database.createObjectStore("settings"); // key/value: pronunciations, toggles
        }
      },
    });
  }
  return dbPromise;
}

async function sha12(buf: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buf as ArrayBuffer);
  return [...new Uint8Array(digest)]
    .slice(0, 6)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Stable id from name + size + SHA-256 content hash (first 12 hex chars). */
export async function fileIdentity(
  file: File,
): Promise<{ fileId: string; hash: string }> {
  const hash = await sha12(await file.arrayBuffer());
  return { fileId: `${file.name}:${file.size}:${hash}`, hash };
}

/**
 * Identity for pasted text: same shape as fileIdentity so resume, recents and
 * bookmarks work identically. The same pasted content always maps to the same
 * id regardless of the derived display name.
 */
export async function textIdentity(
  text: string,
): Promise<{ fileId: string; hash: string }> {
  const bytes = new TextEncoder().encode(text);
  const hash = await sha12(bytes);
  return { fileId: `pasted:${bytes.length}:${hash}`, hash };
}

export async function getProgress(fileId: string): Promise<FileMeta | undefined> {
  return (await db()).get("files", fileId);
}

export async function saveProgress(meta: FileMeta): Promise<void> {
  await (await db()).put("files", { ...meta, updatedAt: Date.now() });
}

export async function recentFiles(limit = 8): Promise<FileMeta[]> {
  const all = await (await db()).getAll("files");
  return all.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
}

export async function listBookmarks(fileId: string): Promise<Bookmark[]> {
  const all = await (await db()).getAllFromIndex("bookmarks", "byFile", fileId);
  return all.sort((a, b) => a.index - b.index);
}

export async function addBookmark(bm: Bookmark): Promise<void> {
  await (await db()).add("bookmarks", bm);
}

export async function removeBookmark(id: number): Promise<void> {
  await (await db()).delete("bookmarks", id);
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const v = await (await db()).get("settings", key);
  return v === undefined ? fallback : (v as T);
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await (await db()).put("settings", value, key);
}

// ---- Privacy / storage controls ----

/** Forget one entry in the recent-files list (its bookmarks go with it). */
export async function removeRecent(fileId: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(["files", "bookmarks"], "readwrite");
  await tx.objectStore("files").delete(fileId);
  const bmStore = tx.objectStore("bookmarks");
  for (const bm of await bmStore.index("byFile").getAll(fileId)) {
    if (bm.id != null) await bmStore.delete(bm.id);
  }
  await tx.done;
}

/** Wipe everything this app saved: progress, bookmarks, and settings. */
export async function clearAllData(): Promise<void> {
  const d = await db();
  const tx = d.transaction(["files", "bookmarks", "settings"], "readwrite");
  await Promise.all([
    tx.objectStore("files").clear(),
    tx.objectStore("bookmarks").clear(),
    tx.objectStore("settings").clear(),
  ]);
  await tx.done;
}

/** Cache API bucket transformers.js uses for the downloaded voice model. */
const MODEL_CACHE = "transformers-cache";

/** Delete the cached voice model so the next load re-downloads it. */
export async function clearModelCache(): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  return caches.delete(MODEL_CACHE);
}

export type StorageInfo = { usage: number; quota: number; persisted: boolean };

/** Bytes used / available for this origin, and whether it's evict-protected. */
export async function storageInfo(): Promise<StorageInfo | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  try {
    const [est, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted?.() ?? Promise.resolve(false),
    ]);
    return { usage: est.usage ?? 0, quota: est.quota ?? 0, persisted };
  } catch {
    return null;
  }
}

/**
 * Ask the browser not to evict this origin's storage under pressure. The
 * voice model is a large one-time download; losing it to eviction means
 * downloading it again. Browsers may deny silently; that is fine.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
