/**
 * Persistent local storage (IndexedDB) shared by every window of the editor:
 *  - "media": imported files that have no disk path (Android, browser, drag & drop, narrations),
 *    so the timeline still plays after the app is closed and reopened;
 *  - "projects": the project library (open, duplicate, delete).
 *
 * localStorage is limited to ~5 MB and was silently dropping autosaves of large projects;
 * IndexedDB stores blobs on disk and scales to gigabytes.
 */
import type { ProjectData } from '../types/editor';

const DB_NAME = 'gcp-video-editor';
const DB_VERSION = 2;
const MEDIA_STORE = 'media';
const PROJECT_STORE = 'projects';
const RECOVERY_STORE = 'recovery';

export interface ProjectRecovery {
  project: ProjectData;
  filePath: string | null;
}

export interface StoredMedia {
  id: string;
  blob: Blob;
  name: string;
  type: string;
  size: number;
  savedAt: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  aspectRatio: string;
  durationSec: number;
  clipCount: number;
  thumbnail?: string;
}

interface StoredProject {
  id: string;
  updatedAt: number;
  project: ProjectData;
  summary: ProjectSummary;
  filePath?: string | null;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (!hasIndexedDb()) return Promise.reject(new Error('IndexedDB indisponível'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(RECOVERY_STORE)) {
        db.createObjectStore(RECOVERY_STORE);
      }
      if (!db.objectStoreNames.contains(PROJECT_STORE)) {
        const store = db.createObjectStore(PROJECT_STORE, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Falha ao abrir IndexedDB'));
    };
  });
  return dbPromise;
}

function run<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result: T | undefined;
        const req = fn(store);
        if (req) {
          req.onsuccess = () => {
            result = req.result;
          };
        }
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error ?? new Error('Falha no IndexedDB'));
        tx.onabort = () => reject(tx.error ?? new Error('Transação IndexedDB abortada'));
      }),
  );
}

export async function saveProjectRecovery(recovery: ProjectRecovery): Promise<void> {
  await run(RECOVERY_STORE, 'readwrite', (store) => store.put(recovery, recovery.project.id));
}

export async function loadProjectRecovery(): Promise<ProjectRecovery | null> {
  const drafts = await run<ProjectRecovery[]>(RECOVERY_STORE, 'readonly', (store) => store.getAll());
  return drafts?.sort((a, b) => b.project.updatedAt - a.project.updatedAt)[0] ?? null;
}

export async function clearProjectRecovery(projectId: string): Promise<void> {
  await run(RECOVERY_STORE, 'readwrite', (store) => store.delete(projectId));
}

/* ------------------------------------------------------------------ media */

export async function saveMediaBlob(id: string, blob: Blob, name = ''): Promise<boolean> {
  try {
    await run(MEDIA_STORE, 'readwrite', (s) =>
      s.put({
        id,
        blob,
        name,
        type: blob.type,
        size: blob.size,
        savedAt: Date.now(),
      } satisfies StoredMedia),
    );
    return true;
  } catch {
    return false;
  }
}

export async function loadMediaBlob(id: string): Promise<Blob | null> {
  try {
    const rec = await run<StoredMedia>(MEDIA_STORE, 'readonly', (s) => s.get(id));
    return rec?.blob ?? null;
  } catch {
    return null;
  }
}

export async function deleteMediaBlobs(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    await run(MEDIA_STORE, 'readwrite', (s) => {
      for (const id of ids) s.delete(id);
    });
  } catch {
    /* ignore */
  }
}

/* --------------------------------------------------------------- projects */

export function summarizeProject(project: ProjectData): ProjectSummary {
  const durationSec = project.clips.reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
  const firstVisual = project.clips
    .filter((c) => c.kind === 'video' || c.kind === 'image')
    .sort((a, b) => a.start - b.start)[0];
  const asset = firstVisual?.assetId
    ? project.assets.find((a) => a.id === firstVisual.assetId)
    : project.assets.find((a) => a.thumbnail);
  const thumb = asset?.thumbnail;
  return {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt || Date.now(),
    aspectRatio: project.aspectRatio,
    durationSec: Number(durationSec.toFixed(2)),
    clipCount: project.clips.length,
    // Keep the library list light: only reasonably small thumbnails are stored in the summary.
    thumbnail: thumb && thumb.length < 600_000 ? thumb : undefined,
  };
}

export async function saveProjectToLibrary(project: ProjectData, filePath?: string | null): Promise<boolean> {
  try {
    const rec: StoredProject = {
      id: project.id,
      updatedAt: project.updatedAt || Date.now(),
      project,
      summary: summarizeProject(project),
      filePath,
    };
    await run(PROJECT_STORE, 'readwrite', (s) => s.put(rec));
    return true;
  } catch {
    return false;
  }
}

export async function loadProjectEntry(id: string): Promise<ProjectRecovery | null> {
  try {
    const record = await run<StoredProject>(PROJECT_STORE, 'readonly', (s) => s.get(id));
    return record ? { project: record.project, filePath: record.filePath ?? null } : null;
  } catch {
    return null;
  }
}

export async function loadProjectFromLibrary(id: string): Promise<ProjectData | null> {
  return (await loadProjectEntry(id))?.project ?? null;
}

export async function listLibraryProjects(): Promise<ProjectSummary[]> {
  try {
    const all = await run<StoredProject[]>(PROJECT_STORE, 'readonly', (s) => s.getAll());
    return (all ?? [])
      .map((r) => r.summary)
      .filter(Boolean)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

/** Removes a project and every stored media file that no other project references. */
export async function deleteLibraryProject(id: string): Promise<boolean> {
  try {
    const all = (await run<StoredProject[]>(PROJECT_STORE, 'readonly', (s) => s.getAll())) ?? [];
    const target = all.find((r) => r.id === id);
    await run(PROJECT_STORE, 'readwrite', (s) => s.delete(id));
    if (target) {
      const stillUsed = new Set<string>();
      for (const rec of all) {
        if (rec.id === id) continue;
        for (const a of rec.project.assets) stillUsed.add(a.id);
      }
      const drafts = await run<ProjectRecovery[]>(RECOVERY_STORE, 'readonly', (store) => store.getAll());
      for (const draft of drafts ?? []) {
        for (const asset of draft.project.assets) stillUsed.add(asset.id);
      }
      const orphaned = target.project.assets.map((a) => a.id).filter((aid) => !stillUsed.has(aid));
      await deleteMediaBlobs(orphaned);
    }
    return true;
  } catch {
    return false;
  }
}
