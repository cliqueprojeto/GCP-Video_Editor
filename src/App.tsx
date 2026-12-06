import React, { useEffect } from 'react';
import { Topbar } from './components/Topbar';
import { AssetPanel } from './components/AssetPanel';
import { PreviewStage } from './components/PreviewStage';
import { InspectorPanel } from './components/InspectorPanel';
import { Timeline } from './components/Timeline';
import { MobileWorkspace } from './components/MobileWorkspace';
import { SupportModal } from './components/SupportModal';
import { SettingsModal } from './components/SettingsModal';
import { ExportModal } from './components/ExportModal';
import { ProjectsModal } from './components/ProjectsModal';
import { AiStudioModal } from './components/AiStudioModal';
import { VoiceoverModal } from './components/VoiceoverModal';
import { PermissionsModal } from './components/PermissionsModal';
import { UpdateBanner } from './components/UpdateBanner';
import { useEditorStore } from './store/editorStore';
import { useUiStore, toast } from './store/uiStore';
import { matchShortcut } from './lib/shortcuts';
import { isAndroid, isTauri, takeLaunchFiles } from './lib/platform';
import { checkForUpdates } from './lib/updater';
import { useT } from './i18n';

declare global {
  interface Window {
    __gcpOpenFiles?: (paths: string[]) => void;
  }
}

