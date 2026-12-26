import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Camera, CheckCircle2, ExternalLink, Mic, ShieldCheck } from 'lucide-react';
import {
  allowPermission,
  checkPermissions,
  type PermissionKind,
  type PermissionStatusMap,
} from '../lib/permissions';
import { useEditorStore } from '../store/editorStore';
import { useT } from '../i18n';

const ROWS: { kind: PermissionKind; icon: React.ReactNode }[] = [
  { kind: 'mic', icon: <Mic size={18} color="var(--accent)" /> },
  { kind: 'camera', icon: <Camera size={18} color="var(--ok)" /> },
  { kind: 'notify', icon: <Bell size={18} color="var(--pink)" /> },
];

/**
 * macOS permissions, one button each: the first click shows the system question, later ones open
 * the exact System Settings page. The list follows the system state while it is on screen.
 */
export const PermissionRows: React.FC = () => {
  const { t } = useT();
  const updatePermissions = useEditorStore((s) => s.updatePermissions);
  const [status, setStatus] = useState<PermissionStatusMap | null>(null);
  const [busy, setBusy] = useState<PermissionKind | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const live = await checkPermissions();
    setStatus((prev) => {
      const changed = !prev || ROWS.some(({ kind }) => prev[kind] !== live[kind]);
      return changed ? live : prev;
    });
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1200);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (status) updatePermissions(status);
  }, [status, updatePermissions]);

  const allow = async (kind: PermissionKind) => {
    setBusy(kind);
    // The notification question is a small banner that hides by itself, and hiding counts as a refusal.
    const question = kind === 'notify' ? 'perm.hintBanner' : 'perm.hintAnswer';
    setHint(t(status?.[kind] === 'denied' ? 'perm.hintSettings' : question));
    try {
      const result = await allowPermission(kind);
      setHint(result === 'granted' ? null : t('perm.hintSettings'));
    } catch (err) {
      setHint(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {ROWS.map(({ kind, icon }) => {
        const value = status?.[kind];
        return (
          <div
            key={kind}
            data-permission={kind}
            data-state={value}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--panel)',
              border: '1px solid var(--border)',
            }}
          >
            {icon}
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 13 }}>{t(`perm.${kind}`)}</strong>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t(`perm.${kind}Desc`)}</div>
            </div>
            {value === 'granted' ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--ok)',
                }}
              >
                <CheckCircle2 size={14} /> {t('settings.permGranted')}
              </span>
            ) : (
              <button
                className={`btn sm ${value === 'denied' ? '' : 'primary'}`}
                disabled={!value || busy !== null}
                onClick={() => void allow(kind)}
              >
                {value === 'denied' ? <ExternalLink size={13} /> : <ShieldCheck size={13} />}
                {t(value === 'denied' ? 'perm.openSettings' : 'perm.allow')}
              </button>
            )}
          </div>
        );
      })}
      <div role="status" style={{ minHeight: 18, fontSize: 12, color: 'var(--gold)' }}>
        {hint}
      </div>
    </div>
  );
};
