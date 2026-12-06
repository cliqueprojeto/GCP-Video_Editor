import React from 'react';
import { Gauge } from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { useT } from '../i18n';

/**
 * Blocking progress dialog shown while imported videos are converted into light editing copies.
 * Conversion finishes before the first cut, so playback never competes with FFmpeg for the CPU.
 */
export const MediaPrepOverlay: React.FC = () => {
  const { t } = useT();
  const prep = useEditorStore((s) => s.mediaPrep);
  const percent = useEditorStore((s) => (s.mediaPrep ? s.transcodingAssets[s.mediaPrep.assetId] ?? 0 : 0));
  const sendToBackground = useEditorStore((s) => s.sendMediaPrepToBackground);
  const hw = useEditorStore((s) => s.hardwareDetected);
  if (!prep) return null;

  const overall = Math.min(100, Math.round(((prep.done + percent / 100) / Math.max(1, prep.total)) * 100));
  const label = `${t('prep.title')} — ${overall}%`;

  if (prep.background) {
    return (
      <div className="media-prep-chip" role="status" aria-live="polite">
        <Gauge size={13} />
        <span>{label}</span>
        <div className="media-prep-bar"><div style={{ width: `${overall}%` }} /></div>
      </div>
    );
  }

  const ramGb = hw.totalRamMb ? Math.round(hw.totalRamMb / 1024) : null;
  return (
    <div className="modal-backdrop media-prep-backdrop">
      <div className="modal-card media-prep-card" role="dialog" aria-modal="true" aria-label={t('prep.title')}>
        <div className="media-prep-head">
          <Gauge size={20} color="var(--accent)" />
          <div>
            <h2>{t('prep.title')}</h2>
            <p>{t('prep.subtitle')}</p>
          </div>
        </div>

        <div className="media-prep-file">
          <span title={prep.name}>{prep.name}</span>
          <strong>{percent}%</strong>
        </div>
        <div className="media-prep-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={overall}>
          <div style={{ width: `${overall}%` }} />
        </div>
        <div className="media-prep-meta">
          <span>{t('prep.count', { current: Math.min(prep.total, prep.done + 1), total: prep.total })}</span>
          <span>
            {t('prep.profile', { height: prep.height })}
            {ramGb ? ` · ${ramGb} GB RAM` : ''}
            {` · ${hw.cpuThreads} threads`}
            {hw.gpuEncoders[0] ? ` · ${hw.gpuEncoders[0]}` : ''}
          </span>
        </div>

        <p className="media-prep-note">{t('prep.note')}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn sm" onClick={sendToBackground}>
            {t('prep.background')}
          </button>
        </div>
      </div>
    </div>
  );
};
