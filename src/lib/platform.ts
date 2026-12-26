import { APP_VERSION } from './version';
export interface PlatformInfo {
  os: string;
  arch: string;
  package: string;
  version: string;
}

export interface HardwareInfo {
  cpu_threads: number;
  gpu_encoders: string[];
  recommended_encoder: string;
  ffmpeg_available: boolean;
  ffprobe_available: boolean;
  total_ram_mb?: number;
  gpu_name?: string;
  gpu_adapters?: string[];
  preview_renderer?: string;
}

export interface PickedMediaFile {
  name: string;
  path?: string;
  file?: File;
  url: string;
}

export interface OpenedProjectResult {
  name: string;
  path?: string;
  content: string;
}

export interface GcpNativeBridge {
  exitEditor?: () => void;
  setLightBars?: (light: boolean) => void;
  setImmersive?: (on: boolean) => void;
  openUrl?: (url: string) => void;
  hasAllPermissions?: () => boolean;
  allGranted?: () => boolean;
  permission?: (name: string) => string;
  checkPermissions?: () => string;
  requestAllPermissions?: () => void;
  requestPermissions?: () => void;
  takePendingFiles?: () => string;
  openAppSettings?: () => void;
  updateApk?: (url: string, sha256Url: string) => void;
  canInstallUpdates?: () => boolean;
  getVersion?: () => string;
  beginExportFile?: (fileName: string, mimeType: string) => string;
  appendExportChunk?: (sessionId: string, base64Chunk: string) => boolean;
  finishExportFile?: (sessionId: string) => string;
  abortExportFile?: (sessionId: string) => void;
  openExportedFile?: (uriString: string, mimeType: string) => boolean;
  shareExportedFile?: (uriString: string, mimeType: string) => boolean;
}

interface TauriInternalsWindow {
  __TAURI_INTERNALS__?: unknown;
  __TAURI__?: unknown;
  GcpNative?: GcpNativeBridge;
}

function getWin(): TauriInternalsWindow | undefined {
  return typeof window !== 'undefined' ? (window as unknown as TauriInternalsWindow) : undefined;
}

export function getGcpNative(): GcpNativeBridge | undefined {
  return getWin()?.GcpNative;
}

export function isTauri(): boolean {
  const w = getWin();
  return Boolean(w && (w.__TAURI_INTERNALS__ || w.__TAURI__));
}

export function isAndroid(): boolean {
  if (getGcpNative()) return true;
  if (typeof navigator !== 'undefined') {
    return /Android/i.test(navigator.userAgent);
  }
  return false;
}

/** The installed macOS app (Intel or Apple Silicon), where the system itself grants each permission. */
export function isMacDesktop(): boolean {
  return isTauri() && !isAndroid() && typeof navigator !== 'undefined' && /Macintosh/.test(navigator.userAgent);
}

