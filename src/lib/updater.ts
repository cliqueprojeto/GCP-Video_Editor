import { APP_VERSION } from './version';
import {
  getGcpNative,
  getPlatformInfo,
  isAndroid,
  isTauri,
  netFetch,
  openUrl,
  type PlatformInfo,
} from './platform';

export const RELEASES_API_URL =
  'https://api.github.com/repos/cliqueprojeto/GCP-Video_Editor-Releases/releases/latest';
export const RELEASES_PAGE_URL =
  'https://github.com/cliqueprojeto/GCP-Video_Editor-Releases/releases/latest';

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
  content_type?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export interface SelectedUpdateAsset {
  asset: GitHubReleaseAsset | null;
  sha256Asset: GitHubReleaseAsset | null;
  kind: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt?: string;
  platform: PlatformInfo;
  asset: GitHubReleaseAsset | null;
  sha256Asset: GitHubReleaseAsset | null;
  kind: string;
}

export interface UpdateProgress {
  stage: 'downloading' | 'verifying' | 'installing' | 'done';
  received: number;
  total: number;
  percent: number;
}

function parseSemverParts(raw: string): { nums: [number, number, number]; pre: string } {
  const cleaned = raw.trim().replace(/^v/i, '');
  const [core, pre = ''] = cleaned.split('-', 2);
  const segs = core.split('.').map((s) => {
    const n = Number.parseInt(s, 10);
    return Number.isFinite(n) ? n : 0;
  });
  return {
    nums: [segs[0] ?? 0, segs[1] ?? 0, segs[2] ?? 0],
    pre,
  };
}

