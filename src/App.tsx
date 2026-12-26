import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Topbar } from './components/Topbar';
import { AssetPanel } from './components/AssetPanel';
import { PreviewStage } from './components/PreviewStage';
import { InspectorPanel } from './components/InspectorPanel';
import { Timeline } from './components/Timeline';
import { MobileWorkspace } from './components/MobileWorkspace';
import { SplitHandle } from './components/SplitHandle';
import { SupportModal } from './components/SupportModal';
import { MediaPrepOverlay } from './components/MediaPrepOverlay';
import { SettingsModal } from './components/SettingsModal';
import { ExportModal } from './components/ExportModal';
import { ProjectsModal, type RequestProjectAction, type ProjectAction } from './components/ProjectsModal';
import { AiStudioModal } from './components/AiStudioModal';
import { VoiceoverModal } from './components/VoiceoverModal';
import { PermissionsModal } from './components/PermissionsModal';
import { UpdateBanner } from './components/UpdateBanner';
import { useEditorStore } from './store/editorStore';
import { useUiStore, toast, clampLayoutForViewport, type PanelLayout } from './store/uiStore';
import { matchShortcut } from './lib/shortcuts';
import { getGcpNative, isAndroid, isTauri, takeLaunchFiles, type PickedMediaFile } from './lib/platform';
import { setElementFullscreen } from './lib/previewSync';
import { checkForUpdates } from './lib/updater';
import { notifySystem } from './lib/notify';
import { getCurrentLang, t as translate } from './i18n';
import { useT } from './i18n';

declare global {
  interface Window {
    __gcpOpenFiles?: (paths: string[]) => void;
  }
}

/** Resolve whether a viewport coordinate lands over the timeline and identify the destination track. */
function resolveDropCoordinates(clientX: number, clientY: number): {
  zone: 'timeline' | 'media';
  trackId?: string;
} {
  const tl = document.querySelector('.timeline-dock');
  if (tl) {
    const r = tl.getBoundingClientRect();
    if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
      let trackId: string | undefined;
      const elAtPt = document.elementFromPoint(clientX, clientY);
      const lane = elAtPt?.closest?.('[data-track-id]') as HTMLElement | null;
      if (lane?.dataset.trackId) {
        trackId = lane.dataset.trackId;
      }
      return { zone: 'timeline', trackId };
    }
  }
  return { zone: 'media' };
}

