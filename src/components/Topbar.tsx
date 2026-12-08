import React, { useEffect, useState } from 'react';
import {
  Bell,
  Cpu,
  Download,
  FolderOpen,
  LayoutGrid,
  Heart,
  Layers,
  Moon,
  Plus,
  Redo2,
  BrainCircuit,
  Save,
  Settings,
  Sun,
  Undo2,
  Wand2,
  MoreVertical,
  X,
} from 'lucide-react';
import type { RequestProjectAction } from './ProjectsModal';
import { Logo } from './Logo';
import { useEditorStore } from '../store/editorStore';
import { useUiStore, toast } from '../store/uiStore';
import { useT } from '../i18n';
import { resolveTheme } from '../lib/themes';
import type { Lang } from '../types/editor';

export const Topbar: React.FC<{ requestProjectAction: RequestProjectAction; closeProject: () => void }> =
  ({ requestProjectAction, closeProject }) => {
  const { t, lang } = useT();
  const project = useEditorStore((s) => s.project);
  const settings = useEditorStore((s) => s.settings);
  const hardwareDetected = useEditorStore((s) => s.hardwareDetected);
  const pastLen = useEditorStore((s) => s.past.length);
  const futureLen = useEditorStore((s) => s.future.length);
  const setProjectName = useEditorStore((s) => s.setProjectName);
  const setMode = useEditorStore((s) => s.setMode);
  const setLang = useEditorStore((s) => s.setLang);
  const setTheme = useEditorStore((s) => s.setTheme);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const newProject = useEditorStore((s) => s.newProject);
  const projectDirty = useEditorStore((s) => s.projectDirty);
  const saveProjectFile = useEditorStore((s) => s.saveProjectFile);
  const openProjectFile = useEditorStore((s) => s.openProjectFile);

  const openModal = useUiStore((s) => s.openModal);
  const setSettingsTab = useUiStore((s) => s.setSettingsTab);
  const updateRelease = useUiStore((s) => s.updateRelease);

  const save = () => {
    void saveProjectFile()
      .then((ok) => { if (ok) toast(t('toast.projectSaved'), 'ok'); })
      .catch(() => toast(t('toast.projectSaveFailed'), 'error'));
  };
  const open = () => requestProjectAction(async () => {
    const ok = await openProjectFile();
    if (ok) toast(t('toast.projectLoaded'), 'ok');
    return ok;
  });
  const create = () => requestProjectAction(() => {
    newProject(project.aspectRatio);
    toast(t('toast.newProject'), 'ok');
  });

  const currentScheme = resolveTheme(settings.theme).scheme;

  const toggleLightDark = () => {
    setTheme(currentScheme === 'dark' ? 'imovie-clean' : 'midnight-studio');
  };

  const isMobile = useUiStore((s) => s.isMobile);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('resize', close);
    return () => window.removeEventListener('resize', close);
  }, [menuOpen]);

  if (isMobile) {
    const run = (fn: () => void) => () => {
      setMenuOpen(false);
      fn();
    };
    return (
      <header className="topbar topbar-compact">
        <Logo size={26} />
        <input
          className="project-name-input"
          value={project.name}
          onChange={(e) => setProjectName(e.target.value)}
          aria-label={t('topbar.projectName')}
          title={t('topbar.projectName')}
        />
        <div className="topbar-compact-actions">
          <button className="icon-btn" disabled={pastLen === 0} onClick={undo} title={t('topbar.undo')} aria-label={t('topbar.undo')}>
            <Undo2 size={16} />
          </button>
          <button className="icon-btn" disabled={futureLen === 0} onClick={redo} title={t('topbar.redo')} aria-label={t('topbar.redo')}>
            <Redo2 size={16} />
          </button>
          <button className="icon-btn ai-glow" onClick={() => openModal('ai', true)} title={t('topbar.aiStudio')} aria-label={t('topbar.aiStudio')}>
            <BrainCircuit size={16} color="var(--gold)" />
          </button>
          <button className="icon-btn primary-icon" onClick={() => openModal('export', true)} title={t('topbar.export')} aria-label={t('topbar.export')}>
            <Download size={16} />
          </button>
          <button
            className={`icon-btn ${menuOpen ? 'active' : ''}`}
            onClick={() => setMenuOpen((v) => !v)}
            title={t('topbar.more')}
            aria-label={t('topbar.more')}
            aria-expanded={menuOpen}
          >
            <MoreVertical size={16} />
            {updateRelease && <span className="badge-dot" />}
          </button>
        </div>

        {menuOpen && (
          <>
            <div className="topbar-menu-scrim" onClick={() => setMenuOpen(false)} />
            <div className="topbar-menu" role="menu">
              <div className="segmented" style={{ width: '100%' }} aria-label={t('topbar.workspaceMode')}>
                <button className={settings.mode === 'simple' ? 'active' : ''} style={{ flex: 1 }} onClick={run(() => setMode('simple'))}>
                  <Wand2 size={12} /> {t('topbar.simpleMode')}
                </button>
                <button className={settings.mode === 'pro' ? 'active' : ''} style={{ flex: 1 }} onClick={run(() => setMode('pro'))}>
                  <Layers size={12} /> {t('topbar.proMode')}
                </button>
              </div>
              <button className="topbar-menu-item" onClick={run(() => useUiStore.getState().setProjectsOpen(true))}>
                <LayoutGrid size={15} /> {t('projects.button')}
              </button>
              <button
                className="topbar-menu-item"
                onClick={run(() => {
                  create();
                })}
              >
                <Plus size={15} /> {t('topbar.newProject')}
              </button>
              <button
                className="topbar-menu-item"
                onClick={run(open)}
              >
                <FolderOpen size={15} /> {t('topbar.openProject')}
              </button>
              <button
                className="topbar-menu-item"
                onClick={run(save)}
              >
                <Save size={15} /> {t('topbar.saveProject')}
              </button>
              <button className="topbar-menu-item" onClick={run(closeProject)}>
                {t('projects.closeEditorProject')}
              </button>
              <div className="segmented lang-pill" style={{ width: '100%' }} aria-label={t('settings.language')}>
                {(['pt', 'en', 'es'] as Lang[]).map((code) => (
                  <button key={code} style={{ flex: 1 }} className={lang === code ? 'active' : ''} onClick={() => setLang(code, true)}>
                    {code.toUpperCase()}
                  </button>
                ))}
              </div>
              <button className="topbar-menu-item" onClick={run(toggleLightDark)}>
                {currentScheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />} {t('settings.themes')}
              </button>
              <button
                className="topbar-menu-item"
                onClick={run(() => {
                  setSettingsTab(updateRelease ? 'updates' : 'general');
                  openModal('settings', true);
                })}
              >
                {updateRelease ? <Bell size={15} /> : <Settings size={15} />} {t('topbar.settings')}
              </button>
              <button className="topbar-menu-item heart" onClick={run(() => openModal('support', true))}>
                <Heart size={15} fill="currentColor" /> {t('support.eyebrow')}
              </button>
            </div>
          </>
        )}
      </header>
    );
  }

  return (
    <header className="topbar">
      <div className="topbar-left" style={{ minWidth: 0, flexShrink: 1 }}>
        <div className="brand-pill">
          <Logo size={28} />
          <div className="brand-meta">
            <span className="brand-title">GCP-Video Editor</span>
            <span className="brand-sub">Gestão Cultural Pro</span>
          </div>
        </div>

        <input
          className="project-name-input"
          value={project.name}
          onChange={(e) => setProjectName(e.target.value)}
          aria-label={t('topbar.projectName')}
          title={t('topbar.projectName')}
        />

        <button
          className="icon-btn"
          title={t('projects.button')}
          aria-label={t('projects.button')}
          onClick={() => useUiStore.getState().setProjectsOpen(true)}
        >
          <LayoutGrid size={15} />
        </button>

        {settings.mode === 'pro' && (
          <div className="hide-sm" style={{ display: 'flex', gap: 4 }}>
            <button
              className="icon-btn"
              title={t('topbar.newProject')}
              onClick={create}
            >
              <Plus size={15} />
            </button>
            <button
              className="icon-btn"
              title={t('topbar.openProject')}
              onClick={open}
            >
              <FolderOpen size={15} />
            </button>
          </div>
        )}

        <button className="icon-btn" title={t('topbar.saveProject')} aria-label={t('topbar.saveProject')} onClick={save}>
          <Save size={15} />
          {projectDirty && <span className="badge-dot" title={t('topbar.unsaved')} />}
        </button>
        <button className="icon-btn" title={t('projects.closeEditorProject')} aria-label={t('projects.closeEditorProject')} onClick={closeProject}>
          <X size={15} />
        </button>

        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          <button
            className="icon-btn"
            disabled={pastLen === 0}
            onClick={undo}
            title={t('topbar.undo')}
          >
            <Undo2 size={15} />
          </button>
          <button
            className="icon-btn"
            disabled={futureLen === 0}
            onClick={redo}
            title={t('topbar.redo')}
          >
            <Redo2 size={15} />
          </button>
        </div>
      </div>

      <div className="topbar-center hide-sm">
        <div className="segmented" role="tablist" aria-label={t('topbar.workspaceMode')}>
          <button
            className={settings.mode === 'simple' ? 'active' : ''}
            onClick={() => {
              setMode('simple');
              toast('Modo Simples (estilo iMovie): controles essenciais e limpos.', 'info');
            }}
            title={t('topbar.simpleHint')}
          >
            <Wand2 size={12} /> {t('topbar.simpleMode')}
          </button>
          <button
            className={settings.mode === 'pro' ? 'active' : ''}
            onClick={() => {
              setMode('pro');
              toast('Modo Pro: todas as pistas, keyframes, máscaras e rack DSP.', 'info');
            }}
            title={t('topbar.proHint')}
          >
            <Layers size={12} /> {t('topbar.proMode')}
          </button>
        </div>

        {settings.mode === 'pro' && (
          <button
            className="gpu-chip"
            onClick={() => {
              setSettingsTab('hardware');
              openModal('settings', true);
            }}
            title={t('hardware.gpuTitle')}
          >
            <Cpu size={12} />
            {settings.hardware.gpuAcceleration
              ? hardwareDetected.gpuEncoders[0]?.toUpperCase() || 'GPU ON'
              : 'CPU'}
          </button>
        )}
      </div>

      <div className="topbar-right" style={{ flexShrink: 0 }}>
        <button className="btn sm ai-glow" onClick={() => openModal('ai', true)} title={t('topbar.aiStudio')}>
          <BrainCircuit size={14} color="var(--gold)" />
          <span className="hide-sm">{t('topbar.aiStudio')}</span>
        </button>

        <button className="btn sm primary" onClick={() => openModal('export', true)} title={t('topbar.export')}>
          <Download size={14} />
          <span className="hide-xs">{t('topbar.export')}</span>
        </button>

        <div className="segmented lang-pill hide-sm" aria-label={t('settings.language')}>
          {(['pt', 'en', 'es'] as Lang[]).map((code) => (
            <button
              key={code}
              className={lang === code ? 'active' : ''}
              onClick={() => setLang(code, true)}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>

        <button
          className="icon-btn hide-sm"
          onClick={toggleLightDark}
          title={t('settings.themes')}
        >
          {currentScheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        <button
          className="icon-btn"
          onClick={() => {
            setSettingsTab(updateRelease ? 'updates' : 'general');
            openModal('settings', true);
          }}
          title={t('topbar.settings')}
        >
          {updateRelease ? <Bell size={15} /> : <Settings size={15} />}
          {updateRelease && <span className="badge-dot" />}
        </button>

        <button
          className="icon-btn heart-btn"
          onClick={() => openModal('support', true)}
          title={t('support.eyebrow')}
        >
          <Heart size={15} fill="currentColor" />
        </button>
      </div>
    </header>
  );
};
