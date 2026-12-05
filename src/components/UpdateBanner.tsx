import { APP_VERSION } from '../lib/version';
import React, { useState } from 'react';
import { ArrowUpCircle, Download, ExternalLink, RefreshCw, X } from 'lucide-react';
import { useUiStore, toast } from '../store/uiStore';
import { downloadAndInstallUpdate, RELEASES_PAGE_URL } from '../lib/updater';
import { openUrl } from '../lib/platform';
import { useT } from '../i18n';

export const UpdateBanner: React.FC = () => {
  const { t } = useT();
  const release = useUiStore((s) => s.updateRelease);
  const dismissed = useUiStore((s) => s.updateDismissed);
  const setUpdateState = useUiStore((s) => s.setUpdateState);
  const [downloading, setDownloading] = useState(false);
  const [pct, setPct] = useState(0);

  if (!release || dismissed) return null;

  const handleInstall = async () => {
    if (!release.downloadUrl) {
      await openUrl(release.htmlUrl || RELEASES_PAGE_URL);
      return;
    }
    setDownloading(true);
    setPct(5);
    try {
      const checkPayload = release.rawResult ?? {
        currentVersion: APP_VERSION,
        latestVersion: release.version,
        hasUpdate: true,
        releaseUrl: release.htmlUrl || RELEASES_PAGE_URL,
        releaseNotes: release.notes,
        platform: { os: 'linux', arch: 'x86_64', package: release.packageKind || 'arch', version: APP_VERSION },
        asset: { name: release.fileName, browser_download_url: release.downloadUrl, size: 0 },
        sha256Asset: release.sha256Url
          ? { name: `${release.fileName}.sha256`, browser_download_url: release.sha256Url, size: 0 }
          : null,
        kind: release.packageKind || 'arch',
      };
      await downloadAndInstallUpdate(checkPayload, (p) => {
        if (p.total > 0) setPct(Math.round((p.received / p.total) * 100));
      });
      toast(t('update.installing'), 'ok');
    } catch (err) {
      toast(err instanceof Error ? err.message : t('update.error'), 'error');
      await openUrl(release.htmlUrl || RELEASES_PAGE_URL);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="update-banner">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <ArrowUpCircle size={15} color="var(--gold)" />
        <strong>
          {t('update.available')} v{release.version}
        </strong>
        <span style={{ color: 'var(--text-muted)' }}>— {t('update.noUninstall')}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {downloading ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--accent)', fontWeight: 700 }}>
            <RefreshCw size={13} className="spin" /> {pct}%
          </span>
        ) : (
          <button className="btn sm primary" onClick={handleInstall}>
            <Download size={13} /> {t('update.installNow')}
          </button>
        )}
        <button className="btn sm" onClick={() => openUrl(release.htmlUrl || RELEASES_PAGE_URL)}>
          <ExternalLink size={12} /> {t('update.notes')}
        </button>
        <button
          className="icon-btn"
          style={{ width: 24, height: 24 }}
          onClick={() => setUpdateState({ updateDismissed: true })}
          aria-label={t('common.close')}
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
};
