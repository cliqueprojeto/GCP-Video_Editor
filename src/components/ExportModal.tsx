import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clapperboard,
  Cpu,
  Download,
  Film,
  Gauge,
  Globe,
  HardDrive,
  Loader2,
  MessageCircle,
  Music,
  Share2,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { ExportPreset, MediaAsset } from '../types/editor';
import {
  calculateTargetBitrate,
  estimateFileSizeMb,
  EXPORT_PRESETS,
} from '../lib/presets';
import {
  exportCanvasVideo,
  type MediaSource,
} from '../lib/compositor';
import {
  isAndroid,
  isTauri,
  saveExportDialog,
  writeBinaryFileNative,
} from '../lib/platform';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore } from '../store/uiStore';
import { useT } from '../i18n';

type ExportCategory = ExportPreset['category'];

const CATEGORY_TABS: Array<{
  id: ExportCategory;
  labelKey: string;
  icon: React.ReactNode;
}> = [
  { id: 'social', labelKey: 'export.catSocial', icon: <Share2 size={13} /> },
  { id: 'messenger', labelKey: 'export.catMessenger', icon: <MessageCircle size={13} /> },
  { id: 'cinema', labelKey: 'export.catCinema', icon: <Clapperboard size={13} /> },
  { id: 'web', labelKey: 'export.catWeb', icon: <Globe size={13} /> },
  { id: 'audio', labelKey: 'export.catAudio', icon: <Music size={13} /> },
];

const QUICK_SIZES_MB = [8, 16, 25, 64, 100, 250];

function encoderLabel(enc: string): string {
  switch (enc) {
    case 'auto':
      return 'Auto GPU (Recomendado)';
    case 'h264_nvenc':
      return 'NVIDIA NVENC H.264 (GPU)';
    case 'hevc_nvenc':
      return 'NVIDIA NVENC H.265 (GPU)';
    case 'h264_vaapi':
      return 'VAAPI H.264 (AMD/Intel Linux GPU)';
    case 'hevc_vaapi':
      return 'VAAPI H.265 (AMD/Intel Linux GPU)';
    case 'h264_qsv':
      return 'Intel QuickSync H.264 (GPU)';
    case 'hevc_qsv':
      return 'Intel QuickSync H.265 (GPU)';
    case 'h264_amf':
      return 'AMD AMF H.264 (GPU)';
    case 'hevc_amf':
      return 'AMD AMF H.265 (GPU)';
    case 'h264_videotoolbox':
      return 'Apple VideoToolbox H.264 (GPU)';
    case 'hevc_videotoolbox':
      return 'Apple VideoToolbox H.265 (GPU)';
    case 'libx264':
      return 'Software x264 (CPU Compatibilidade Máxima)';
    case 'libx265':
      return 'Software x265 (CPU HEVC Alta Compressão)';
    default:
      return enc;
  }
}

async function preloadVisualAssets(assets: MediaAsset[]): Promise<Map<string, MediaSource>> {
  const map = new Map<string, MediaSource>();
  const visualAssets = assets.filter(
    (a) => (a.kind === 'video' || a.kind === 'image') && Boolean(a.src),
  );

  await Promise.all(
    visualAssets.map(
      (asset) =>
        new Promise<void>((resolve) => {
          const timeout = window.setTimeout(() => resolve(), 5000);
          const finish = () => {
            window.clearTimeout(timeout);
            resolve();
          };
          if (asset.kind === 'image') {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
              map.set(asset.id, img);
              finish();
            };
            img.onerror = finish;
            img.src = asset.src;
          } else {
            const vid = document.createElement('video');
            vid.crossOrigin = 'anonymous';
            vid.muted = true;
            vid.playsInline = true;
            vid.preload = 'auto';
            vid.onloadeddata = () => {
              map.set(asset.id, vid);
              finish();
            };
            vid.onerror = finish;
            vid.src = asset.src;
            vid.load();
          }
        }),
    ),
  );

  return map;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error('Failed to encode exported video.'));
    reader.readAsDataURL(blob);
  });
}

