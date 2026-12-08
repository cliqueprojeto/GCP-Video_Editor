/**
 * Turns the media references saved in a project into URLs that work *now*.
 *
 * Saved projects may hold `blob:` URLs from a previous session (they die when the app
 * closes — this was the cause of the black preview after reopening a project), or
 * asset-protocol URLs created on another OS. Every source is rebuilt from, in order:
 * the 720p/compatibility proxy, the original disk path, the IndexedDB media vault, or
 * (for generated sound effects) the synthesizer.
 */
import type { MediaAsset, ProjectData } from '../types/editor';
import { loadMediaBlob, saveMediaBlob } from './localDb';
import { isAndroid, isTauri } from './platform';

const sessionUrls = new Map<string, string>();
let convertFileSrcFn: ((p: string) => string) | null = null;

async function getConvertFileSrc(): Promise<((p: string) => string) | null> {
  if (convertFileSrcFn) return convertFileSrcFn;
  if (!isTauri()) return null;
  try {
    const core = await import('@tauri-apps/api/core');
    convertFileSrcFn = core.convertFileSrc;
    return convertFileSrcFn;
  } catch {
    return null;
  }
}

/** URL for a file on disk inside the app (asset protocol), or null outside Tauri. */
export async function diskPathToUrl(path: string): Promise<string | null> {
  if (isTauri() && !isAndroid() && /Linux/i.test(navigator.userAgent)) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const url = await invoke<string>('linux_media_url', { path });
      if (url) return url;
    } catch {
      // Fall through to convertFileSrc so symlinked/mounted volumes still load cleanly
    }
  }
  const fn = await getConvertFileSrc();
  return fn ? fn(path) : null;
}

/** Stores the original bytes of an imported file so the asset survives app restarts. */
export async function persistAssetBlob(assetId: string, source: Blob | string, name = ''): Promise<void> {
  try {
    const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
    if (blob.size > 0) await saveMediaBlob(assetId, blob, name);
  } catch {
    /* best effort: the asset still works during this session */
  }
}

async function resolveOne(asset: MediaAsset): Promise<MediaAsset> {
  const cached = sessionUrls.get(asset.id);
  if (cached) return { ...asset, src: cached, missing: false };

  for (const diskPath of [asset.proxyPath, asset.localPath]) {
    if (!diskPath) continue;
    const url = await diskPathToUrl(diskPath);
    if (url) {
      sessionUrls.set(asset.id, url);
      return { ...asset, src: url, missing: false };
    }
  }

  if (asset.src.startsWith('data:')) return { ...asset, missing: false };

  const stored = await loadMediaBlob(asset.id);
  if (stored) {
    const url = URL.createObjectURL(stored);
    sessionUrls.set(asset.id, url);
    return { ...asset, src: url, missing: false };
  }

  if (asset.sfxId) {
    try {
      const { renderSfxToBlobUrl } = await import('./audioEngine');
      const rendered = await renderSfxToBlobUrl(asset.sfxId);
      sessionUrls.set(asset.id, rendered.url);
      return { ...asset, src: rendered.url, missing: false };
    } catch {
      /* fall through */
    }
  }

  // http(s) sources and blob URLs created in this very session are still valid.
  if (!asset.localPath && /^https?:/i.test(asset.src)) return { ...asset, missing: false };
  if (asset.src.startsWith('blob:')) {
    const alive = await isBlobUrlAlive(asset.src);
    if (alive) {
      sessionUrls.set(asset.id, asset.src);
      return { ...asset, missing: false };
    }
  }
  return { ...asset, missing: true };
}

async function isBlobUrlAlive(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'GET' });
    // Do not download the whole file: just confirm it exists.
    void res.body?.cancel().catch(() => {});
    return res.ok;
  } catch {
    return false;
  }
}

/** Remembers a URL created in this session (import, proxy) so it is reused, not rebuilt. */
export function rememberSessionUrl(assetId: string, url: string): void {
  sessionUrls.set(assetId, url);
}

export function forgetSessionUrl(assetId: string): void {
  sessionUrls.delete(assetId);
}

/** Returns a copy of the project with every asset source valid for the current session. */
export async function resolveProjectMedia(project: ProjectData): Promise<{
  project: ProjectData;
  changed: boolean;
  missing: MediaAsset[];
}> {
  const resolved = await Promise.all(project.assets.map((a) => resolveOne(a)));
  const changed = resolved.some(
    (a, i) => a.src !== project.assets[i].src || Boolean(a.missing) !== Boolean(project.assets[i].missing),
  );
  return {
    project: changed ? { ...project, assets: resolved } : project,
    changed,
    missing: resolved.filter((a) => a.missing),
  };
}
