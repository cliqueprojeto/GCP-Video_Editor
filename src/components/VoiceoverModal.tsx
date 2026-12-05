import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  CheckCircle2,
  Mic,
  MicOff,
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

function formatTimer(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export const VoiceoverModal: React.FC = () => {
  const { t } = useT();
  const open = useUiStore((s) => s.voiceoverOpen);
  const playhead = useEditorStore((s) => s.playhead);
  const existingVoCount = useEditorStore(
    (s) => s.project.clips.filter((c) => c.kind === 'voiceover').length,
  );
  const addVoiceoverClip = useEditorStore((s) => s.addVoiceoverClip);

  const recorderRef = useRef<VoiceoverRecorder | null>(null);
  const startPlayheadRef = useRef<number>(0);
  const recStartPerfRef = useRef<number>(0);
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
  const [finalizing, setFinalizing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [vuLevel, setVuLevel] = useState(0);
  const [vuDb, setVuDb] = useState(-60);
  const [peakHold, setPeakHold] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
        const list = await getRecorder().listAudioInputs(requestLabels);
        setDevices(list);
        if (list.length > 0) {
          setSelectedDeviceId((prev) => {
            if (list.some((d) => d.deviceId === prev)) return prev;
            // Prefer external USB/XLR interface if detected, otherwise default/first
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
    [getRecorder, t],
  );

  // Refresh device list when modal opens
  useEffect(() => {
    if (!open) return;
    setClipName(`Narração ${existingVoCount + 1}`);
    setElapsedSec(0);
    setVuLevel(0);
    setVuDb(-60);
    setPeakHold(0);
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

  // Smooth peak hold decay
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => {
      setPeakHold((prev) => Math.max(0, prev - 0.03));
    }, 120);
    return () => window.clearInterval(id);
  }, [recording]);

  if (!open) return null;

  const selectedDevice = devices.find((d) => d.deviceId === selectedDeviceId);
  const isClipping = vuDb > -3.5;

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

      recStartPerfRef.current = performance.now();
      setElapsedSec(0);
      setRecording(true);

      if (syncPlayback) {
        useEditorStore.getState().setPlaying(true);
      }

      timerIntervalRef.current = window.setInterval(() => {
        const sec = (performance.now() - recStartPerfRef.current) / 1000;
        setElapsedSec(sec);
      }, 60);
    } catch (err) {
      setRecording(false);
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
      setFinalizing(false);
      setVuLevel(0);
      setVuDb(-60);
      useUiStore.getState().openModal('voiceover', false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      toast(msg, 'error');
      setRecording(false);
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
      setElapsedSec(0);
      setVuLevel(0);
      setVuDb(-60);
      setPeakHold(0);
    }
    if (closeAfter) {
      useUiStore.getState().openModal('voiceover', false);
    }
  };

  const handleBackdropClose = () => {
    if (recording || countdown !== null || finalizing) return;
    void handleCancel(true);
  };

  const vuPct = Math.min(100, Math.max(0, Math.round(vuLevel * 100)));
  const peakPct = Math.min(100, Math.max(0, Math.round(peakHold * 100)));

  return (
    <div className="modal-backdrop" onClick={handleBackdropClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 620 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>
            <Mic size={18} color="var(--danger)" /> {t('voiceover.title')}
          </h2>
          <button
            className="icon-btn"
            onClick={() => void handleCancel(true)}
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
            {t('voiceover.subtitle')}
          </p>

          {/* Audio Input / USB-XLR Interface Selector */}
          <div className="prop-group">
            <div className="prop-group-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Usb size={13} color="var(--accent)" /> {t('voiceover.device')}
              </span>
              <button
                className="btn sm"
                disabled={loadingDevices || recording}
                onClick={() => void loadDevices(true)}
              >
                <RefreshCw
                  size={12}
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
                  padding: '10px 12px',
                  borderRadius: 9,
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-muted)',
                  fontSize: 12,
                }}
              >
                <MicOff size={15} color="var(--gold)" />
                <span>{t('voiceover.noMic')}</span>
              </div>
            ) : (
              <select
                className="select"
                value={selectedDeviceId}
                disabled={recording || countdown !== null}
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

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <small style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                {t('voiceover.externalHint')}
              </small>
              {selectedDevice?.isExternal && (
                <span className="gpu-chip">
                  <Usb size={11} /> Interface USB/XLR
                </span>
              )}
            </div>
          </div>

          {/* Clip Name & Recording Options */}
          <div className="prop-group">
            <div className="field" style={{ marginBottom: 4 }}>
              <label>{t('inspector.clipName')}</label>
              <input
                className="input"
                type="text"
                value={clipName}
                disabled={recording}
                onChange={(e) => setClipName(e.target.value)}
                placeholder="Narração 1"
              />
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '6px 8px',
                borderRadius: 8,
                background: 'var(--panel)',
                border: '1px solid var(--border)',
                cursor: recording ? 'not-allowed' : 'pointer',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <Timer size={14} color="var(--gold)" /> {t('voiceover.countdown')} (3-2-1)
              </span>
              <input
                type="checkbox"
                checked={useCountdown}
                disabled={recording || countdown !== null}
                onChange={(e) => setUseCountdown(e.target.checked)}
              />
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '6px 8px',
                borderRadius: 8,
                background: 'var(--panel)',
                border: '1px solid var(--border)',
                cursor: recording ? 'not-allowed' : 'pointer',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <Play size={14} color="var(--accent)" /> {t('voiceover.liveSync')}
              </span>
              <input
                type="checkbox"
                checked={syncPlayback}
                disabled={recording || countdown !== null}
                onChange={(e) => setSyncPlayback(e.target.checked)}
              />
            </label>
          </div>

          {/* Live VU Peak Meter & Timer Console */}
          <div
            className="prop-group"
            style={{
              background: recording
                ? 'color-mix(in srgb, var(--danger) 8%, var(--bg-elev))'
                : 'var(--bg-elev)',
              borderColor: recording
                ? 'color-mix(in srgb, var(--danger) 48%, var(--border))'
                : 'var(--border)',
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: recording
                      ? 'var(--danger)'
                      : countdown !== null
                        ? 'var(--gold)'
                        : 'var(--ok)',
                    boxShadow: recording ? '0 0 10px var(--danger)' : 'none',
                  }}
                />
                <span style={{ fontWeight: 700, fontSize: 12.5 }}>
                  {countdown !== null
                    ? `Preparando... ${countdown}`
                    : recording
                      ? t('voiceover.recording')
                      : t('voiceover.ready')}
                </span>
              </div>

              <div
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 22,
                  fontWeight: 800,
                  letterSpacing: '0.03em',
                  color: recording ? '#fb7185' : 'var(--accent)',
                }}
              >
                {formatTimer(elapsedSec)}
              </div>
            </div>

            {/* Big Countdown Overlay if active */}
            {countdown !== null && (
              <div
                style={{
                  display: 'grid',
                  placeItems: 'center',
                  padding: '14px 0',
                  borderRadius: 10,
                  background: 'var(--bg)',
                  border: '1px solid var(--gold)',
                }}
              >
                <div
                  style={{
                    fontSize: 48,
                    fontWeight: 900,
                    lineHeight: 1,
                    color: 'var(--gold)',
                    fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  {countdown}
                </div>
              </div>
            )}

            {/* Real-time VU Peak Meter */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 11.5,
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    color: 'var(--text-muted)',
                  }}
                >
                  <Volume2 size={13} /> {t('voiceover.levelMeter')}
                </span>
                <span
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontWeight: 700,
                    color: isClipping ? 'var(--danger)' : 'var(--text)',
                  }}
                >
                  {vuDb <= -59.5 ? '-∞ dB' : `${vuDb.toFixed(1)} dB`}
                </span>
              </div>

              <div className="vu-meter" style={{ position: 'relative' }}>
                <div
                  className="vu-fill"
                  style={{ width: `${vuPct}%` }}
                />
                {peakPct > 2 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${peakPct}%`,
                      width: 2,
                      background: '#ffffff',
                      boxShadow: '0 0 6px rgba(255,255,255,0.8)',
                    }}
                  />
                )}
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 10,
                  fontFamily: "'JetBrains Mono', monospace",
                  color: 'var(--text-muted)',
                }}
              >
                <span>-60</span>
                <span>-36</span>
                <span>-18</span>
                <span>-6</span>
                <span>0 dB</span>
              </div>
            </div>

            {isClipping && recording && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 9px',
                  borderRadius: 8,
                  background: 'color-mix(in srgb, var(--danger) 16%, var(--bg))',
                  color: '#fda4af',
                  fontSize: 11.5,
                  fontWeight: 600,
                }}
              >
                <AlertTriangle size={14} /> {t('voiceover.peakWarning')}
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 11.5,
                color: 'var(--text-muted)',
                paddingTop: 2,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <AudioWaveform size={13} color="var(--ok)" />
                {t('timeline.playhead')}:{' '}
                <strong style={{ color: 'var(--text)', fontFamily: "'JetBrains Mono', monospace" }}>
                  {formatTimer(recording ? startPlayheadRef.current : playhead)}
                </strong>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--ok)' }}>
                <CheckCircle2 size={12} /> DSP Voz + Redução de Ruído ativos
              </span>
            </div>
          </div>

          {errorMsg && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 9,
                background: 'color-mix(in srgb, var(--danger) 16%, var(--bg))',
                border: '1px solid color-mix(in srgb, var(--danger) 50%, transparent)',
                color: '#fda4af',
                fontSize: 12,
              }}
            >
              {errorMsg}
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            className="btn"
            disabled={finalizing}
            onClick={() => void handleCancel(true)}
          >
            {recording ? (
              <>
                <Trash2 size={14} /> {t('voiceover.discard')}
              </>
            ) : (
              t('common.cancel')
            )}
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            {countdown !== null && (
              <button
                className="btn danger"
                onClick={() => void handleCancel(false)}
              >
                {t('common.cancel')}
              </button>
            )}

            {!recording ? (
              <button
                className="btn danger"
                disabled={countdown !== null || finalizing}
                onClick={handleStart}
                style={{
                  background: 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)',
                  color: '#ffffff',
                  borderColor: 'transparent',
                }}
              >
                <Mic size={15} /> {t('voiceover.record')}
              </button>
            ) : (
              <button
                className="btn primary"
                disabled={finalizing}
                onClick={() => void handleStopAndInsert()}
              >
                <Square size={14} fill="currentColor" />{' '}
                {finalizing ? t('common.loading') : t('voiceover.stop')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
