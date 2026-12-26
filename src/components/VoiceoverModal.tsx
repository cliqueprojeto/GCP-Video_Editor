import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  CheckCircle2,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  Square,
  Timer,
  Trash2,
  Usb,
  Volume2,
  X,
} from 'lucide-react';
import {
  VoiceoverRecorder,
  type AudioInputDevice,
} from '../lib/audioEngine';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore } from '../store/uiStore';
import { useT } from '../i18n';
import { allowPermission, checkPermissions } from '../lib/permissions';
import { isMacDesktop } from '../lib/platform';

function formatTimer(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export const VoiceoverModal: React.FC = () => {
  const { t, lang } = useT();
  const open = useUiStore((s) => s.voiceoverOpen);
  const playhead = useEditorStore((s) => s.playhead);
  const existingVoCount = useEditorStore(
    (s) => s.project.clips.filter((c) => c.kind === 'voiceover').length,
  );
  const addVoiceoverClip = useEditorStore((s) => s.addVoiceoverClip);

  const recorderRef = useRef<VoiceoverRecorder | null>(null);
  const startPlayheadRef = useRef<number>(0);
  const timerIntervalRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  const [devices, setDevices] = useState<AudioInputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('default');
  const [loadingDevices, setLoadingDevices] = useState(false);

  const [useCountdown, setUseCountdown] = useState(true);
  const [syncPlayback, setSyncPlayback] = useState(true);
  const [clipName, setClipName] = useState('');

  const [countdown, setCountdown] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [vuLevel, setVuLevel] = useState(0);
  const [vuDb, setVuDb] = useState(-60);
  const [peakHold, setPeakHold] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [micBlocked, setMicBlocked] = useState(false);

  /** macOS: the app asks first, so the system question shows up before the countdown. */
  const ensureMic = useCallback(async (): Promise<boolean> => {
    if (!isMacDesktop()) return true;
    let mic = (await checkPermissions()).mic;
    if (mic === 'prompt') mic = await allowPermission('mic');
    setMicBlocked(mic !== 'granted');
    return mic === 'granted';
  }, []);

  const getRecorder = useCallback((): VoiceoverRecorder => {
    if (!recorderRef.current) {
      recorderRef.current = new VoiceoverRecorder();
    }
    return recorderRef.current;
  }, []);

  const clearTimers = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const loadDevices = useCallback(
    async (requestLabels = false) => {
      setLoadingDevices(true);
      setErrorMsg(null);
      try {
        if (!(await ensureMic())) {
          setDevices([]);
          return;
        }
        const list = await getRecorder().listAudioInputs(requestLabels);
        setDevices(list);
        if (list.length > 0) {
          setSelectedDeviceId((prev) => {
            if (list.some((d) => d.deviceId === prev)) return prev;
            const ext = list.find((d) => d.isExternal);
            return ext?.deviceId ?? list[0].deviceId;
          });
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : t('voiceover.permissionNeeded'),
        );
      } finally {
        setLoadingDevices(false);
      }
    },
    [ensureMic, getRecorder, t],
  );

  // Refresh device list when dock opens
  useEffect(() => {
    if (!open) return;
    setClipName(`Narração ${existingVoCount + 1}`);
    setElapsedSec(0);
    setVuLevel(0);
    setVuDb(-60);
    setPeakHold(0);
    setPaused(false);
    setErrorMsg(null);
    void loadDevices(true);

    return () => {
      clearTimers();
      if (recorderRef.current?.isRecording()) {
        void recorderRef.current.cancel();
      }
      useEditorStore.getState().setPlaying(false);
    };
  }, [open, existingVoCount, loadDevices, clearTimers]);

  // Turned on in System Settings: go on without asking the person to click again
  useEffect(() => {
    if (!open || !micBlocked) return;
    const id = window.setInterval(() => {
      void checkPermissions().then(({ mic }) => {
        if (mic !== 'granted') return;
        setMicBlocked(false);
        void loadDevices(true);
      });
    }, 1200);
    return () => window.clearInterval(id);
  }, [open, micBlocked, loadDevices]);

  // Smooth peak hold decay
  useEffect(() => {
    if (!recording || paused) return;
    const id = window.setInterval(() => {
      setPeakHold((prev) => Math.max(0, prev - 0.03));
    }, 120);
    return () => window.clearInterval(id);
  }, [recording, paused]);

  if (!open) return null;

  const selectedDevice = devices.find((d) => d.deviceId === selectedDeviceId);
  const isClipping = vuDb > -3.5;

  const lblPause = lang === 'en' ? 'Pause' : lang === 'es' ? 'Pausar' : 'Pausar';
  const lblResume = lang === 'en' ? 'Resume' : lang === 'es' ? 'Reanudar' : 'Retomar';
  const lblPaused = lang === 'en' ? 'PAUSED' : lang === 'es' ? 'PAUSADO' : 'PAUSADO';
  const lblRecBadge = lang === 'en' ? 'RECORDING' : lang === 'es' ? 'GRABANDO' : 'GRAVANDO';
  const lblStopShort = lang === 'en' ? 'Stop' : lang === 'es' ? 'Detener' : 'Parar';

  const beginActualRecording = async () => {
    setErrorMsg(null);
    const recorder = getRecorder();
    startPlayheadRef.current = useEditorStore.getState().playhead;

    try {
      await recorder.start(selectedDeviceId || undefined, (level, db) => {
        setVuLevel(level);
        setVuDb(db);
        setPeakHold((prev) => (level > prev ? level : prev));
      });

      setElapsedSec(0);
      setPaused(false);
      setRecording(true);

      if (syncPlayback) {
        useEditorStore.getState().setPlaying(true);
      }

      timerIntervalRef.current = window.setInterval(() => {
        setElapsedSec(recorder.getElapsedSeconds());
      }, 60);
    } catch (err) {
      setRecording(false);
      setPaused(false);
      useEditorStore.getState().setPlaying(false);
      const msg =
        err instanceof Error ? err.message : t('voiceover.permissionNeeded');
      setErrorMsg(msg);
      toast(msg, 'error');
    }
  };

  const handleStart = () => {
    if (recording || countdown !== null || finalizing) return;
    setErrorMsg(null);
    startPlayheadRef.current = useEditorStore.getState().playhead;

    if (!useCountdown) {
      void beginActualRecording();
      return;
    }

    let step = 3;
    setCountdown(step);
    countdownTimerRef.current = window.setInterval(() => {
      step -= 1;
      if (step <= 0) {
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdown(null);
        void beginActualRecording();
      } else {
        setCountdown(step);
      }
    }, 1000);
  };

  const handleTogglePause = () => {
    if (!recording || finalizing) return;
    const recorder = getRecorder();
    if (!paused) {
      if (recorder.pause()) {
        setPaused(true);
        if (syncPlayback) {
          useEditorStore.getState().setPlaying(false);
        }
      }
    } else {
      if (recorder.resume()) {
        setPaused(false);
        if (syncPlayback) {
          useEditorStore.getState().setPlaying(true);
        }
      }
    }
  };

  const handleStopAndInsert = async () => {
    if (!recording || finalizing) return;
    setFinalizing(true);
    clearTimers();
    if (syncPlayback) {
      useEditorStore.getState().setPlaying(false);
    }

    try {
      const result = await getRecorder().stop();
      const finalName = clipName.trim() || `Narração ${existingVoCount + 1}`;
      addVoiceoverClip(
        result.url,
        result.duration,
        result.waveform,
        finalName,
        startPlayheadRef.current,
      );
      toast(t('toast.voiceoverAdded'), 'ok');
      setRecording(false);
      setPaused(false);
      setFinalizing(false);
      setVuLevel(0);
      setVuDb(-60);
      useUiStore.getState().openModal('voiceover', false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      toast(msg, 'error');
      setRecording(false);
      setPaused(false);
      setFinalizing(false);
    }
  };

  const handleCancel = async (closeAfter = false) => {
    clearTimers();
    setCountdown(null);
    if (recording) {
      if (syncPlayback) {
        useEditorStore.getState().setPlaying(false);
        useEditorStore.getState().setPlayhead(startPlayheadRef.current);
      }
      await getRecorder().cancel();
      setRecording(false);
      setPaused(false);
      setElapsedSec(0);
      setVuLevel(0);
      setVuDb(-60);
      setPeakHold(0);
    }
    if (closeAfter) {
      useUiStore.getState().openModal('voiceover', false);
    }
  };

  const vuPct = Math.min(100, Math.max(0, Math.round(vuLevel * 100)));
  const peakPct = Math.min(100, Math.max(0, Math.round(peakHold * 100)));

  // 1) Non-blocking countdown bar (video stays 100% visible!)
  if (countdown !== null) {
    return (
      <div className="vo-countdown-pill" role="status" aria-live="polite">
        <Timer size={18} color="var(--gold)" />
        <span style={{ fontSize: 13, fontWeight: 700 }}>
          {lang === 'en' ? 'Starting voiceover in' : lang === 'es' ? 'Iniciando narración en' : 'Iniciando narração em'}
        </span>
        <span
          style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 28,
            fontWeight: 900,
            color: 'var(--gold)',
            minWidth: 28,
            textAlign: 'center',
          }}
        >
          {countdown}
        </span>
        <button
          type="button"
          className="btn sm danger"
          onClick={() => void handleCancel(false)}
        >
          {t('common.cancel')}
        </button>
      </div>
    );
  }

  // 2) Strategic Live Recording Bar (floating at top-center while video plays live below!)
  if (recording) {
    return (
      <div
        className={`vo-rec-bar ${paused ? 'paused' : ''}`}
        role="region"
        aria-label={t('voiceover.title')}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span className="vo-rec-dot" />
          <span
            style={{
              fontSize: 11,
              fontWeight: 900,
              letterSpacing: '0.07em',
              padding: '2px 8px',
              borderRadius: 99,
              background: paused ? 'rgba(245, 185, 66, 0.22)' : 'rgba(244, 63, 94, 0.24)',
              color: paused ? '#fcd34d' : '#fda4af',
              border: paused ? '1px solid rgba(245, 185, 66, 0.5)' : '1px solid rgba(244, 63, 94, 0.55)',
            }}
          >
            {paused ? lblPaused : lblRecBadge}
          </span>
          <span
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 19,
              fontWeight: 800,
              color: paused ? '#fcd34d' : '#fb7185',
              minWidth: 74,
            }}
          >
            {formatTimer(elapsedSec)}
          </span>
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-muted)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: 130,
            }}
            title={clipName}
          >
            {clipName || `Narração ${existingVoCount + 1}`}
          </span>
        </div>

        {/* Compact Live VU Meter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 130px', maxWidth: 200 }}>
          <Volume2 size={14} color={isClipping ? 'var(--danger)' : 'var(--accent)'} />
          <div className="vu-meter" style={{ position: 'relative', flex: 1, height: 8 }}>
            <div className="vu-fill" style={{ width: `${vuPct}%` }} />
            {peakPct > 2 && (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${peakPct}%`,
                  width: 2,
                  background: '#ffffff',
                }}
              />
            )}
          </div>
          <span
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 10.5,
              fontWeight: 700,
              color: isClipping ? 'var(--danger)' : 'var(--text-muted)',
              minWidth: 44,
              textAlign: 'right',
            }}
          >
            {vuDb <= -59.5 ? '-∞' : `${vuDb.toFixed(0)} dB`}
          </span>
        </div>

        {/* Strategic Controls: Pause/Resume, Stop & Insert, Discard */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className={`btn sm ${paused ? 'gold' : ''}`}
            disabled={finalizing}
            onClick={handleTogglePause}
            style={{
              minWidth: 92,
              justifyContent: 'center',
              fontWeight: 700,
              borderColor: paused ? 'var(--gold)' : 'rgba(255,255,255,0.22)',
            }}
          >
            {paused ? <Play size={13} fill="currentColor" /> : <Pause size={13} />}
            {paused ? lblResume : lblPause}
          </button>

          <button
            type="button"
            className="btn sm primary"
            disabled={finalizing}
            onClick={() => void handleStopAndInsert()}
            style={{
              minWidth: 96,
              justifyContent: 'center',
              fontWeight: 800,
              background: 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)',
              color: '#ffffff',
              borderColor: 'transparent',
            }}
          >
            <Square size={12} fill="currentColor" />
            {finalizing ? t('common.loading') : lblStopShort}
          </button>

          <button
            type="button"
            className="icon-btn"
            disabled={finalizing}
            onClick={() => void handleCancel(true)}
            title={t('voiceover.discard')}
            aria-label={t('voiceover.discard')}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    );
  }

  // 3) Non-blocking floating setup dock (bottom-right corner, video preview stays completely visible!)
  return (
    <div className="vo-floating-dock" role="dialog" aria-label={t('voiceover.title')}>
      <div className="modal-header" style={{ padding: '10px 14px' }}>
        <h2 style={{ fontSize: 14 }}>
          <Mic size={16} color="var(--danger)" /> {t('voiceover.title')}
        </h2>
        <button
          className="icon-btn"
          onClick={() => void handleCancel(true)}
          aria-label={t('common.close')}
        >
          <X size={15} />
        </button>
      </div>

      <div
        className="modal-content"
        style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '10px 14px' }}
      >
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 11.5, lineHeight: 1.4 }}>
          {t('voiceover.subtitle')}
        </p>

        {/* Audio Input / USB-XLR Interface Selector */}
        <div className="prop-group" style={{ padding: 10, gap: 7 }}>
          <div className="prop-group-title" style={{ marginBottom: 0 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Usb size={12} color="var(--accent)" /> {t('voiceover.device')}
            </span>
            <button
              className="btn sm"
              disabled={loadingDevices}
              onClick={() => void loadDevices(true)}
            >
              <RefreshCw
                size={11}
                style={
                  loadingDevices
                    ? { animation: 'vfxSpinSlow 1s linear infinite' }
                    : undefined
                }
              />{' '}
              {t('voiceover.refreshDevices')}
            </button>
          </div>

          {devices.length === 0 ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
                fontSize: 11.5,
              }}
            >
              <MicOff size={14} color="var(--gold)" />
              <span>{t(loadingDevices ? 'common.loading' : 'voiceover.noMic')}</span>
            </div>
          ) : (
            <select
              className="select"
              style={{ padding: '6px 8px', fontSize: 12 }}
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
            >
              {devices.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.isExternal ? '🎛 [USB/XLR] ' : '🎙 '}
                  {dev.label || t('voiceover.defaultDevice')}
                </option>
              ))}
            </select>
          )}

          {selectedDevice?.isExternal && (
            <span className="gpu-chip" style={{ alignSelf: 'flex-start' }}>
              <Usb size={11} /> Interface USB/XLR
            </span>
          )}
        </div>

        {/* Clip Name & Recording Options */}
        <div className="prop-group" style={{ padding: 10, gap: 7 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label style={{ fontSize: 11 }}>{t('inspector.clipName')}</label>
            <input
              className="input"
              style={{ padding: '6px 8px', fontSize: 12 }}
              type="text"
              value={clipName}
              onChange={(e) => setClipName(e.target.value)}
              placeholder="Narração 1"
            />
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '5px 8px',
              borderRadius: 7,
              background: 'var(--panel)',
              border: '1px solid var(--border)',
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Timer size={13} color="var(--gold)" /> {t('voiceover.countdown')} (3-2-1)
            </span>
            <input
              type="checkbox"
              checked={useCountdown}
              onChange={(e) => setUseCountdown(e.target.checked)}
            />
          </label>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '5px 8px',
              borderRadius: 7,
              background: 'var(--panel)',
              border: '1px solid var(--border)',
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Play size={13} color="var(--accent)" /> {t('voiceover.liveSync')}
            </span>
            <input
              type="checkbox"
              checked={syncPlayback}
              onChange={(e) => setSyncPlayback(e.target.checked)}
            />
          </label>
        </div>

        {/* Status strip */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            fontSize: 11,
            color: 'var(--text-muted)',
            padding: '0 2px',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <AudioWaveform size={12} color="var(--ok)" />
            {t('timeline.playhead')}:{' '}
            <strong style={{ color: 'var(--text)', fontFamily: "'JetBrains Mono', monospace" }}>
              {formatTimer(playhead)}
            </strong>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--ok)' }}>
            <CheckCircle2 size={11} /> DSP Voz ativo
          </span>
        </div>

        {micBlocked && (
          <div
            role="alert"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'color-mix(in srgb, var(--gold) 14%, var(--bg))',
              border: '1px solid color-mix(in srgb, var(--gold) 45%, transparent)',
              fontSize: 12,
            }}
          >
            <span>{t('voiceover.micBlocked')}</span>
            <button
              type="button"
              className="btn sm primary"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => void allowPermission('mic')}
            >
              <Mic size={13} /> {t('voiceover.allowMic')}
            </button>
          </div>
        )}

        {errorMsg && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 10px',
              borderRadius: 8,
              background: 'color-mix(in srgb, var(--danger) 16%, var(--bg))',
              border: '1px solid color-mix(in srgb, var(--danger) 50%, transparent)',
              color: '#fda4af',
              fontSize: 11.5,
            }}
          >
            <AlertTriangle size={14} /> {errorMsg}
          </div>
        )}
      </div>

      <div className="modal-footer" style={{ padding: '10px 14px', justifyContent: 'space-between' }}>
        <button className="btn sm" onClick={() => void handleCancel(true)}>
          {t('common.cancel')}
        </button>
        <button
          className="btn sm danger"
          disabled={finalizing || micBlocked}
          onClick={handleStart}
          style={{
            background: 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)',
            color: '#ffffff',
            borderColor: 'transparent',
            fontWeight: 700,
          }}
        >
          <Mic size={14} /> {t('voiceover.record')}
        </button>
      </div>
    </div>
  );
};
