import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Hourglass,
  Timer,
  Bookmark,
  CheckCircle2,
  Clapperboard,
  Cpu,
  Download,
  ExternalLink,
  Film,
  Gauge,
  Globe,
  HardDrive,
  Loader2,
  MessageCircle,
  Music,
  Layers,
  Plus,
  Share2,
  SlidersHorizontal,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import type { ExportPreset } from '../types/editor';
import {
  calculateTargetBitrate,
  estimateFileSizeMb,
  EXPORT_PRESETS,
} from '../lib/presets';
import {
  deleteCustomExportPreset,
  loadCustomExportPresets,
  QUICK_EXPORT_RESOLUTIONS,
  saveCustomExportPreset,
  scaleDimensionsForShortSide,
  type CustomExportPreset,
  type QuickResolutionOption,
} from '../lib/exportPresets';
import { exportCanvasVideo } from '../lib/compositor';
import { EtaTracker, formatClock, type EtaEstimate } from '../lib/exportEta';
import { loadFrameSources, normalizeSegments, renderWithFfmpeg } from '../lib/nativeRender';
import {
  isAndroid,
  isTauri,
  openAndroidExportedFile,
  saveExportDialog,
  saveExportedMediaAndroid,
  shareAndroidExportedFile,
  writeBlobNative,
} from '../lib/platform';
import { notifySystem } from '../lib/notify';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore } from '../store/uiStore';
import { useT } from '../i18n';
import { PlatformBadge } from './PlatformBadge';

type ExportCategory = ExportPreset['category'] | 'custom';

