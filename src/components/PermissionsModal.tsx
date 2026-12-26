import React, { useEffect, useState } from 'react';
import { Bell, Camera, FolderOpen, Mic, ShieldCheck } from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { checkPermissions, nativeAllGranted, requestAllPermissions } from '../lib/permissions';
import { isAndroid, isMacDesktop } from '../lib/platform';
import { PermissionRows } from './PermissionRows';
import { toast } from '../store/uiStore';
import { useT } from '../i18n';

export const PermissionsModal: React.FC = () => {
  const { t } = useT();
  const perms = useEditorStore((s) => s.settings.permissions);
  const updatePermissions = useEditorStore((s) => s.updatePermissions);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isMacDesktop()) {
      if (perms.macGuide) return;
      const timer = setTimeout(() => {
        checkPermissions()
          .then((live) => {
            if (live.mic === 'prompt' || live.camera === 'prompt') setOpen(true);
          })
          .catch(() => undefined);
      }, 900);
      return () => clearTimeout(timer);
    }
    if (perms.asked) return;
    if (nativeAllGranted()) {
      updatePermissions({
        asked: true,
        mic: 'granted',
        camera: 'granted',
        media: 'granted',
        notify: 'granted',
      });
      return;
    }
    // On Android show immediately so all permissions are requested cleanly on first install
    const delay = isAndroid() ? 450 : 1800;
    const timer = setTimeout(() => {
      if (isAndroid()) setOpen(true);
    }, delay);
    return () => clearTimeout(timer);
  }, [perms.asked, perms.macGuide, updatePermissions]);

  if (!open) return null;

  if (isMacDesktop()) {
    const close = () => {
      updatePermissions({ macGuide: true });
      setOpen(false);
    };
    return (
      <div className="modal-backdrop">
        <div className="modal-card" role="dialog" aria-label={t('perm.macTitle')} style={{ maxWidth: 560 }}>
          <div className="modal-header">
            <h2>
              <ShieldCheck size={18} color="var(--accent)" /> {t('perm.macTitle')}
            </h2>
          </div>
          <div className="modal-content" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('perm.macIntro')}</p>
            <PermissionRows />
          </div>
          <div className="modal-footer">
            <button className="btn" onClick={close}>
              {t('perm.later')}
            </button>
            <button className="btn primary" onClick={close}>
              {t('perm.done')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleAllowAll = async () => {
    setBusy(true);
    updatePermissions({ asked: true });
    const result = await requestAllPermissions();
    updatePermissions({
      asked: true,
      mic: result.mic,
      camera: result.camera,
      media: result.media,
      notify: result.notify,
    });
    setBusy(false);
    setOpen(false);
    toast(t('perm.allConfigured'), 'ok');
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <h2>
            <ShieldCheck size={18} color="var(--accent)" /> {t('perm.title')}
          </h2>
        </div>
        <div className="modal-content" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>{t('perm.intro')}</p>

          <div className="prop-group">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Mic size={18} color="var(--accent)" />
              <div>
                <strong>{t('perm.mic')}</strong>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('perm.micDesc')}</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <FolderOpen size={18} color="var(--gold)" />
              <div>
                <strong>{t('perm.media')}</strong>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('perm.mediaDesc')}</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Camera size={18} color="var(--ok)" />
              <div>
                <strong>{t('perm.camera')}</strong>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('perm.cameraDesc')}</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Bell size={18} color="var(--pink)" />
              <div>
                <strong>{t('perm.notify')}</strong>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('perm.notifyDesc')}</div>
              </div>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button
            className="btn"
            onClick={() => {
              updatePermissions({ asked: true });
              setOpen(false);
            }}
          >
            {t('perm.later')}
          </button>
          <button className="btn primary" disabled={busy} onClick={handleAllowAll}>
            <ShieldCheck size={15} /> {t('perm.allowAll')}
          </button>
        </div>
      </div>
    </div>
  );
};