export const App: React.FC = () => {
  const { t, lang } = useT();
  const mode = useEditorStore((s) => s.settings.mode);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const initApp = useEditorStore((s) => s.initApp);
  const importLocalPaths = useEditorStore((s) => s.importLocalPaths);
  const importPickedFiles = useEditorStore((s) => s.importPickedFiles);

  const isMobile = useUiStore((s) => s.isMobile);
  const setViewport = useUiStore((s) => s.setViewport);
  const layout = useUiStore((s) => s.layout);
  const updateLayout = useUiStore((s) => s.updateLayout);
  const resetLayoutKey = useUiStore((s) => s.resetLayoutKey);
  const externalDropZone = useUiStore((s) => s.externalDropZone);
  const setExternalDropZone = useUiStore((s) => s.setExternalDropZone);
  const toasts = useUiStore((s) => s.toasts);
  const setUpdateState = useUiStore((s) => s.setUpdateState);

  const [savePrompt, setSavePrompt] = useState(false);
  const [savingFromPrompt, setSavingFromPrompt] = useState(false);
  const [promptError, setPromptError] = useState('');
  const projectAction = useRef<ProjectAction | null>(null);
  const deciding = useRef(false);
  const launched = useRef(false);
  const saveDialog = useRef<HTMLDialogElement>(null);

  const requestProjectAction: RequestProjectAction = useCallback((action) => {
    if (projectAction.current || deciding.current) return;
    if (useEditorStore.getState().projectDirty) {
      useEditorStore.getState().setPlaying(false);
      projectAction.current = action;
      setPromptError('');
      setSavePrompt(true);
    } else {
      void Promise.resolve().then(action).catch(() => toast(t('toast.projectActionFailed'), 'error'));
    }
  }, [t]);

  const finishProjectAction = async (choice: 'save' | 'discard' | 'cancel') => {
    const action = projectAction.current;
    if (!action || deciding.current) return;
    if (choice === 'cancel') {
      projectAction.current = null;
      setSavePrompt(false);
      return;
    }
    deciding.current = true;
    setSavingFromPrompt(true);
    setPromptError('');
    const before = useEditorStore.getState();
    try {
      if (choice === 'save' && (!(await before.saveProjectFile()) || useEditorStore.getState().projectDirty)) return;
      const completed = await action();
      if (completed === false) return;
      if (choice === 'discard' && useEditorStore.getState().project.id !== before.project.id) {
        await before.dismissProjectRecovery(before.project.id);
      }
      projectAction.current = null;
      setSavePrompt(false);
    } catch {
      setPromptError(t(choice === 'save' ? 'toast.projectSaveFailed' : 'toast.projectActionFailed'));
    } finally {
      deciding.current = false;
      setSavingFromPrompt(false);
    }
  };

  useEffect(() => {
    if (savePrompt && !saveDialog.current?.open) saveDialog.current?.showModal();
  }, [savePrompt]);

  const closeProject = () => requestProjectAction(() => {
    useEditorStore.getState().newProject();
    useUiStore.getState().setProjectsOpen(true);
  });

  useEffect(() => {
    if (!isTauri()) {
      const onUnload = (event: BeforeUnloadEvent) => {
        if (!useEditorStore.getState().projectDirty) return;
        event.preventDefault();
        event.returnValue = '';
      };
      window.addEventListener('beforeunload', onUnload);
      return () => window.removeEventListener('beforeunload', onUnload);
    }
    const exit = () => requestProjectAction(async () => {
      const state = useEditorStore.getState();
      if (state.projectDirty) await state.dismissProjectRecovery();
      const native = getGcpNative();
      if (native?.exitEditor) native.exitEditor();
      else {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('exit_editor');
      }
    });
    if (isAndroid()) {
      window.addEventListener('gcp-editor-close-requested', exit);
      return () => window.removeEventListener('gcp-editor-close-requested', exit);
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/event')
      .then(({ listen }) => listen('editor-close-requested', exit))
      .then((off) => { if (disposed) off(); else unlisten = off; })
      .catch(() => {});
    return () => { disposed = true; unlisten?.(); };
  }, [requestProjectAction]);

  // Initialize theme, language, hardware detection, "Open With" launch files, Tauri Drag-Drop, and update check
  useEffect(() => {
    initApp();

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

    // When launched with media, open the editor directly. Otherwise show saved projects.
    if (!launched.current) {
      launched.current = true;
      void Promise.all([takeLaunchFiles(), useEditorStore.getState().checkProjectRecovery()])
        .then(async ([paths]) => {
          if (paths.length > 0) {
            const count = await importLocalPaths(paths, true);
            if (count > 0) toast(t('toast.filesImported', { count }), 'ok');
          } else {
            useUiStore.getState().setProjectsOpen(true);
          }
        }).catch(() => { useUiStore.getState().setProjectsOpen(true); });
    }

    window.__gcpOpenFiles = (paths: string[]) => {
      if (Array.isArray(paths) && paths.length > 0) {
        void importLocalPaths(paths, true).then((count) => {
          if (count > 0) toast(t('toast.filesImported', { count }), 'ok');
        });
      }
    };

    // Listen for macOS / Tauri runtime open-files event AND native OS file manager drag-and-drop
    let unlistenOpen: (() => void) | null = null;
    let unlistenDrop: (() => void) | null = null;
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

      if (!isAndroid()) {
        import('@tauri-apps/api/webview')
          .then(({ getCurrentWebview }) =>
            getCurrentWebview().onDragDropEvent((event) => {
              const payload = event.payload;
              const dpr = window.devicePixelRatio || 1;
              if (payload.type === 'enter' || payload.type === 'over') {
                const px = payload.position?.x ?? 0;
                const py = payload.position?.y ?? 0;
                // Tauri reports physical pixels on Linux/Windows; convert to logical CSS px when needed.
                const lx = px > window.innerWidth ? px / dpr : px;
                const ly = py > window.innerHeight ? py / dpr : py;
                const info = resolveDropCoordinates(lx, ly);
                setExternalDropZone(info.zone);
              } else if (payload.type === 'leave') {
                setExternalDropZone('none');
              } else if (payload.type === 'drop') {
                setExternalDropZone('none');
                const paths = payload.paths ?? [];
                if (paths.length === 0) return;
                const px = payload.position?.x ?? 0;
                const py = payload.position?.y ?? 0;
                const lx = px > window.innerWidth ? px / dpr : px;
                const ly = py > window.innerHeight ? py / dpr : py;
                const info = resolveDropCoordinates(lx, ly);
                const toTimeline = info.zone === 'timeline';
                void importLocalPaths(
                  paths,
                  toTimeline,
                  toTimeline ? { trackId: info.trackId } : undefined,
                ).then((count) => {
                  if (count > 0) {
                    toast(
                      toTimeline
                        ? `${count} mídia(s) importada(s) direto na Linha do Tempo!`
                        : t('toast.filesImported', { count }),
                      'ok',
                    );
                  }
                });
              }
            }),
          )
          .then((fn) => {
            unlistenDrop = fn;
          })
          .catch(() => {});
      }
    }

    return () => {
      if (unlistenOpen) unlistenOpen();
      if (unlistenDrop) unlistenDrop();
    };
  }, [initApp, importLocalPaths, setExternalDropZone, t]);

  const autoCheckUpdates = useEditorStore((state) => state.settings.autoCheckUpdates);
  useEffect(() => {
    if (!autoCheckUpdates) return;
    let cancelled = false;
    let checking = false;

    const check = async () => {
      if (checking) return;
      checking = true;
      setUpdateState({ updateChecking: true });
      try {
        const res = await checkForUpdates();
        if (cancelled || !res.hasUpdate) return;
        const previous = useUiStore.getState().updateRelease;
        setUpdateState({
          ...(previous?.version !== res.latestVersion ? { updateDismissed: false } : {}),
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
        if (previous?.version !== res.latestVersion) {
          const lang = getCurrentLang();
          void notifySystem(
            `${translate(lang, 'update.available')} ${res.latestVersion}`,
            translate(lang, 'update.systemBody'),
          );
        }
      } catch {
        // A temporary network failure will be retried on the next check.
      } finally {
        checking = false;
        if (!cancelled) setUpdateState({ updateChecking: false });
      }
    };

    void check();
    const timer = window.setInterval(() => void check(), 30 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      setUpdateState({ updateChecking: false });
    };
  }, [autoCheckUpdates, setUpdateState]);

  // Responsive Portrait/Landscape & Mobile/Android Detection + dynamic panel clamping
  useEffect(() => {
    const syncViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const mobile = isAndroid() || w < 900 || (w < 1024 && h < 560);
      setViewport(mobile, w > h, w, h);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
    };
  }, [setViewport]);

  // Sync the preview layout when the browser handles Escape itself.
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && useUiStore.getState().previewFullscreen) {
        useUiStore.getState().setPreviewFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Global Customizable Keyboard Shortcuts + Guaranteed Escape Fullscreen Exit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (saveDialog.current?.open) return;
      const ui = useUiStore.getState();

      // Priority 1: Escape ALWAYS exits fullscreen (DOM, preview fullscreen, OR native OS window fullscreen!)
      if (e.key === 'Escape') {
        if (ui.previewFullscreen || Boolean(document.fullscreenElement)) {
          e.preventDefault();
          e.stopPropagation();
          ui.setPreviewFullscreen(false);
          void setElementFullscreen(null, false);
          return;
        }
        if (isTauri() && !isAndroid()) {
          void import('@tauri-apps/api/window')
            .then(async ({ getCurrentWindow }) => {
              const win = getCurrentWindow();
              if (await win.isFullscreen()) {
                await win.setFullscreen(false);
              }
            })
            .catch(() => {});
        }
        // Close open modals cleanly on Escape
        if (ui.settingsOpen) {
          ui.openModal('settings', false);
          return;
        }
        if (ui.exportOpen) {
          ui.openModal('export', false);
          return;
        }
        if (ui.aiOpen) {
          ui.openModal('ai', false);
          return;
        }
        if (ui.voiceoverOpen) {
          ui.openModal('voiceover', false);
          return;
        }
        if (ui.supportOpen) {
          ui.openModal('support', false);
          return;
        }
        if (ui.projectsOpen) {
          ui.setProjectsOpen(false);
          return;
        }
      }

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
      if (ui.settingsOpen) return;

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
        case 'deleteClip': {
          const markerId = target?.closest('[data-timeline-marker-id]')?.getAttribute('data-timeline-marker-id');
          if (markerId) state.removeMarker(markerId);
          else state.deleteClip();
          break;
        }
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
        case 'selectAll': {
          const n = state.selectAllClips();
          if (n > 0) {
            toast(
              lang === 'en'
                ? `${n} clip(s) selected across all tracks.`
                : lang === 'es'
                  ? `${n} clip(s) seleccionados en todas las pistas.`
                  : `${n} clipe(s) selecionado(s) em todas as trilhas.`,
              'info',
            );
          }
          break;
        }
        case 'selectTrack': {
          const tid = state.selectedTrackId ?? state.project.tracks[0]?.id;
          if (tid) {
            const n = state.selectTrackClips(tid, false);
            toast(
              lang === 'en'
                ? `${n} clip(s) selected on active track.`
                : lang === 'es'
                  ? `${n} clip(s) seleccionados en la pista activa.`
                  : `${n} clipe(s) selecionado(s) na trilha ativa.`,
              'info',
            );
          }
          break;
        }
        case 'deselectAll':
          state.deselectAllClips();
          break;
        case 'groupClips':
          if (state.groupClips()) toast(t('ctx.grouped'), 'ok');
          break;
        case 'ungroupClips':
          if (state.ungroupClips()) toast(t('ctx.ungrouped'), 'ok');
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
        case 'waveformZoomIn':
          ui.setWaveformZoom(ui.waveformZoom + 0.25);
          break;
        case 'waveformZoomOut':
          ui.setWaveformZoom(ui.waveformZoom - 0.25);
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
        case 'prevMarker':
        case 'nextMarker':
          if (!state.goToMarker(action === 'nextMarker' ? 1 : -1)) toast(t('toast.noMarker'), 'info');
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
          void state.saveProjectFile()
            .then((ok) => { if (ok) toast(t('toast.projectSaved'), 'ok'); })
            .catch(() => toast(t('toast.projectSaveFailed'), 'error'));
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
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [t, lang]);

  // HTML5 File Drag & Drop fallback (Browser / Web / Linux WebViews when native drop isn't intercepted)
  const handleShellDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const info = resolveDropCoordinates(e.clientX, e.clientY);
    if (externalDropZone !== info.zone) setExternalDropZone(info.zone);
  };

  const handleShellDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setExternalDropZone('none');
  };

  const handleShellDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    setExternalDropZone('none');
    const info = resolveDropCoordinates(e.clientX, e.clientY);
    const toTimeline = info.zone === 'timeline';
    const picked: PickedMediaFile[] = Array.from(e.dataTransfer.files).map((file) => ({
      name: file.name,
      url: URL.createObjectURL(file),
      file,
    }));
    void importPickedFiles(
      picked,
      toTimeline,
      toTimeline ? { trackId: info.trackId } : undefined,
    ).then((count) => {
      if (count > 0) {
        toast(
          toTimeline
            ? `${count} mídia(s) importada(s) direto na Linha do Tempo!`
            : t('toast.filesImported', { count }),
          'ok',
        );
      }
    });
  };

  // Panel sizes live in CSS variables: dragging a divider only rewrites the variables (one cheap
  // layout pass per frame) and React state is committed once, when the pointer is released.
  const applyLayoutVars = useCallback(
    (l: PanelLayout) => {
      const el = workspaceRef.current;
      if (!el) return;
      const simple = mode === 'simple';
      el.style.setProperty('--left-w', `${simple ? Math.min(l.leftPanelWidth, 320) : l.leftPanelWidth}px`);
      el.style.setProperty('--right-w', `${simple ? Math.min(l.rightPanelWidth, 290) : l.rightPanelWidth}px`);
      el.style.setProperty('--timeline-h', `${simple ? Math.min(l.timelineHeight, 240) : l.timelineHeight}px`);
    },
    [mode],
  );
  useLayoutEffect(() => applyLayoutVars(layout), [layout, applyLayoutVars, isMobile]);
  const resizeHandlers = (key: 'leftPanelWidth' | 'rightPanelWidth' | 'timelineHeight', sign: 1 | -1) => ({
    onLive: (total: number) => {
      const ui = useUiStore.getState();
      applyLayoutVars(
        clampLayoutForViewport(
          { ...ui.layout, [key]: ui.layout[key] + sign * total },
          ui.viewportWidth,
          ui.viewportHeight,
        ),
      );
    },
    onCommit: (total: number) => {
      updateLayout({ [key]: useUiStore.getState().layout[key] + sign * total });
      applyLayoutVars(useUiStore.getState().layout);
    },
    onReset: () => resetLayoutKey(key),
  });

  return (
    <div
      className="studio-shell"
      onDragOver={handleShellDragOver}
      onDragLeave={handleShellDragLeave}
      onDrop={handleShellDrop}
    >
      <Topbar requestProjectAction={requestProjectAction} closeProject={closeProject} />
      <UpdateBanner />

      {isMobile ? (
        <MobileWorkspace />
      ) : (
        <main
          ref={workspaceRef}
          className={`workspace-main ${mode === 'simple' ? 'simple-mode' : ''}`}
          style={{
            gridTemplateRows: 'minmax(200px, 1fr) 6px var(--timeline-h, 278px)',
          }}
        >
          <div
            className="studio-top"
            style={{
              gridTemplateColumns: 'var(--left-w, 356px) 6px minmax(300px, 1fr) 6px var(--right-w, 312px)',
            }}
          >
            <AssetPanel />
            <SplitHandle
              orientation="vertical"
              title="Arraste para redimensionar a Biblioteca · Duplo clique para restaurar"
              {...resizeHandlers('leftPanelWidth', 1)}
            />
            <PreviewStage />
            <SplitHandle
              orientation="vertical"
              title="Arraste para redimensionar o Inspetor · Duplo clique para restaurar"
              {...resizeHandlers('rightPanelWidth', -1)}
            />
            <InspectorPanel />
          </div>

          <SplitHandle
            orientation="horizontal"
            title="Arraste para redimensionar a Linha do Tempo · Duplo clique para restaurar"
            {...resizeHandlers('timelineHeight', -1)}
          />

          <Timeline />
        </main>
      )}

      {externalDropZone !== 'none' && (
        <div className={`external-drop-banner zone-${externalDropZone}`} aria-live="polite">
          <span>
            {externalDropZone === 'timeline'
              ? lang === 'en'
                ? 'Drop files here to import directly onto the Timeline'
                : lang === 'es'
                  ? 'Suelta los archivos aquí para importarlos directo en la Línea de Tiempo'
                  : 'Solte aqui para importar e inserir direto na Linha do Tempo'
              : lang === 'en'
                ? 'Drop media files to import into your Library (or drag onto the Timeline below)'
                : lang === 'es'
                  ? 'Suelta los archivos para importar a la Biblioteca (o arrastra a la Línea de Tiempo abajo)'
                  : 'Solte para importar na Biblioteca de Mídia (ou arraste até a Linha do Tempo abaixo)'}
          </span>
        </div>
      )}

      <SupportModal />
      <MediaPrepOverlay />
      <SettingsModal />
      <ExportModal />
      <ProjectsModal requestProjectAction={requestProjectAction} />
      {savePrompt && (
        <dialog ref={saveDialog} className="modal-card project-save-dialog" aria-labelledby="project-save-title"
          onCancel={(event) => { event.preventDefault(); void finishProjectAction('cancel'); }}>
          <div id="project-save-title" className="modal-header"><strong>{t('projects.savePrompt')}</strong></div>
          <div className="modal-content">
            <p>{t('projects.savePromptDetail', { name: useEditorStore.getState().project.name })}</p>
            {promptError && <p role="alert">{promptError}</p>}
          </div>
          <div className="modal-footer">
            <button className="btn" disabled={savingFromPrompt} onClick={() => void finishProjectAction('cancel')}>{t('common.cancel')}</button>
            <button className="btn danger" disabled={savingFromPrompt} onClick={() => void finishProjectAction('discard')}>{t('projects.discardChanges')}</button>
            <button className="btn primary" autoFocus disabled={savingFromPrompt} onClick={() => void finishProjectAction('save')}>{t('common.save')}</button>
          </div>
        </dialog>
      )}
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