export const ExportModal: React.FC = () => {
  const { t } = useT();
  const open = useUiStore((s) => s.exportOpen);
  const close = () => useUiStore.getState().openModal('export', false);

  const project = useEditorStore((s) => s.project);
  const hardwareDetected = useEditorStore((s) => s.hardwareDetected);
  const hardwareSettings = useEditorStore((s) => s.settings.hardware);

  const [category, setCategory] = useState<ExportCategory>('social');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('youtube-1080p');

  const [width, setWidth] = useState<number>(1920);
  const [height, setHeight] = useState<number>(1080);
  const [fps, setFps] = useState<number>(30);
  const [format, setFormat] = useState<ExportPreset['format']>('mp4');
  const [videoBitrateKbps, setVideoBitrateKbps] = useState<number>(10000);
  const [audioBitrateKbps, setAudioBitrateKbps] = useState<number>(192);
  const [audioOnly, setAudioOnly] = useState<boolean>(false);

  const [useSizeLimit, setUseSizeLimit] = useState<boolean>(false);
  const [targetSizeMb, setTargetSizeMb] = useState<number>(16);

  const [encoder, setEncoder] = useState<string>(
    hardwareSettings.gpuAcceleration
      ? hardwareSettings.preferredEncoder || 'auto'
      : 'libx264',
  );
  const [rangeMode, setRangeMode] = useState<'all' | 'inout'>('all');

  const [exporting, setExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [completedFile, setCompletedFile] = useState<{
    name: string;
    url?: string;
    path?: string;
    sizeMb?: number;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const usingFfmpegRef = useRef<boolean>(false);

  const hasInOut =
    project.inPoint !== null &&
    project.outPoint !== null &&
    project.outPoint > project.inPoint + 0.1;

  const projectDuration = useMemo(() => {
    const maxEnd = project.clips.reduce(
      (acc, c) => Math.max(acc, c.start + c.duration),
      0,
    );
    return Math.max(1, maxEnd);
  }, [project.clips]);

  const exportStartTime = rangeMode === 'inout' && hasInOut ? (project.inPoint ?? 0) : 0;
  const exportEndTime =
    rangeMode === 'inout' && hasInOut ? (project.outPoint ?? projectDuration) : projectDuration;
  const exportDuration = Math.max(0.5, exportEndTime - exportStartTime);

  const filteredPresets = useMemo(
    () => EXPORT_PRESETS.filter((p) => p.category === category),
    [category],
  );

  // Sync default encoder when opening
  useEffect(() => {
    if (!open) return;
    setExportError(null);
    setCompletedFile(null);
    setEncoder(
      hardwareSettings.gpuAcceleration
        ? hardwareSettings.preferredEncoder || 'auto'
        : 'libx264',
    );
  }, [open, hardwareSettings.gpuAcceleration, hardwareSettings.preferredEncoder]);

  if (!open) return null;

  const applyPreset = (preset: ExportPreset) => {
    setSelectedPresetId(preset.id);
    setAudioOnly(Boolean(preset.audioOnly));
    setFormat(preset.format);
    setAudioBitrateKbps(preset.audioBitrateKbps);
    if (!preset.audioOnly) {
      setWidth(preset.width);
      setHeight(preset.height);
      setFps(preset.fps || 30);
      setVideoBitrateKbps(preset.videoBitrateKbps);
    }
    if (preset.targetSizeMb && preset.targetSizeMb > 0) {
      setUseSizeLimit(true);
      setTargetSizeMb(Math.round(preset.targetSizeMb));
    } else {
      setUseSizeLimit(false);
    }
  };

  const effectiveVideoBitrateKbps =
    !audioOnly && useSizeLimit
      ? calculateTargetBitrate(exportDuration, targetSizeMb, audioBitrateKbps)
      : videoBitrateKbps;

  const estimatedSizeMb = estimateFileSizeMb(
    exportDuration,
    effectiveVideoBitrateKbps,
    audioBitrateKbps,
    audioOnly,
  );

  // Determine whether Tauri FFmpeg pipeline can handle the timeline clips directly
  const assetMap = new Map(project.assets.map((a) => [a.id, a]));
  const localMediaClips = project.clips
    .filter((c) => {
      if (c.kind !== 'video' && c.kind !== 'audio') return false;
      const a = c.assetId ? assetMap.get(c.assetId) : undefined;
      return Boolean(a?.localPath);
    })
    .sort((a, b) => a.start - b.start);

  const canUseFfmpeg =
    isTauri() &&
    !isAndroid() &&
    hardwareDetected.ffmpegAvailable &&
    localMediaClips.length > 0;

  const availableEncoders = Array.from(
    new Set([
      'auto',
      ...hardwareDetected.gpuEncoders,
      'libx264',
      'libx265',
    ]),
  );

  const safeBaseName =
    project.name.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_') ||
    'gcp-video-export';

  const handleStartExport = async () => {
    if (project.clips.length === 0) {
      toast(t('export.noClips'), 'warn');
      return;
    }

    setExporting(true);
    setExportError(null);
    setCompletedFile(null);
    setProgressPct(2);
    setProgressStage(t('export.stagePreparing'));

    try {
      if (canUseFfmpeg) {
        usingFfmpegRef.current = true;
        const outputPath = await saveExportDialog(safeBaseName, format);
        if (!outputPath) {
          setExporting(false);
          return;
        }

        const [{ invoke }, { listen }] = await Promise.all([
          import('@tauri-apps/api/core'),
          import('@tauri-apps/api/event'),
        ]);

        const unlisten = await listen<{
          percent: number;
          time_sec: number;
          stage: string;
        }>('export-progress', (ev) => {
          setProgressPct(Math.round(ev.payload.percent));
          if (ev.payload.stage === 'done') {
            setProgressStage(t('export.stageDone'));
          } else {
            setProgressStage(
              `${t('export.stageEncoding')} (${ev.payload.time_sec.toFixed(1)}s)`,
            );
          }
        });

        try {
          const clipsPayload = localMediaClips.map((c) => {
            const a = c.assetId ? assetMap.get(c.assetId) : undefined;
            return {
              path: a?.localPath ?? '',
              trim_start: c.trimStart || 0,
              duration: c.duration,
              speed: c.speed || 1,
              volume: c.audio.volume ?? 1,
              muted: Boolean(c.audio.muted),
              brightness: (c.color.exposure || 0) / 100,
              contrast: 1 + (c.color.contrast || 0) / 100,
              saturation: 1 + (c.color.saturation || 0) / 100,
              noise_reduction: (c.audio.noiseReduction || 0) / 100,
              reverb: (c.audio.reverbMix || 0) / 100,
              eq_low: c.audio.eqBands?.[0] ?? 0,
              eq_mid: c.audio.eqBands?.[2] ?? 0,
              eq_high: c.audio.eqBands?.[4] ?? 0,
            };
          });

          const savedPath = await invoke<string>('export_video', {
            req: {
              output_path: outputPath,
              width: audioOnly ? 0 : width,
              height: audioOnly ? 0 : height,
              fps: audioOnly ? 0 : fps,
              format,
              encoder,
              video_bitrate_kbps: audioOnly ? 0 : effectiveVideoBitrateKbps,
              audio_bitrate_kbps: audioBitrateKbps,
              audio_only: audioOnly,
              total_duration: exportDuration,
              clips: clipsPayload,
              subtitle_srt_path: null,
              overlay_png_path: null,
            },
          });

          setProgressPct(100);
          setProgressStage(t('export.stageDone'));
          setCompletedFile({
            name: savedPath.split(/[\\/]/).pop() || `${safeBaseName}.${format}`,
            path: savedPath,
            sizeMb: estimatedSizeMb,
          });
          toast(t('toast.exported'), 'ok');
        } finally {
          unlisten();
        }
      } else {
        // Seamless Canvas + Web Audio MediaRecorder export (Web / Android / pure canvas projects)
        usingFfmpegRef.current = false;
        const controller = new AbortController();
        abortRef.current = controller;

        const mediaMap = await preloadVisualAssets(project.assets);
        const canvasFmt: 'mp4' | 'webm' = format === 'mp4' ? 'mp4' : 'webm';
        const targetW = audioOnly ? 640 : Math.max(320, width);
        const targetH = audioOnly ? 360 : Math.max(240, height);
        const targetFps = audioOnly ? 15 : Math.max(15, Math.min(60, fps));

        const result = await exportCanvasVideo(
          project,
          mediaMap,
          {
            width: targetW,
            height: targetH,
            fps: targetFps,
            videoBitrateKbps: effectiveVideoBitrateKbps,
            audioBitrateKbps,
            format: canvasFmt,
            startTime: exportStartTime,
            endTime: exportEndTime,
          },
          (info) => {
            setProgressPct(Math.round(info.progress * 100));
            if (info.stage === 'preparing') {
              setProgressStage(t('export.stagePreparing'));
            } else if (info.stage === 'rendering') {
              setProgressStage(
                `${t('export.stageEncoding')} (${info.currentFrame}/${info.totalFrames})`,
              );
            } else {
              setProgressStage(t('export.stageFinalizing'));
            }
          },
          controller.signal,
        );

        const ext = result.mimeType.includes('mp4') ? 'mp4' : 'webm';
        const outName = `${safeBaseName}.${ext}`;
        const realSizeMb = Number((result.sizeBytes / (1024 * 1024)).toFixed(2));

        let savedDiskPath: string | undefined;
        if (isTauri() && !isAndroid()) {
          const dest = await saveExportDialog(safeBaseName, ext);
          if (dest) {
            const b64 = await blobToBase64(result.blob);
            await writeBinaryFileNative(dest, b64);
            savedDiskPath = dest;
          }
        }

        if (!savedDiskPath && typeof document !== 'undefined') {
          const a = document.createElement('a');
          a.href = result.url;
          a.download = outName;
          a.click();
        }

        setProgressPct(100);
        setProgressStage(t('export.stageDone'));
        setCompletedFile({
          name: outName,
          url: result.url,
          path: savedDiskPath,
          sizeMb: realSizeMb,
        });
        toast(t('toast.exported'), 'ok');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (err instanceof DOMException && err.name === 'AbortError') {
        toast(t('export.cancelled'), 'warn');
      } else {
        setExportError(msg);
        toast(t('export.error', { error: msg }), 'error');
      }
    } finally {
      setExporting(false);
      abortRef.current = null;
      usingFfmpegRef.current = false;
    }
  };

  const handleCancelExport = async () => {
    if (usingFfmpegRef.current && isTauri()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('cancel_export');
      } catch {
        // ignore
      }
    }
    abortRef.current?.abort();
  };

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!exporting) close();
      }}
    >
      <div
        className="modal-card wide"
        style={{ maxWidth: 960 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2>
              <Film size={18} color="var(--accent)" /> {t('export.title')}
            </h2>
            {hardwareDetected.gpuEncoders.length > 0 ? (
              <span className="gpu-chip">
                <Cpu size={11} /> GPU: {hardwareDetected.gpuEncoders[0]}
              </span>
            ) : (
              <span
                className="gpu-chip"
                style={{
                  background: 'var(--panel-2)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-muted)',
                }}
              >
                <Cpu size={11} /> {canUseFfmpeg ? 'FFmpeg CPU' : 'Canvas WebM/MP4'}
              </span>
            )}
          </div>
          <button
            className="icon-btn"
            disabled={exporting}
            onClick={close}
            aria-label={t('common.close')}
          >
            <X size={16} />
          </button>
        </div>

        <div
          className="modal-content"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12.5 }}>
            {t('export.subtitle')}
          </p>

          {/* Category Tabs */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div className="segmented" style={{ flexWrap: 'wrap' }}>
              {CATEGORY_TABS.map((cat) => (
                <button
                  key={cat.id}
                  className={category === cat.id ? 'active' : ''}
                  disabled={exporting}
                  onClick={() => setCategory(cat.id)}
                >
                  {cat.icon} {t(cat.labelKey)}
                </button>
              ))}
            </div>

            {hasInOut && (
              <div className="segmented">
                <button
                  className={rangeMode === 'all' ? 'active' : ''}
                  disabled={exporting}
                  onClick={() => setRangeMode('all')}
                >
                  {t('export.rangeAll')}
                </button>
                <button
                  className={rangeMode === 'inout' ? 'active' : ''}
                  disabled={exporting}
                  onClick={() => setRangeMode('inout')}
                >
                  {t('export.rangeInOut')}
                </button>
              </div>
            )}
          </div>

          {/* Preset Cards Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(205px, 1fr))',
              gap: 9,
            }}
          >
            {filteredPresets.map((preset) => {
              const active = selectedPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={exporting}
                  onClick={() => applyPreset(preset)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 5,
                    padding: 11,
                    borderRadius: 11,
                    textAlign: 'left',
                    background: active
                      ? 'color-mix(in srgb, var(--accent) 15%, var(--bg-elev))'
                      : 'var(--bg-elev)',
                    border: active
                      ? '1.5px solid var(--accent)'
                      : '1px solid var(--border)',
                    transition: 'border-color 0.14s ease',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      gap: 6,
                    }}
                  >
                    <strong style={{ fontSize: 12.5 }}>{preset.name}</strong>
                    {preset.badge && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 800,
                          padding: '2px 6px',
                          borderRadius: 99,
                          background: preset.targetSizeMb
                            ? 'color-mix(in srgb, var(--gold) 22%, var(--bg))'
                            : 'color-mix(in srgb, var(--accent) 18%, var(--bg))',
                          color: preset.targetSizeMb ? 'var(--gold)' : 'var(--accent)',
                          flexShrink: 0,
                        }}
                      >
                        {preset.badge}
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 11,
                      fontFamily: "'JetBrains Mono', monospace",
                      color: 'var(--text-muted)',
                    }}
                  >
                    <span>
                      {preset.audioOnly ? 'AUDIO' : `${preset.width}×${preset.height}`}
                    </span>
                    {!preset.audioOnly && <span>• {preset.fps}fps</span>}
                    <span>• {preset.format.toUpperCase()}</span>
                  </div>

                  <small style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.3 }}>
                    {preset.description}
                  </small>
                </button>
              );
            })}
          </div>

          {/* Two-column Configuration: Smart Size Compressor + GPU & Format Controls */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: 12,
            }}
          >
            {/* Smart Size Compressor */}
            <div className="prop-group">
              <div className="prop-group-title">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Gauge size={13} color="var(--gold)" /> {t('export.compressorTitle')}
                </span>
                <span
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    color: 'var(--gold)',
                    fontSize: 11.5,
                  }}
                >
                  ~{estimatedSizeMb} MB
                </span>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '6px 9px',
                  borderRadius: 8,
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  cursor: audioOnly ? 'not-allowed' : 'pointer',
                  opacity: audioOnly ? 0.5 : 1,
                }}
              >
                <span style={{ fontSize: 12 }}>{t('export.enableCompressor')}</span>
                <input
                  type="checkbox"
                  checked={useSizeLimit && !audioOnly}
                  disabled={audioOnly || exporting}
                  onChange={(e) => setUseSizeLimit(e.target.checked)}
                />
              </label>

              {useSizeLimit && !audioOnly && (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {QUICK_SIZES_MB.map((mb) => (
                      <button
                        key={mb}
                        type="button"
                        disabled={exporting}
                        className={`btn sm ${targetSizeMb === mb ? 'gold' : ''}`}
                        onClick={() => setTargetSizeMb(mb)}
                      >
                        {mb} MB
                      </button>
                    ))}
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>{t('export.targetSizeMb')}</span>
                      <span>{targetSizeMb} MB</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={500}
                      step={1}
                      value={targetSizeMb}
                      disabled={exporting}
                      onChange={(e) => setTargetSizeMb(Number(e.target.value))}
                    />
                  </div>
                </>
              )}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 9,
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  fontSize: 11.5,
                }}
              >
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                    {t('export.videoBitrate')}
                  </div>
                  <strong style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--accent)' }}>
                    {audioOnly ? '—' : `${effectiveVideoBitrateKbps} kbps`}
                  </strong>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                    {t('export.audioBitrate')}
                  </div>
                  <strong style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--ok)' }}>
                    {audioBitrateKbps} kbps
                  </strong>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                    {t('media.duration')}
                  </div>
                  <strong style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                    {exportDuration.toFixed(1)}s
                  </strong>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                    {t('export.estimatedSize')}
                  </div>
                  <strong style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--gold)' }}>
                    {estimatedSizeMb} MB
                  </strong>
                </div>
              </div>
            </div>

            {/* GPU Hardware Acceleration & Fine Settings */}
            <div className="prop-group">
              <div className="prop-group-title">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <SlidersHorizontal size={13} color="var(--accent)" /> {t('export.custom')}
                </span>
              </div>

              {/* GPU Encoder Selector */}
              <div className="field" style={{ marginBottom: 2 }}>
                <label>{t('export.encoder')}</label>
                <select
                  className="select"
                  value={encoder}
                  disabled={audioOnly || exporting}
                  onChange={(e) => setEncoder(e.target.value)}
                >
                  {availableEncoders.map((enc) => (
                    <option key={enc} value={enc}>
                      {encoderLabel(enc)}
                    </option>
                  ))}
                </select>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr 1fr',
                  gap: 8,
                }}
              >
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>{t('export.width')}</label>
                  <input
                    className="input"
                    type="number"
                    min={320}
                    max={3840}
                    step={2}
                    disabled={audioOnly || exporting}
                    value={width}
                    onChange={(e) => setWidth(Number(e.target.value) || 1920)}
                  />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>{t('export.height')}</label>
                  <input
                    className="input"
                    type="number"
                    min={240}
                    max={2160}
                    step={2}
                    disabled={audioOnly || exporting}
                    value={height}
                    onChange={(e) => setHeight(Number(e.target.value) || 1080)}
                  />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>{t('media.fps')}</label>
                  <select
                    className="select"
                    disabled={audioOnly || exporting}
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value))}
                  >
                    <option value={15}>15 fps</option>
                    <option value={24}>24 fps</option>
                    <option value={30}>30 fps</option>
                    <option value={60}>60 fps</option>
                  </select>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 8,
                }}
              >
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>{t('export.format')}</label>
                  <select
                    className="select"
                    disabled={exporting}
                    value={format}
                    onChange={(e) => {
                      const fmt = e.target.value as ExportPreset['format'];
                      setFormat(fmt);
                      setAudioOnly(fmt === 'mp3' || fmt === 'wav' || fmt === 'flac');
                    }}
                  >
                    <option value="mp4">MP4 (H.264/AAC)</option>
                    <option value="webm">WebM (VP9/Opus)</option>
                    <option value="mov">MOV (Master)</option>
                    <option value="gif">GIF Animado</option>
                    <option value="mp3">MP3 (Áudio)</option>
                    <option value="wav">WAV (Áudio PCM)</option>
                    <option value="flac">FLAC (Lossless)</option>
                  </select>
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>{t('export.audioBitrate')}</label>
                  <select
                    className="select"
                    disabled={exporting}
                    value={audioBitrateKbps}
                    onChange={(e) => setAudioBitrateKbps(Number(e.target.value))}
                  >
                    <option value={96}>96 kbps</option>
                    <option value={128}>128 kbps</option>
                    <option value={192}>192 kbps</option>
                    <option value={256}>256 kbps</option>
                    <option value={320}>320 kbps</option>
                  </select>
                </div>
              </div>

              {!canUseFfmpeg && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    color: 'var(--text-muted)',
                    padding: '6px 8px',
                    borderRadius: 8,
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <Sparkles size={13} color="var(--accent)" />
                  <span>
                    Renderização integrada Canvas + Web Audio (inclui textos, stickers, desenhos, filtros e efeitos).
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Live Progress Bar */}
          {(exporting || completedFile) && (
            <div
              className="prop-group"
              style={{
                borderColor: completedFile
                  ? 'var(--ok)'
                  : 'color-mix(in srgb, var(--accent) 55%, var(--border))',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 700 }}>
                  {completedFile ? (
                    <CheckCircle2 size={16} color="var(--ok)" />
                  ) : (
                    <Loader2
                      size={15}
                      color="var(--accent)"
                      style={{ animation: 'vfxSpinSlow 1s linear infinite' }}
                    />
                  )}
                  {progressStage || t('export.exporting')}
                </span>
                <strong style={{ fontFamily: "'JetBrains Mono', monospace", color: 'var(--accent)' }}>
                  {progressPct}%
                </strong>
              </div>

              <div
                style={{
                  height: 10,
                  borderRadius: 99,
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${progressPct}%`,
                    height: '100%',
                    background: completedFile
                      ? 'var(--ok)'
                      : 'linear-gradient(90deg, var(--accent), var(--accent-2))',
                    transition: 'width 0.15s ease',
                  }}
                />
              </div>

              {completedFile && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                    fontSize: 12,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--ok)' }}>
                    <HardDrive size={14} /> {completedFile.path || completedFile.name}
                    {completedFile.sizeMb !== undefined && ` (${completedFile.sizeMb} MB)`}
                  </span>
                  {completedFile.url && (
                    <a
                      href={completedFile.url}
                      download={completedFile.name}
                      className="btn sm primary"
                      style={{ textDecoration: 'none' }}
                    >
                      <Download size={13} /> {t('common.download')}
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {exportError && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '9px 12px',
                borderRadius: 9,
                background: 'color-mix(in srgb, var(--danger) 15%, var(--bg))',
                border: '1px solid color-mix(in srgb, var(--danger) 48%, transparent)',
                color: '#fda4af',
                fontSize: 12,
              }}
            >
              <AlertCircle size={15} /> {exportError}
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {project.clips.length === 0
              ? t('export.noClips')
              : `${project.clips.length} clipe(s) • ${exportDuration.toFixed(1)}s • ${
                  audioOnly ? format.toUpperCase() : `${width}×${height} @ ${fps}fps`
                }`}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            {exporting ? (
              <button className="btn danger" onClick={() => void handleCancelExport()}>
                <X size={14} /> {t('export.cancelExport')}
              </button>
            ) : (
              <>
                <button className="btn" onClick={close}>
                  {t('common.close')}
                </button>
                <button
                  className="btn primary"
                  disabled={project.clips.length === 0}
                  onClick={() => void handleStartExport()}
                >
                  <Download size={15} />{' '}
                  {audioOnly ? t('export.startExportAudio') : t('export.startExport')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