const CATEGORY_TABS: Array<{
  id: ExportCategory;
  labelKey: string;
  icon: React.ReactNode;
}> = [
  { id: 'social', labelKey: 'export.catSocial', icon: <Share2 size={13} /> },
  { id: 'messenger', labelKey: 'export.catMessenger', icon: <MessageCircle size={13} /> },
  { id: 'cinema', labelKey: 'export.catCinema', icon: <Clapperboard size={13} /> },
  { id: 'streaming', labelKey: 'export.catStreaming', icon: <Tv size={13} /> },
  { id: 'web', labelKey: 'export.catWeb', icon: <Globe size={13} /> },
  { id: 'audio', labelKey: 'export.catAudio', icon: <Music size={13} /> },
  { id: 'custom', labelKey: 'export.catCustom', icon: <Bookmark size={13} /> },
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

export const ExportModal: React.FC = () => {
  const { t } = useT();
  const open = useUiStore((s) => s.exportOpen);
  const close = () => useUiStore.getState().openModal('export', false);

  const project = useEditorStore((s) => s.project);
  const hardwareDetected = useEditorStore((s) => s.hardwareDetected);
  const hardwareSettings = useEditorStore((s) => s.settings.hardware);

  const [category, setCategory] = useState<ExportCategory>('social');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('youtube-1080p');
  const [customPresets, setCustomPresets] = useState<CustomExportPreset[]>(() =>
    loadCustomExportPresets(),
  );
  const [customPresetName, setCustomPresetName] = useState<string>('');
  const [savingAndroidCopy, setSavingAndroidCopy] = useState<boolean>(false);

  const [width, setWidth] = useState<number>(project.width || 1920);
  const [height, setHeight] = useState<number>(project.height || 1080);
  const [fps, setFps] = useState<number>(project.fps || 30);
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
  const requestedRange = useUiStore((s) => s.exportRange);
  const [rangeMode, setRangeMode] = useState<'all' | 'selection' | 'inout'>('all');
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);

  const [exporting, setExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [completedFile, setCompletedFile] = useState<{
    name: string;
    url?: string;
    path?: string;
    sizeMb?: number;
    androidUri?: string;
    mimeType?: string;
    blob?: Blob;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const etaRef = useRef<EtaTracker | null>(null);
  const [eta, setEta] = useState<EtaEstimate | null>(null);
  const [etaMode, setEtaMode] = useState<'up' | 'down'>(() =>
    localStorage.getItem('gcp.export.etaMode') === 'up' ? 'up' : 'down',
  );
  const toggleEtaMode = (mode: 'up' | 'down') => {
    setEtaMode(mode);
    localStorage.setItem('gcp.export.etaMode', mode);
  };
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

  // Selected clips → stretches of the timeline, joined back to back in the exported file.
  const selectionSegments = useMemo(() => {
    const ids = new Set(selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : []);
    return normalizeSegments(
      project.clips.filter((c) => ids.has(c.id)).map((c) => ({ start: c.start, end: c.start + c.duration })),
    );
  }, [project.clips, selectedClipIds, selectedClipId]);
  const hasSelection = selectionSegments.length > 0;
  const useSelection = rangeMode === 'selection' && hasSelection;

  const exportStartTime = useSelection
    ? selectionSegments[0].start
    : rangeMode === 'inout' && hasInOut ? (project.inPoint ?? 0) : 0;
  const exportEndTime = useSelection
    ? selectionSegments[selectionSegments.length - 1].end
    : rangeMode === 'inout' && hasInOut ? (project.outPoint ?? projectDuration) : projectDuration;
  const exportDuration = Math.max(
    0.5,
    useSelection
      ? selectionSegments.reduce((sum, seg) => sum + seg.end - seg.start, 0)
      : exportEndTime - exportStartTime,
  );

  // Refreshes the elapsed time and the countdown between progress reports.
  useEffect(() => {
    if (!exporting || completedFile) return;
    const timer = window.setInterval(() => {
      if (etaRef.current) setEta(etaRef.current.estimate(performance.now()));
    }, 250);
    return () => window.clearInterval(timer);
  }, [exporting, completedFile]);

  const filteredPresets = useMemo(
    () =>
      category === 'custom'
        ? []
        : EXPORT_PRESETS.filter((p) => p.category === category),
    [category],
  );

  // Sync default encoder & project orientation when opening
  useEffect(() => {
    if (!open) return;
    setExportError(null);
    setCompletedFile(null);
    setRangeMode(requestedRange);
    setCustomPresets(loadCustomExportPresets());
    setWidth(project.width || 1920);
    setHeight(project.height || 1080);
    setFps(project.fps || 30);
    setEncoder(
      hardwareSettings.gpuAcceleration
        ? hardwareSettings.preferredEncoder || 'auto'
        : 'libx264',
    );
  }, [
    open,
    requestedRange,
    project.width,
    project.height,
    project.fps,
    hardwareSettings.gpuAcceleration,
    hardwareSettings.preferredEncoder,
  ]);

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

  const applyQuickResolution = (opt: QuickResolutionOption) => {
    const dims = scaleDimensionsForShortSide(project.width, project.height, opt.shortSide);
    setSelectedPresetId(`quick-${opt.id}`);
    setAudioOnly(false);
    if (format === 'mp3' || format === 'wav' || format === 'flac') {
      setFormat('mp4');
    }
    setWidth(dims.width);
    setHeight(dims.height);
    setVideoBitrateKbps(opt.videoBitrateKbps);
  };

  const applyCustomPreset = (preset: CustomExportPreset) => {
    setSelectedPresetId(preset.id);
    setAudioOnly(preset.audioOnly);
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

  const handleSaveCustomPreset = () => {
    const fallbackName = audioOnly
      ? `${format.toUpperCase()} ${audioBitrateKbps}kbps`
      : `${Math.min(width, height)}p ${fps}fps ${format.toUpperCase()}`;
    const finalName = customPresetName.trim() || fallbackName;
    const updated = saveCustomExportPreset({
      name: finalName,
      width,
      height,
      fps,
      format,
      videoBitrateKbps: effectiveVideoBitrateKbps,
      audioBitrateKbps,
      audioOnly,
      targetSizeMb: useSizeLimit && !audioOnly ? targetSizeMb : undefined,
    });
    setCustomPresets(updated);
    setCustomPresetName('');
    if (updated[0]) {
      setSelectedPresetId(updated[0].id);
    }
    toast(t('export.customPresetSaved', { name: finalName }), 'ok');
  };

  const handleDeleteCustomPreset = (id: string) => {
    const updated = deleteCustomExportPreset(id);
    setCustomPresets(updated);
    if (selectedPresetId === id) {
      setSelectedPresetId('');
    }
    toast(t('export.customPresetDeleted'), 'info');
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

  // Desktop with FFmpeg: every frame comes from the compositor (all effects) and FFmpeg encodes with GPU.
  const canUseFfmpeg = isTauri() && !isAndroid() && hardwareDetected.ffmpegAvailable;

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
    if (rangeMode === 'selection' && !hasSelection) {
      toast(t('export.noSelection'), 'warn');
      return;
    }

    setExporting(true);
    setExportError(null);
    setCompletedFile(null);
    setProgressPct(2);
    setProgressStage(t('export.stagePreparing'));
    etaRef.current = new EtaTracker(audioOnly ? 0 : exportDuration);
    etaRef.current.start(performance.now());
    setEta(null);

    try {
      if (canUseFfmpeg) {
        usingFfmpegRef.current = true;
        const outputPath = await saveExportDialog(safeBaseName, format);
        if (!outputPath) {
          setExporting(false);
          return;
        }

        const controller = new AbortController();
        abortRef.current = controller;
        const savedPath = await renderWithFfmpeg(
          project,
          {
            outputPath,
            width,
            height,
            fps,
            format,
            encoder: hardwareSettings.gpuAcceleration ? encoder : 'libx264',
            videoBitrateKbps: effectiveVideoBitrateKbps,
            audioBitrateKbps,
            audioOnly,
            startTime: exportStartTime,
            endTime: exportEndTime,
            segments: useSelection ? selectionSegments : undefined,
          },
          (info) => {
            setProgressPct(Math.round(info.progress * 100));
            etaRef.current?.push(performance.now(), info.progress);
            if (info.stage === 'audio' || info.stage === 'preparing') {
              setProgressStage(t('export.stagePreparing'));
            } else if (info.stage === 'rendering') {
              setProgressStage(`${t('export.stageEncoding')} (${info.frame}/${info.totalFrames})`);
            } else {
              setProgressStage(t('export.stageFinalizing'));
            }
          },
          controller.signal,
        );
        setProgressPct(100);
        setProgressStage(t('export.stageDone'));
        setCompletedFile({
          name: savedPath.split(/[\\/]/).pop() || `${safeBaseName}.${format}`,
          path: savedPath,
          sizeMb: estimatedSizeMb,
        });
        toast(t('toast.exported'), 'ok');
        void notifySystem(t('toast.exported'), savedPath.split(/[\\/]/).pop() || safeBaseName);
      } else {
        // Seamless Canvas + Web Audio MediaRecorder export (Web / Android / pure canvas projects)
        usingFfmpegRef.current = false;
        const controller = new AbortController();
        abortRef.current = controller;

        const loaded = await loadFrameSources(project);
        const mediaMap = loaded.map;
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
            prepareFrame: loaded.sync,
          },
          (info) => {
            setProgressPct(Math.round(info.progress * 100));
            etaRef.current?.push(performance.now(), info.progress);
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
        ).finally(() => loaded.dispose());

        const ext = result.mimeType.includes('mp4') ? 'mp4' : 'webm';
        const outName = `${safeBaseName}.${ext}`;
        const realSizeMb = Number((result.sizeBytes / (1024 * 1024)).toFixed(2));

        let savedDiskPath: string | undefined;
        let savedAndroidUri: string | undefined;

        if (isAndroid()) {
          setProgressPct(96);
          setProgressStage(t('export.savingGallery'));
          const saved = await saveExportedMediaAndroid(
            result.blob,
            outName,
            result.mimeType,
            (pct) => {
              setProgressPct(95 + Math.round(pct * 0.05));
            },
          );
          if (!saved.ok) {
            throw new Error(saved.error || 'Falha ao salvar o vídeo na Galeria do Android.');
          }
          savedDiskPath = saved.displayPath || `Movies/GCP-Video Editor/${outName}`;
          savedAndroidUri = saved.uri;
        } else if (isTauri()) {
          const dest = await saveExportDialog(safeBaseName, ext);
          if (dest) {
            await writeBlobNative(dest, result.blob);
            savedDiskPath = dest;
          }
        }

        if (!isAndroid() && !savedDiskPath && typeof document !== 'undefined') {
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
          androidUri: savedAndroidUri,
          mimeType: result.mimeType,
          blob: result.blob,
        });
        toast(
          savedDiskPath && isAndroid()
            ? t('export.savedGallery', { path: savedDiskPath })
            : t('toast.exported'),
          'ok',
        );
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

  const handleSaveAndroidCopy = async () => {
    if (!completedFile?.blob || savingAndroidCopy) return;
    setSavingAndroidCopy(true);
    try {
      const dotIdx = completedFile.name.lastIndexOf('.');
      const base = dotIdx > 0 ? completedFile.name.slice(0, dotIdx) : completedFile.name;
      const ext = dotIdx > 0 ? completedFile.name.slice(dotIdx) : '.mp4';
      const stamp = new Date().toISOString().replace(/[:.T]/g, '-').slice(11, 19);
      const copyName = `${base}_${stamp}${ext}`;
      const saved = await saveExportedMediaAndroid(
        completedFile.blob,
        copyName,
        completedFile.mimeType || 'video/mp4',
      );
      if (!saved.ok) {
        toast(saved.error || 'Falha ao salvar cópia na Galeria.', 'error');
        return;
      }
      setCompletedFile((prev) =>
        prev
          ? {
              ...prev,
              path: saved.displayPath || prev.path,
              androidUri: saved.uri || prev.androidUri,
            }
          : prev,
      );
      toast(
        t('export.savedGallery', {
          path: saved.displayPath || `Movies/GCP-Video Editor/${copyName}`,
        }),
        'ok',
      );
    } finally {
      setSavingAndroidCopy(false);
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
                  {cat.id === 'custom' && customPresets.length > 0 && (
                    <span
                      style={{
                        marginLeft: 4,
                        fontSize: 10,
                        fontWeight: 800,
                        padding: '0 5px',
                        borderRadius: 99,
                        background: 'color-mix(in srgb, var(--accent) 22%, transparent)',
                        color: 'var(--accent)',
                      }}
                    >
                      {customPresets.length}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="segmented" role="radiogroup" aria-label={t('export.rangeTitle')}>
              <button
                className={rangeMode === 'all' ? 'active' : ''}
                disabled={exporting}
                onClick={() => setRangeMode('all')}
              >
                {t('export.rangeProject')}
              </button>
              <button
                className={rangeMode === 'selection' ? 'active' : ''}
                disabled={exporting}
                onClick={() => setRangeMode('selection')}
              >
                {t('export.rangeSelection')}
              </button>
              {hasInOut && (
                <button
                  className={rangeMode === 'inout' ? 'active' : ''}
                  disabled={exporting}
                  onClick={() => setRangeMode('inout')}
                >
                  {t('export.rangeInOut')}
                </button>
              )}
            </div>
            {rangeMode === 'selection' && (
              <div style={{ flexBasis: '100%', textAlign: 'right', fontSize: 11, color: hasSelection ? 'var(--text-dim)' : 'var(--warn, #f59e0b)' }}>
                {hasSelection
                  ? t('export.rangeSelectionHint', {
                      n: selectedClipIds.length || 1,
                      dur: `${exportDuration.toFixed(1)}s`,
                    })
                  : t('export.rangeSelectionEmpty')}
              </div>
            )}
          </div>

          {/* Quick Resolution Shortcuts (720p, 680p, 480p, etc.) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: '9px 11px',
              borderRadius: 10,
              background: 'var(--bg-elev)',
              border: '1px solid var(--border)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: 'var(--text)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <SlidersHorizontal size={12} color="var(--accent)" />
                {t('export.quickResolutions')}
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontFamily: "'JetBrains Mono', monospace",
                  color: 'var(--text-muted)',
                }}
              >
                {project.width >= project.height ? 'Horizontal' : 'Vertical'} ({project.width}×{project.height})
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {QUICK_EXPORT_RESOLUTIONS.map((opt) => {
                const dims = scaleDimensionsForShortSide(project.width, project.height, opt.shortSide);
                const isSelected = !audioOnly && width === dims.width && height === dims.height;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={exporting}
                    className={`btn sm ${isSelected ? 'primary' : ''}`}
                    onClick={() => applyQuickResolution(opt)}
                    title={`${opt.label} (${dims.width}×${dims.height})`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontWeight: 700,
                    }}
                  >
                    <span>{opt.label}</span>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 500,
                        opacity: isSelected ? 0.92 : 0.72,
                        fontFamily: "'JetBrains Mono', monospace",
                      }}
                    >
                      {dims.width}×{dims.height}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Preset Cards Grid */}
          {category === 'custom' ? (
            customPresets.length === 0 ? (
              <div
                style={{
                  padding: '18px 14px',
                  borderRadius: 11,
                  background: 'var(--bg-elev)',
                  border: '1px dashed var(--border)',
                  color: 'var(--text-muted)',
                  fontSize: 12.5,
                  textAlign: 'center',
                }}
              >
                {t('export.customPresetsEmpty')}
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(205px, 1fr))',
                  gap: 9,
                }}
              >
                {customPresets.map((preset) => {
                  const active = selectedPresetId === preset.id;
                  return (
                    <div
                      key={preset.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                        padding: 11,
                        borderRadius: 11,
                        background: active
                          ? 'color-mix(in srgb, var(--accent) 15%, var(--bg-elev))'
                          : 'var(--bg-elev)',
                        border: active
                          ? '1.5px solid var(--accent)'
                          : '1px solid var(--border)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <button
                          type="button"
                          disabled={exporting}
                          onClick={() => applyCustomPreset(preset)}
                          style={{
                            flex: 1,
                            background: 'transparent',
                            border: 'none',
                            padding: 0,
                            textAlign: 'left',
                            color: 'inherit',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            minWidth: 0,
                          }}
                        >
                          <Bookmark size={13} color="var(--accent)" style={{ flexShrink: 0 }} />
                          <strong
                            style={{
                              fontSize: 12.5,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {preset.name}
                          </strong>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 22, height: 22 }}
                          disabled={exporting}
                          onClick={() => handleDeleteCustomPreset(preset.id)}
                          aria-label={t('common.delete')}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => applyCustomPreset(preset)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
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
                        {preset.targetSizeMb ? <span>• {preset.targetSizeMb}MB</span> : null}
                      </button>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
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
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <PlatformBadge presetId={preset.id} />
                        <strong style={{ fontSize: 12.5 }}>{preset.name}</strong>
                      </span>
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
          )}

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

              {/* Save current settings as a reusable custom preset */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  marginTop: 2,
                }}
              >
                <input
                  className="input"
                  type="text"
                  disabled={exporting}
                  value={customPresetName}
                  placeholder={t('export.customPresetPlaceholder')}
                  onChange={(e) => setCustomPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveCustomPreset();
                    }
                  }}
                  style={{ flex: 1, minWidth: 0 }}
                />
                <button
                  type="button"
                  className="btn sm"
                  disabled={exporting}
                  onClick={handleSaveCustomPreset}
                  style={{ flexShrink: 0 }}
                >
                  <Plus size={13} /> {t('export.saveCustomPreset')}
                </button>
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
                  <Layers size={13} color="var(--accent)" />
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

              {!completedFile && eta && (
                <div className="export-eta">
                  <div className="segmented export-eta-mode" role="group" aria-label={t('export.etaMode')}>
                    <button className={etaMode === 'down' ? 'active' : ''} onClick={() => toggleEtaMode('down')}>
                      <Hourglass size={12} /> {t('export.etaDown')}
                    </button>
                    <button className={etaMode === 'up' ? 'active' : ''} onClick={() => toggleEtaMode('up')}>
                      <Timer size={12} /> {t('export.etaUp')}
                    </button>
                  </div>
                  <strong className="export-eta-clock">
                    {etaMode === 'up'
                      ? formatClock(eta.elapsed)
                      : eta.remaining === null
                        ? '–:––'
                        : `~${formatClock(eta.remaining)}`}
                  </strong>
                  <span className="export-eta-detail">
                    {etaMode === 'up'
                      ? eta.remaining === null
                        ? t('export.etaCalculating')
                        : t('export.etaLeft', { time: formatClock(eta.remaining) })
                      : t('export.etaElapsed', { time: formatClock(eta.elapsed) })}
                    {eta.remaining !== null &&
                      ` · ${t('export.etaFinishAt', {
                        time: new Date(Date.now() + eta.remaining * 1000).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      })}`}
                    {eta.speed !== null && eta.speed > 0 && ` · ${eta.speed.toFixed(1).replace('.', ',')}× ${t('export.etaRealtime')}`}
                  </span>
                </div>
              )}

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
                    <HardDrive size={14} />{' '}
                    {isAndroid() && completedFile.path
                      ? t('export.savedGallery', { path: completedFile.path })
                      : completedFile.path || completedFile.name}
                    {completedFile.sizeMb !== undefined && ` (${completedFile.sizeMb} MB)`}
                  </span>

                  {isAndroid() ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {completedFile.androidUri && (
                        <>
                          <button
                            type="button"
                            className="btn sm primary"
                            onClick={() =>
                              openAndroidExportedFile(
                                completedFile.androidUri!,
                                completedFile.mimeType || 'video/mp4',
                              )
                            }
                          >
                            <ExternalLink size={13} /> {t('export.openVideo')}
                          </button>
                          <button
                            type="button"
                            className="btn sm"
                            onClick={() =>
                              shareAndroidExportedFile(
                                completedFile.androidUri!,
                                completedFile.mimeType || 'video/mp4',
                              )
                            }
                          >
                            <Share2 size={13} /> {t('export.shareVideo')}
                          </button>
                        </>
                      )}
                      {completedFile.blob && (
                        <button
                          type="button"
                          className="btn sm"
                          disabled={savingAndroidCopy}
                          onClick={() => void handleSaveAndroidCopy()}
                        >
                          <Download size={13} />{' '}
                          {savingAndroidCopy ? t('export.savingGallery') : t('export.saveAgain')}
                        </button>
                      )}
                    </div>
                  ) : (
                    completedFile.url && (
                      <a
                        href={completedFile.url}
                        download={completedFile.name}
                        className="btn sm primary"
                        style={{ textDecoration: 'none' }}
                      >
                        <Download size={13} /> {t('common.download')}
                      </a>
                    )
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