export const App: React.FC = () => {
  const { t } = useT();
  const mode = useEditorStore((s) => s.settings.mode);
  const initApp = useEditorStore((s) => s.initApp);
  const importLocalPaths = useEditorStore((s) => s.importLocalPaths);

  const isMobile = useUiStore((s) => s.isMobile);
  const setViewport = useUiStore((s) => s.setViewport);
  const toasts = useUiStore((s) => s.toasts);
  const setUpdateState = useUiStore((s) => s.setUpdateState);

  // Initialize theme, language, hardware detection, "Open With" launch files, and update check
  useEffect(() => {
    initApp();

    // Restores the last project (IndexedDB) and rebuilds media URLs that died with the previous session.
    void useEditorStore
      .getState()
      .restoreLastSession()
      .then(() => {
        const missing = useEditorStore.getState().project.assets.filter((a) => a.missing);
        if (missing.length > 0) {
          toast(
            `${missing.length} mídia(s) não encontrada(s). Use "Reconectar" na aba Mídia para apontar o arquivo.`,
            'warn',
          );
        }
      });

    // Hardware detection with automatic GPU/RAM tuning, then 4K/incompatible media check.
    void useEditorStore
      .getState()
      .detectHardware()
      .then(() => {
        const st = useEditorStore.getState();
        for (const a of st.project.assets) {
          if (a.kind === 'video' && a.localPath && !a.proxyPath && a.transcoded) {
            void st.ensurePlayable(a.id, 'compat');
          }
        }
      });

    // Handle files opened via File Explorer "Abrir com", GCP-Capture-Studio-Desktop, or Android Intent
    void takeLaunchFiles().then(async (paths) => {
      if (paths.length > 0) {
        const count = await importLocalPaths(paths, true);
        if (count > 0) toast(t('toast.filesImported', { count }), 'ok');
      }
    });

    window.__gcpOpenFiles = (paths: string[]) => {
      if (Array.isArray(paths) && paths.length > 0) {
        void importLocalPaths(paths, true).then((count) => {
          if (count > 0) toast(t('toast.filesImported', { count }), 'ok');
        });
      }
    };

    // Listen for macOS / Tauri runtime open-files event
    let unlistenOpen: (() => void) | null = null;
    if (isTauri()) {
      import('@tauri-apps/api/event')
        .then(({ listen }) =>
          listen<string[]>('open-files', (ev) => {
            if (Array.isArray(ev.payload) && ev.payload.length > 0) {
              void importLocalPaths(ev.payload, true).then((count) => {
                if (count > 0) toast(t('toast.filesImported', { count }), 'ok');
              });
            }
          }),
        )
        .then((fn) => {
          unlistenOpen = fn;
        })
        .catch(() => {});
    }

    // Automatic GitHub Releases update check
    const autoCheck = useEditorStore.getState().settings.autoCheckUpdates;
    if (autoCheck) {
      setUpdateState({ updateChecking: true });
      void checkForUpdates()
        .then((res) => {
          if (res.hasUpdate) {
            setUpdateState({
              updateChecking: false,
              updateRelease: {
                version: res.latestVersion,
                tag: `v${res.latestVersion}`,
                notes: res.releaseNotes,
                downloadUrl: res.asset?.browser_download_url ?? '',
                sha256Url: res.sha256Asset?.browser_download_url ?? '',
                fileName: res.asset?.name ?? '',
                packageKind: res.kind,
                htmlUrl: res.releaseUrl,
                rawResult: res,
              },
            });
          } else {
            setUpdateState({ updateChecking: false });
          }
        })
        .catch(() => setUpdateState({ updateChecking: false }));
    }

    return () => {
      if (unlistenOpen) unlistenOpen();
    };
  }, [initApp, importLocalPaths, setUpdateState, t]);

  // Responsive Portrait/Landscape & Mobile/Android Detection
  useEffect(() => {
    const syncViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const mobile = isAndroid() || w < 900 || (w < 1024 && h < 560);
      setViewport(mobile, w > h);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
    };
  }, [setViewport]);

  // Global Customizable Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const state = useEditorStore.getState();
      const ui = useUiStore.getState();
      if (ui.settingsOpen) return;

      // Ctrl+G groups the multi-selection, Ctrl+Shift+G ungroups the selected clip.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (e.shiftKey) {
          if (state.ungroupClips()) toast(t('ctx.ungrouped'), 'ok');
        } else if (state.groupClips()) {
          toast(t('ctx.grouped'), 'ok');
        }
        return;
      }

      const action = matchShortcut(e, state.settings.shortcuts);
      if (!action) return;
      e.preventDefault();

      switch (action) {
        case 'playPause':
          state.togglePlay();
          break;
        case 'split': {
          const ok = state.splitAtPlayhead();
          toast(ok ? t('toast.clipSplit') : t('toast.placePlayheadOverClip'), ok ? 'ok' : 'warn');
          break;
        }
        case 'deleteClip':
          state.deleteClip();
          break;
        case 'rippleDelete':
          state.rippleDeleteClip();
          break;
        case 'undo':
          state.undo();
          break;
        case 'redo':
          state.redo();
          break;
        case 'duplicate':
          state.duplicateClip();
          break;
        case 'stepBack':
          state.stepFrames(-1);
          break;
        case 'stepForward':
          state.stepFrames(1);
          break;
        case 'zoomIn':
          state.setZoom(state.zoomPxPerSec * 1.25);
          break;
        case 'zoomOut':
          state.setZoom(state.zoomPxPerSec * 0.8);
          break;
        case 'fitTimeline':
          state.setZoom(Math.max(24, Math.min(140, 760 / Math.max(8, state.getTotalDuration()))));
          break;
        case 'toggleSnap':
          state.toggleSnap();
          break;
        case 'addMarker':
          state.addMarker();
          toast(t('toast.markerAdded'), 'info');
          break;
        case 'toggleMute':
          if (state.selectedTrackId) state.toggleTrackMute(state.selectedTrackId);
          break;
        case 'toggleSolo':
          if (state.selectedTrackId) state.toggleTrackSolo(state.selectedTrackId);
          break;
        case 'recordVoiceover':
          ui.openModal('voiceover', true);
          break;
        case 'openExport':
          ui.openModal('export', true);
          break;
        case 'openAi':
          ui.openModal('ai', true);
          break;
        case 'saveProject':
          void state.saveProjectFile().then((ok) => {
            if (ok) toast(t('toast.projectSaved'), 'ok');
          });
          break;
        case 'setInPoint':
          state.setInPoint(state.playhead);
          break;
        case 'setOutPoint':
          state.setOutPoint(state.playhead);
          break;
        case 'toggleDraw':
          ui.setDrawBrush({ active: !ui.drawBrush.active });
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [t]);

  return (
    <div className="studio-shell">
      <Topbar />
      <UpdateBanner />

      {isMobile ? (
        <MobileWorkspace />
      ) : (
        <main className={`workspace-main ${mode === 'simple' ? 'simple-mode' : ''}`}>
          <div className="studio-top">
            <AssetPanel />
            <PreviewStage />
            <InspectorPanel />
          </div>
          <Timeline />
        </main>
      )}

      <SupportModal />
      <SettingsModal />
      <ExportModal />
      <ProjectsModal />
      <AiStudioModal />
      <VoiceoverModal />
      <PermissionsModal />

      <div className="toast-stack" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast-item ${item.kind}`}>
            {item.message}
          </div>
        ))}
      </div>
    </div>
  );
};