/**
 * Compares two semantic version strings.
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa.nums[i] > pb.nums[i]) return 1;
    if (pa.nums[i] < pb.nums[i]) return -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}

function findMatchingSha256(
  assets: GitHubReleaseAsset[],
  asset: GitHubReleaseAsset | null,
): GitHubReleaseAsset | null {
  if (!asset) return null;
  const exact = `${asset.name}.sha256`.toLowerCase();
  const byExact = assets.find((a) => a.name.toLowerCase() === exact);
  if (byExact) return byExact;
  const byContains = assets.find(
    (a) =>
      a.name.toLowerCase().endsWith('.sha256') &&
      a.name.toLowerCase().includes(asset.name.toLowerCase()),
  );
  return byContains ?? null;
}

export function selectReleaseAsset(
  assets: GitHubReleaseAsset[],
  platform: PlatformInfo,
): SelectedUpdateAsset {
  const nonSha = assets.filter((a) => !a.name.toLowerCase().endsWith('.sha256'));
  const os = platform.os.toLowerCase();
  const pkg = platform.package.toLowerCase();
  const arch = platform.arch.toLowerCase();

  let kind = pkg || os;
  let asset: GitHubReleaseAsset | null = null;

  if (os === 'android' || pkg === 'android') {
    kind = 'android';
    asset =
      nonSha.find((a) => /android\.apk$/i.test(a.name)) ??
      nonSha.find((a) => a.name.toLowerCase().endsWith('.apk')) ??
      null;
  } else if (os === 'windows' || pkg === 'windows') {
    kind = 'windows';
    asset =
      nonSha.find((a) => /windows-x64-setup\.exe$/i.test(a.name)) ??
      nonSha.find((a) => a.name.toLowerCase().endsWith('.exe')) ??
      null;
  } else if (os === 'macos' || pkg === 'macos') {
    kind = 'macos';
    const isArm = arch === 'aarch64' || arch === 'arm64';
    asset = isArm
      ? nonSha.find((a) => /macos-arm64\.dmg$/i.test(a.name)) ??
        nonSha.find((a) => /arm64.*\.dmg$/i.test(a.name)) ??
        nonSha.find((a) => a.name.toLowerCase().endsWith('.dmg')) ??
        null
      : nonSha.find((a) => /macos-x86_64\.dmg$/i.test(a.name)) ??
        nonSha.find((a) => /(x86_64|x64|intel).*\.dmg$/i.test(a.name)) ??
        nonSha.find((a) => a.name.toLowerCase().endsWith('.dmg')) ??
        null;
  } else {
    // Linux distro-specific package matching
    if (pkg === 'arch') {
      kind = 'arch';
      asset = nonSha.find((a) => a.name.toLowerCase().endsWith('.pkg.tar.zst')) ?? null;
    } else if (pkg === 'deb') {
      kind = 'deb';
      asset = nonSha.find((a) => a.name.toLowerCase().endsWith('.deb')) ?? null;
    } else if (pkg === 'rpm') {
      kind = 'rpm';
      asset = nonSha.find((a) => a.name.toLowerCase().endsWith('.rpm')) ?? null;
    } else {
      kind = 'tar';
      asset =
        nonSha.find(
          (a) =>
            a.name.toLowerCase().endsWith('.tar.gz') &&
            !a.name.toLowerCase().includes('source'),
        ) ?? null;
    }
    // Fallback to .tar.gz if specific distro package is absent
    if (!asset) {
      asset = nonSha.find((a) => a.name.toLowerCase().endsWith('.tar.gz')) ?? null;
      if (asset) kind = 'tar';
    }
  }

  const sha256Asset = findMatchingSha256(assets, asset);
  return { asset, sha256Asset, kind };
}

export async function checkForUpdates(currentVersionOverride?: string): Promise<UpdateCheckResult> {
  const platform = await getPlatformInfo();
  const currentVersion = currentVersionOverride || platform.version || APP_VERSION;

  const res = await netFetch(RELEASES_API_URL, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
  });

  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}`);
  }

  const data = (await res.json()) as GitHubReleaseResponse;
  const latestVersion = (data.tag_name || data.name || currentVersion).replace(/^v/i, '');
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const selected = selectReleaseAsset(assets, platform);
  const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;

  return {
    currentVersion,
    latestVersion,
    hasUpdate,
    releaseUrl: data.html_url || RELEASES_PAGE_URL,
    releaseNotes: data.body || '',
    publishedAt: data.published_at,
    platform,
    asset: selected.asset,
    sha256Asset: selected.sha256Asset,
    kind: selected.kind,
  };
}

export async function downloadAndInstallUpdate(
  update: UpdateCheckResult,
  onProgress?: (progress: UpdateProgress) => void,
): Promise<void> {
  if (!update.asset) {
    await openUrl(update.releaseUrl || RELEASES_PAGE_URL);
    return;
  }

  const native = getGcpNative();
  if (isAndroid() && native?.updateApk) {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('gcp-update', onEvent as EventListener);
        }
        clearTimeout(fallbackTimer);
      };
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err);
        else resolve();
      };

      const onEvent = (ev: CustomEvent<{ state?: string; received?: number; total?: number; error?: string }>) => {
        const d = ev.detail || {};
        const total = d.total && d.total > 0 ? d.total : update.asset?.size || 0;
        const received = d.received ?? 0;
        switch (d.state) {
          case 'downloading':
            onProgress?.({ stage: 'downloading', received: 0, total, percent: 2 });
            break;
          case 'progress': {
            const percent = total > 0 ? Math.min(95, Math.round((received / total) * 100)) : 50;
            onProgress?.({ stage: 'downloading', received, total, percent });
            break;
          }
          case 'downloaded':
            onProgress?.({ stage: 'verifying', received: total, total, percent: 98 });
            break;
          case 'permission':
          case 'installing':
            onProgress?.({ stage: 'installing', received: total, total, percent: 100 });
            done();
            break;
          case 'error':
            done(new Error(d.error || 'Falha ao baixar atualização no Android.'));
            break;
          default:
            break;
        }
      };

      // Safety fallback if WebView does not emit gcp-update (e.g. unit test mocks)
      const fallbackTimer = setTimeout(() => done(), 180_000);
      if (typeof window !== 'undefined') {
        window.addEventListener('gcp-update', onEvent as EventListener);
      }

      onProgress?.({ stage: 'downloading', received: 0, total: update.asset?.size || 0, percent: 2 });
      try {
        native.updateApk!(
          update.asset!.browser_download_url,
          update.sha256Asset?.browser_download_url || '',
        );
      } catch (err) {
        done(err instanceof Error ? err : new Error(String(err)));
      }
    });
    return;
  }

  if (isTauri() && update.sha256Asset) {
    const [{ invoke }, { listen }] = await Promise.all([
      import('@tauri-apps/api/core'),
      import('@tauri-apps/api/event'),
    ]);

    const unlisten = await listen<{ received: number; total: number }>(
      'update-progress',
      (event) => {
        const { received, total } = event.payload;
        const percent = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 0;
        onProgress?.({
          stage: percent >= 99 ? 'verifying' : 'downloading',
          received,
          total,
          percent,
        });
      },
    );

    try {
      onProgress?.({ stage: 'downloading', received: 0, total: update.asset.size, percent: 0 });
      const downloadedPath = await invoke<string>('update_download', {
        url: update.asset.browser_download_url,
        sha256Url: update.sha256Asset.browser_download_url,
        fileName: update.asset.name,
      });

      onProgress?.({
        stage: 'installing',
        received: update.asset.size,
        total: update.asset.size,
        percent: 100,
      });
      await invoke<void>('update_install', {
        path: downloadedPath,
        kind: update.kind,
      });
      onProgress?.({
        stage: 'done',
        received: update.asset.size,
        total: update.asset.size,
        percent: 100,
      });
    } finally {
      unlisten();
    }
    return;
  }

  // Browser / fallback without SHA-256 asset: open direct release link
  await openUrl(update.asset.browser_download_url || update.releaseUrl || RELEASES_PAGE_URL);
}