export async function openUrl(url: string): Promise<void> {
  const native = getGcpNative();
  if (native?.openUrl) {
    native.openUrl(url);
    return;
  }
  if (isTauri()) {
    try {
      const opener = await import('@tauri-apps/plugin-opener');
      await opener.openUrl(url);
      return;
    } catch {
      // Fallback to browser window.open
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export async function netFetch(url: string, init?: RequestInit): Promise<Response> {
  if (isTauri()) {
    try {
      const http = await import('@tauri-apps/plugin-http');
      return await http.fetch(url, init);
    } catch {
      // Fallback to standard fetch
    }
  }
  return fetch(url, init);
}

let cachedConvertFileSrc: ((filePath: string, protocol?: string) => string) | null = null;

if (isTauri()) {
  import('@tauri-apps/api/core')
    .then((mod) => {
      cachedConvertFileSrc = mod.convertFileSrc;
    })
    .catch(() => {
      cachedConvertFileSrc = null;
    });
}

export function toMediaUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return '';
  if (/^(blob:|data:|https?:|asset:|tauri:)/i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  if (isTauri() && cachedConvertFileSrc) {
    try {
      return cachedConvertFileSrc(pathOrUrl);
    } catch {
      return pathOrUrl;
    }
  }
  if (isTauri()) {
    const encoded = encodeURIComponent(pathOrUrl);
    return `asset://localhost/${encoded}`;
  }
  return pathOrUrl;
}

function fileNameFromPath(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

function pickFilesBrowser(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve([]);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    document.body.appendChild(input);

    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };

    input.addEventListener('change', () => {
      finish(input.files ? Array.from(input.files) : []);
    });
    input.addEventListener('cancel', () => finish([]));
    input.click();
  });
}

export async function pickMediaFiles(options?: {
  multiple?: boolean;
  accept?: string;
}): Promise<PickedMediaFile[]> {
  const multiple = options?.multiple ?? true;

  if (isTauri() && !isAndroid()) {
    try {
      const dialog = await import('@tauri-apps/plugin-dialog');
      const selected = await dialog.open({
        multiple,
        filters: [
          {
            name: 'Media',
            extensions: [
              'mp4',
              'm4v',
              'mov',
              'mkv',
              'webm',
              'avi',
              'wmv',
              'flv',
              'f4v',
              '3gp',
              '3g2',
              'mpg',
              'mpeg',
              'm2v',
              'mts',
              'm2ts',
              'ts',
              'vob',
              'ogv',
              'mxf',
              'dv',
              'hevc',
              'h264',
              '264',
              '265',
              'y4m',
              'asf',
              'rm',
              'rmvb',
              'divx',
              'png',
              'jpg',
              'jpeg',
              'webp',
              'gif',
              'bmp',
              'svg',
              'avif',
              'tif',
              'tiff',
              'heic',
              'heif',
              'mp3',
              'wav',
              'ogg',
              'oga',
              'flac',
              'm4a',
              'aac',
              'opus',
              'wma',
              'aif',
              'aiff',
              'ac3',
              'amr',
              'mka',
              'weba',
            ],
          },
        ],
      });
      if (!selected) return [];
      const paths = Array.isArray(selected) ? selected : [selected];
      const core = await import('@tauri-apps/api/core');
      cachedConvertFileSrc = core.convertFileSrc;
      return paths.map((p) => ({
        name: fileNameFromPath(p),
        path: p,
        url: core.convertFileSrc(p),
      }));
    } catch {
      // Fall through to browser file picker
    }
  }

  const accept = options?.accept ?? 'video/*,image/*,audio/*';
  const files = await pickFilesBrowser(accept, multiple);
  return files.map((file) => ({
    name: file.name,
    file,
    url: URL.createObjectURL(file),
  }));
}

export async function readTextFileNative(path: string): Promise<string> {
  if (!isTauri()) {
    throw new Error('Native file read is only available in Tauri');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('read_text_file', { path });
}

export async function writeTextFileNative(path: string, content: string): Promise<void> {
  if (!isTauri()) {
    throw new Error('Native file write is only available in Tauri');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('write_text_file', { path, content });
}

export async function writeBinaryFileNative(path: string, dataBase64: string): Promise<void> {
  if (!isTauri()) {
    throw new Error('Native binary write is only available in Tauri');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('write_binary_file', { path, dataBase64 });
}

/** Writes a Blob to disk through raw IPC (no base64 copy of large exported videos). */
export async function writeBlobNative(path: string, blob: Blob): Promise<void> {
  if (!isTauri()) throw new Error('Native binary write is only available in Tauri');
  const { invoke } = await import('@tauri-apps/api/core');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const encodedPath = btoa(String.fromCharCode(...new TextEncoder().encode(path)));
  await invoke('write_binary_raw', bytes, { headers: { 'x-path': encodedPath } });
}

export interface AndroidExportResult {
  ok: boolean;
  displayPath?: string;
  uri?: string;
  bytes?: number;
  error?: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const sliceSize = 8192;
  for (let i = 0; i < bytes.length; i += sliceSize) {
    const sub = bytes.subarray(i, Math.min(i + sliceSize, bytes.length));
    let chunk = '';
    for (let j = 0; j < sub.length; j += 1) {
      chunk += String.fromCharCode(sub[j]);
    }
    parts.push(chunk);
  }
  return btoa(parts.join(''));
}

/**
 * Streams an exported media Blob directly into Android MediaStore
 * (Movies/GCP-Video Editor or Music/GCP-Video Editor) in 256 KB chunks so
 * large videos save reliably to the Gallery without hitting Binder IPC limits.
 */
export async function saveExportedMediaAndroid(
  blob: Blob,
  fileName: string,
  mimeType: string,
  onProgress?: (percent: number) => void,
): Promise<AndroidExportResult> {
  const native = getGcpNative();
  if (
    !native?.beginExportFile ||
    !native?.appendExportChunk ||
    !native?.finishExportFile
  ) {
    return {
      ok: false,
      error: 'Ponte nativa de salvamento do Android indisponível nesta versão.',
    };
  }

  let sessionId = '';
  try {
    const beginRaw = native.beginExportFile(fileName, mimeType || blob.type || 'video/mp4');
    const begin = JSON.parse(beginRaw) as {
      ok?: boolean;
      sessionId?: string;
      error?: string;
    };
    if (!begin.ok || !begin.sessionId) {
      return { ok: false, error: begin.error || 'Falha ao iniciar gravação na Galeria.' };
    }
    sessionId = begin.sessionId;

    const totalSize = blob.size;
    const chunkSize = 256 * 1024;
    let offset = 0;

    while (offset < totalSize) {
      const end = Math.min(offset + chunkSize, totalSize);
      const buffer = await blob.slice(offset, end).arrayBuffer();
      const b64 = bytesToBase64(new Uint8Array(buffer));
      const appended = native.appendExportChunk(sessionId, b64);
      if (!appended) {
        native.abortExportFile?.(sessionId);
        return { ok: false, error: 'Erro ao gravar bloco do vídeo na Galeria.' };
      }
      offset = end;
      if (onProgress && totalSize > 0) {
        onProgress(Math.min(99, Math.round((offset / totalSize) * 100)));
      }
    }

    const finishRaw = native.finishExportFile(sessionId);
    const finish = JSON.parse(finishRaw) as {
      ok?: boolean;
      displayPath?: string;
      uri?: string;
      bytes?: number;
      error?: string;
    };
    if (!finish.ok) {
      return { ok: false, error: finish.error || 'Falha ao finalizar arquivo na Galeria.' };
    }
    onProgress?.(100);
    return {
      ok: true,
      displayPath: finish.displayPath,
      uri: finish.uri,
      bytes: finish.bytes,
    };
  } catch (err) {
    if (sessionId) {
      try {
        native.abortExportFile?.(sessionId);
      } catch {
        // ignore cleanup failure
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function openAndroidExportedFile(uri: string, mimeType: string): boolean {
  const native = getGcpNative();
  if (!uri || !native?.openExportedFile) return false;
  try {
    return Boolean(native.openExportedFile(uri, mimeType));
  } catch {
    return false;
  }
}

export function shareAndroidExportedFile(uri: string, mimeType: string): boolean {
  const native = getGcpNative();
  if (!uri || !native?.shareExportedFile) return false;
  try {
    return Boolean(native.shareExportedFile(uri, mimeType));
  } catch {
    return false;
  }
}

export async function saveProjectDialog(defaultName = 'projeto.gcpvid'): Promise<string | null> {
  const safeName = defaultName.endsWith('.gcpvid') ? defaultName : `${defaultName}.gcpvid`;
  if (isTauri() && !isAndroid()) {
    try {
      const dialog = await import('@tauri-apps/plugin-dialog');
      const result = await dialog.save({
        defaultPath: safeName,
        filters: [{ name: 'GCP-Video Project', extensions: ['gcpvid', 'json'] }],
      });
      return result ?? null;
    } catch {
      return null;
    }
  }
  return safeName;
}

export async function openProjectDialog(): Promise<OpenedProjectResult | null> {
  if (isTauri() && !isAndroid()) {
    try {
      const dialog = await import('@tauri-apps/plugin-dialog');
      const selected = await dialog.open({
        multiple: false,
        filters: [{ name: 'GCP-Video Project', extensions: ['gcpvid', 'json'] }],
      });
      if (!selected || Array.isArray(selected)) return null;
      const content = await readTextFileNative(selected);
      return {
        name: fileNameFromPath(selected),
        path: selected,
        content,
      };
    } catch {
      return null;
    }
  }

  const files = await pickFilesBrowser('.gcpvid,.json,application/json', false);
  const file = files[0];
  if (!file) return null;
  const content = await file.text();
  return {
    name: file.name,
    content,
  };
}

export async function saveExportDialog(defaultName: string, ext: string): Promise<string | null> {
  const cleanExt = ext.replace(/^\./, '').toLowerCase() || 'mp4';
  const fileName = defaultName.toLowerCase().endsWith(`.${cleanExt}`)
    ? defaultName
    : `${defaultName}.${cleanExt}`;

  if (isTauri() && !isAndroid()) {
    try {
      const dialog = await import('@tauri-apps/plugin-dialog');
      const result = await dialog.save({
        defaultPath: fileName,
        filters: [{ name: cleanExt.toUpperCase(), extensions: [cleanExt] }],
      });
      return result ?? null;
    } catch {
      return null;
    }
  }
  return fileName;
}

export async function getPlatformInfo(): Promise<PlatformInfo> {
  if (isAndroid()) {
    const nativeVersion = getGcpNative()?.getVersion?.() || APP_VERSION;
    return {
      os: 'android',
      arch: 'aarch64',
      package: 'android',
      version: nativeVersion,
    };
  }
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<PlatformInfo>('platform_info');
    } catch {
      // Fallback below
    }
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let os = 'web';
  if (/Windows/i.test(ua)) os = 'windows';
  else if (/Mac/i.test(ua)) os = 'macos';
  else if (/Linux/i.test(ua)) os = 'linux';

  return {
    os,
    arch: /arm64|aarch64/i.test(ua) ? 'aarch64' : 'x86_64',
    package: 'web',
    version: APP_VERSION,
  };
}

export async function getHardwareInfo(): Promise<HardwareInfo> {
  const fallbackThreads =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 4;

  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const hardware = await invoke<HardwareInfo>('hardware_info');
      return { ...hardware, preview_renderer: webglRendererName() };
    } catch {
      // Fallback below
    }
  }

  const deviceMemoryGb =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined;
  return {
    cpu_threads: fallbackThreads,
    gpu_encoders: [],
    recommended_encoder: 'libx264',
    ffmpeg_available: false,
    ffprobe_available: false,
    total_ram_mb: deviceMemoryGb ? deviceMemoryGb * 1024 : 0,
    preview_renderer: webglRendererName(),
  };
}

export async function takeLaunchFiles(): Promise<string[]> {
  const native = getGcpNative();
  if (native && typeof native.takePendingFiles === 'function') {
    try {
      const parsed = JSON.parse(native.takePendingFiles()) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0);
      }
    } catch {
      /* ignore */
    }
  }
  if (!isTauri()) return [];
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<string[]>('take_launch_files');
  } catch {
    return [];
  }
}

/** GPU name reported by WebGL (used on Android/browser where no native probe exists). */
export function webglRendererName(): string {
  if (typeof document === 'undefined') return '';
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl') || c.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return String(name || '').slice(0, 90);
  } catch {
    return '';
  }
}
