import { APP_VERSION } from '../lib/version';
import { HardwareExtras } from './HardwareExtras';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Heart,
  Info,
  Keyboard,
  Loader2,
  Mic,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ArrowUpCircle,
  ShieldCheck,
  Sliders,
  X,
} from 'lucide-react';
import type { Lang, ShortcutAction, ThemeId } from '../types/editor';
import { ACCENT_SWATCHES, THEME_LIST } from '../lib/themes';
import {
  DEFAULT_SHORTCUTS,
  eventToCombo,
  formatShortcut,
  SHORTCUT_META,
  type ShortcutCategory,
} from '../lib/shortcuts';
import {
  checkPermissions,
  openAppSettings,
  requestAllPermissions,
  type PermissionStatusMap,
  type PermissionValue,
} from '../lib/permissions';
import { PermissionRows } from './PermissionRows';
import {
  checkForUpdates,
  downloadAndInstallUpdate,
  RELEASES_PAGE_URL,
  type UpdateCheckResult,
  type UpdateProgress,
} from '../lib/updater';
import { isMacDesktop, openUrl } from '../lib/platform';
import { detectSystemLang, useT } from '../i18n';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore } from '../store/uiStore';
import { Logo } from './Logo';

const DEV_URL = 'https://www.gestaoculturalpro.com.br';
const GITHUB_URL = 'https://github.com/cliqueprojeto/GCP-Video_Editor';


type SettingsTabId =
  | 'general'
  | 'themes'
  | 'shortcuts'
  | 'hardware'
  | 'permissions'
  | 'updates'
  | 'about';

const SHORTCUT_CATEGORIES: Array<{ id: ShortcutCategory; labelKey: string }> = [
  { id: 'playback', labelKey: 'shortcuts.catPlayback' },
  { id: 'editing', labelKey: 'shortcuts.catEditing' },
  { id: 'timeline', labelKey: 'shortcuts.catTimeline' },
  { id: 'tools', labelKey: 'shortcuts.catTools' },
  { id: 'project', labelKey: 'shortcuts.catProject' },
];

export const SettingsModal: React.FC = () => {
  const { t, lang } = useT();
  const open = useUiStore((s) => s.settingsOpen);
  const activeTab = useUiStore((s) => s.settingsTab);
  const isMobile = useUiStore((s) => s.isMobile);
  const setActiveTab = useUiStore((s) => s.setSettingsTab);
  const close = () => useUiStore.getState().openModal('settings', false);

  const settings = useEditorStore((s) => s.settings);
  const hardwareDetected = useEditorStore((s) => s.hardwareDetected);
  const setLang = useEditorStore((s) => s.setLang);
  const setTheme = useEditorStore((s) => s.setTheme);
  const setMode = useEditorStore((s) => s.setMode);
  const setShortcut = useEditorStore((s) => s.setShortcut);
  const resetShortcuts = useEditorStore((s) => s.resetShortcuts);
  const updateHardwareSettings = useEditorStore((s) => s.updateHardwareSettings);
  const updatePermissions = useEditorStore((s) => s.updatePermissions);
  const setAutoCheckUpdates = useEditorStore((s) => s.setAutoCheckUpdates);

  // Shortcuts capture state
  const [capturingAction, setCapturingAction] = useState<ShortcutAction | null>(null);
  const [shortcutSearch, setShortcutSearch] = useState('');

  // Permissions state
  const [permStatus, setPermStatus] = useState<PermissionStatusMap>({
    mic: settings.permissions.mic ?? 'prompt',
    camera: settings.permissions.camera ?? 'prompt',
    media: settings.permissions.media ?? 'prompt',
    notify: settings.permissions.notify ?? 'prompt',
  });
  const [permBusy, setPermBusy] = useState(false);

  // Updates state
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [installProgress, setInstallProgress] = useState<UpdateProgress | null>(null);

  const refreshPermStatus = useCallback(async () => {
    try {
      const live = await checkPermissions();
      setPermStatus(live);
      updatePermissions(live);
    } catch {
      // ignore
    }
  }, [updatePermissions]);

  useEffect(() => {
    if (open && activeTab === 'permissions') {
      void refreshPermStatus();
    }
  }, [open, activeTab, refreshPermStatus]);

  // Global key capture when editing a shortcut
  useEffect(() => {
    if (!open || !capturingAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturingAction(null);
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return;

      const conflict = (Object.keys(settings.shortcuts) as ShortcutAction[]).find(
        (act) => act !== capturingAction && settings.shortcuts[act] === combo,
      );
      if (conflict) {
        toast(
          t('shortcuts.conflict', { action: t(SHORTCUT_META[conflict].labelKey) }),
          'warn',
        );
      }

      setShortcut(capturingAction, combo);
      setCapturingAction(null);
      toast(t('toast.shortcutSaved'), 'ok');
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, capturingAction, settings.shortcuts, setShortcut, t]);

  const filteredShortcuts = useMemo(() => {
    const q = shortcutSearch.trim().toLowerCase();
    const entries = Object.values(SHORTCUT_META);
    if (!q) return entries;
    return entries.filter((entry) => {
      const label = t(entry.labelKey).toLowerCase();
      const combo = (settings.shortcuts[entry.action] || '').toLowerCase();
      return label.includes(q) || combo.includes(q);
    });
  }, [shortcutSearch, settings.shortcuts, t]);

  if (!open) return null;

  const sidebarItems: Array<{
    id: SettingsTabId;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'general', label: t('settings.tabLanguage'), icon: <Sliders size={15} /> },
    { id: 'themes', label: t('settings.tabAppearance'), icon: <Palette size={15} /> },
    { id: 'shortcuts', label: t('settings.tabShortcuts'), icon: <Keyboard size={15} /> },
    { id: 'hardware', label: t('settings.tabHardware'), icon: <Cpu size={15} /> },
    { id: 'permissions', label: t('settings.tabPermissions'), icon: <ShieldCheck size={15} /> },
    { id: 'updates', label: t('settings.tabUpdates'), icon: <RefreshCw size={15} /> },
    { id: 'about', label: t('settings.tabAbout'), icon: <Info size={15} /> },
  ];

  const handleRequestAllPerms = async () => {
    setPermBusy(true);
    try {
      const res = await requestAllPermissions();
      setPermStatus(res);
      updatePermissions({ asked: true, ...res });
      const anyDenied =
        res.mic === 'denied' ||
        res.camera === 'denied' ||
        res.media === 'denied' ||
        res.notify === 'denied';
      toast(anyDenied ? t('toast.permissionsDenied') : t('toast.permissionsGranted'), anyDenied ? 'warn' : 'ok');
    } finally {
      setPermBusy(false);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateError(null);
    useUiStore.getState().setUpdateState({ updateChecking: true });
    try {
      const res = await checkForUpdates(APP_VERSION);
      setUpdateResult(res);
      if (res.hasUpdate) {
        useUiStore.getState().setUpdateState({
          updateChecking: false,
          updateDismissed: false,
          updateRelease: {
            version: res.latestVersion,
            tag: `v${res.latestVersion}`,
            notes: res.releaseNotes,
            downloadUrl: res.asset?.browser_download_url || '',
            sha256Url: res.sha256Asset?.browser_download_url || '',
            fileName: res.asset?.name || '',
            packageKind: res.kind,
            htmlUrl: res.releaseUrl,
          },
        });
        toast(t('settings.updateAvailable', { version: res.latestVersion }), 'ok');
      } else {
        useUiStore.getState().setUpdateState({ updateChecking: false });
        toast(t('settings.upToDate'), 'ok');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateError(msg);
      useUiStore.getState().setUpdateState({ updateChecking: false });
      toast(t('settings.updateError', { error: msg }), 'error');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadInstall = async () => {
    if (!updateResult) return;
    setUpdateError(null);
    setInstallProgress({ stage: 'downloading', received: 0, total: 100, percent: 5 });
    try {
      await downloadAndInstallUpdate(updateResult, (p) => {
        setInstallProgress(p);
      });
      toast(t('toast.updateReady'), 'ok');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateError(msg);
      toast(t('settings.updateError', { error: msg }), 'error');
    } finally {
      setInstallProgress(null);
    }
  };

  const renderPermBadge = (val: PermissionValue) => {
    const color =
      val === 'granted'
        ? 'var(--ok)'
        : val === 'denied'
          ? 'var(--danger)'
          : 'var(--gold)';
    const label =
      val === 'granted'
        ? t('settings.permGranted')
        : val === 'denied'
          ? t('settings.permDenied')
          : t('settings.permPrompt');
    return (
      <span
        style={{
          fontSize: 11,
          fontWeight: 700,
          padding: '3px 9px',
          borderRadius: 99,
          background: `color-mix(in srgb, ${color} 16%, var(--bg))`,
          border: `1px solid color-mix(in srgb, ${color} 42%, transparent)`,
          color,
        }}
      >
        {label}
      </span>
    );
  };

  const availableEncoders = Array.from(
    new Set(['auto', ...hardwareDetected.gpuEncoders, 'libx264', 'libx265']),
  );

  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        className="modal-card wide"
        style={{
          maxWidth: 920,
          height: isMobile ? 'calc(100dvh - 20px - var(--safe-t) - var(--safe-b))' : 'min(86vh, 720px)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>
            <Settings size={18} color="var(--accent)" /> {t('settings.title')}
          </h2>
          <button className="icon-btn" onClick={close} aria-label={t('common.close')}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: isMobile ? 'flex' : 'grid',
            flexDirection: isMobile ? 'column' : undefined,
            gridTemplateColumns: isMobile ? undefined : '205px 1fr',
            overflow: 'hidden',
          }}
        >
          {/* Sidebar Navigation (horizontal scrollable pill bar on Android/mobile) */}
          <nav
            style={{
              background: 'var(--bg-elev)',
              borderRight: isMobile ? 'none' : '1px solid var(--border)',
              borderBottom: isMobile ? '1px solid var(--border)' : 'none',
              padding: isMobile ? '8px 10px' : 10,
              display: 'flex',
              flexDirection: isMobile ? 'row' : 'column',
              gap: isMobile ? 6 : 4,
              overflowX: isMobile ? 'auto' : 'hidden',
              overflowY: isMobile ? 'hidden' : 'auto',
              flexShrink: 0,
              WebkitOverflowScrolling: 'touch',
            }}
          >
            {sidebarItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCapturingAction(null);
                    setActiveTab(item.id);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    padding: isMobile ? '7px 11px' : '9px 11px',
                    borderRadius: 9,
                    fontSize: isMobile ? 11.5 : 12.5,
                    fontWeight: active ? 700 : 600,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                    background: active
                      ? 'color-mix(in srgb, var(--accent) 15%, var(--panel))'
                      : 'transparent',
                    border: active
                      ? '1px solid color-mix(in srgb, var(--accent) 42%, transparent)'
                      : '1px solid transparent',
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Content Pane */}
          <div
            className="modal-content"
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            {/* TAB: GENERAL */}
            {activeTab === 'general' && (
              <>
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Globe size={13} color="var(--accent)" /> {t('settings.language')}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                      gap: 8,
                    }}
                  >
                    {(
                      [
                        { id: 'auto', label: t('settings.langAuto'), code: 'AUTO' },
                        { id: 'pt', label: t('settings.langPt'), code: 'PT' },
                        { id: 'en', label: t('settings.langEn'), code: 'EN' },
                        { id: 'es', label: t('settings.langEs'), code: 'ES' },
                      ] as const
                    ).map((opt) => {
                      const isActive =
                        opt.id === 'auto'
                          ? !settings.langExplicit
                          : settings.langExplicit && settings.lang === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            if (opt.id === 'auto') {
                              setLang(detectSystemLang(), false);
                            } else {
                              setLang(opt.id as Lang, true);
                            }
                            toast(t('toast.langChanged'), 'ok');
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: isActive
                              ? 'color-mix(in srgb, var(--accent) 16%, var(--panel))'
                              : 'var(--panel)',
                            border: isActive
                              ? '1.5px solid var(--accent)'
                              : '1px solid var(--border)',
                            fontWeight: 600,
                            fontSize: 12.5,
                          }}
                        >
                          <span>{opt.label}</span>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 800,
                              color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                            }}
                          >
                            {opt.code}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="prop-group">
                  <div className="prop-group-title">Modo de Trabalho (Workspace)</div>
                  <div className="card-grid-2">
                    <button
                      type="button"
                      onClick={() => setMode('simple')}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 6,
                        padding: 13,
                        borderRadius: 11,
                        textAlign: 'left',
                        background:
                          settings.mode === 'simple'
                            ? 'color-mix(in srgb, var(--accent) 15%, var(--panel))'
                            : 'var(--panel)',
                        border:
                          settings.mode === 'simple'
                            ? '1.5px solid var(--accent)'
                            : '1px solid var(--border)',
                      }}
                    >
                      <strong style={{ fontSize: 13.5 }}>
                        {t('mode.simple')} (iMovie)
                      </strong>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {t('mode.simpleDesc')}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMode('pro')}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 6,
                        padding: 13,
                        borderRadius: 11,
                        textAlign: 'left',
                        background:
                          settings.mode === 'pro'
                            ? 'color-mix(in srgb, var(--accent) 15%, var(--panel))'
                            : 'var(--panel)',
                        border:
                          settings.mode === 'pro'
                            ? '1.5px solid var(--accent)'
                            : '1px solid var(--border)',
                      }}
                    >
                      <strong style={{ fontSize: 13.5 }}>
                        {t('mode.pro')} (CapCut / Premiere)
                      </strong>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {t('mode.proDesc')}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="prop-group">
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {t('settings.autoCheckUpdates')}
                    </span>
                    <input
                      type="checkbox"
                      checked={settings.autoCheckUpdates}
                      onChange={(e) => setAutoCheckUpdates(e.target.checked)}
                    />
                  </label>
                </div>
              </>
            )}

            {/* TAB: THEMES */}
            {activeTab === 'themes' && (
              <>
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Palette size={13} color="var(--accent)" /> {t('settings.theme')} (8 Temas + Sistema)
                    </span>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
                      gap: 9,
                    }}
                  >
                    {/* System Auto Theme */}
                    <button
                      type="button"
                      onClick={() => {
                        setTheme('system', settings.accentOverride);
                        toast(t('toast.themeChanged'), 'ok');
                      }}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        padding: 11,
                        borderRadius: 11,
                        textAlign: 'left',
                        background:
                          settings.theme === 'system'
                            ? 'color-mix(in srgb, var(--accent) 15%, var(--panel))'
                            : 'var(--panel)',
                        border:
                          settings.theme === 'system'
                            ? '1.5px solid var(--accent)'
                            : '1px solid var(--border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Monitor size={18} color="var(--accent)" />
                        {settings.theme === 'system' && <Check size={14} color="var(--accent)" />}
                      </div>
                      <strong style={{ fontSize: 12.5 }}>{t('settings.themeSystem')}</strong>
                      <small style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                        Auto Dark / Light
                      </small>
                    </button>

                    {/* All 8 Premium Themes */}
                    {THEME_LIST.map((th) => {
                      const active = settings.theme === th.id;
                      return (
                        <button
                          key={th.id}
                          type="button"
                          onClick={() => {
                            setTheme(th.id as ThemeId, settings.accentOverride);
                            toast(t('toast.themeChanged'), 'ok');
                          }}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                            padding: 11,
                            borderRadius: 11,
                            textAlign: 'left',
                            background: active
                              ? 'color-mix(in srgb, var(--accent) 15%, var(--panel))'
                              : 'var(--panel)',
                            border: active
                              ? '1.5px solid var(--accent)'
                              : '1px solid var(--border)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div style={{ display: 'flex', gap: 4 }}>
                              {th.swatch.map((hex, i) => (
                                <span
                                  key={`${th.id}_${i}`}
                                  style={{
                                    width: 18,
                                    height: 18,
                                    borderRadius: 6,
                                    background: hex,
                                    border: '1px solid rgba(255,255,255,0.22)',
                                  }}
                                />
                              ))}
                            </div>
                            {active && <Check size={14} color="var(--accent)" />}
                          </div>
                          <strong style={{ fontSize: 12.5 }}>{th.name[lang]}</strong>
                          <small style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                            {th.scheme === 'dark' ? 'Escuro (Dark)' : 'Claro (Light)'}
                          </small>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Accent Color Swatches */}
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span>{t('settings.accentColor')}</span>
                    <button
                      className="btn sm"
                      onClick={() => {
                        setTheme(settings.theme, '');
                        toast(t('toast.themeChanged'), 'ok');
                      }}
                    >
                      <RotateCcw size={12} /> {t('settings.accentReset')}
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, padding: '4px 0' }}>
                    {ACCENT_SWATCHES.map((hex) => {
                      const active = settings.accentOverride === hex;
                      return (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => {
                            setTheme(settings.theme, hex);
                            toast(t('toast.themeChanged'), 'ok');
                          }}
                          title={hex}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: '50%',
                            background: hex,
                            display: 'grid',
                            placeItems: 'center',
                            border: active ? '2.5px solid #ffffff' : '2px solid rgba(255,255,255,0.18)',
                            boxShadow: active ? `0 0 0 2px ${hex}` : 'none',
                          }}
                        >
                          {active && <Check size={14} color="#ffffff" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* TAB: KEYBOARD SHORTCUTS */}
            {activeTab === 'shortcuts' && (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 13.5 }}>{t('shortcuts.title')}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {t('shortcuts.subtitle')}
                    </div>
                  </div>
                  <button
                    className="btn sm"
                    onClick={() => {
                      setCapturingAction(null);
                      resetShortcuts();
                      toast(t('toast.shortcutsReset'), 'ok');
                    }}
                  >
                    <RotateCcw size={12} /> {t('shortcuts.resetDefaults')}
                  </button>
                </div>

                <div className="search-box" style={{ margin: 0 }}>
                  <Search size={13} color="var(--text-muted)" />
                  <input
                    type="text"
                    value={shortcutSearch}
                    onChange={(e) => setShortcutSearch(e.target.value)}
                    placeholder={t('shortcuts.search')}
                  />
                </div>

                {SHORTCUT_CATEGORIES.map((cat) => {
                  const list = filteredShortcuts.filter((s) => s.category === cat.id);
                  if (list.length === 0) return null;
                  return (
                    <div key={cat.id} className="prop-group">
                      <div className="prop-group-title">{t(cat.labelKey)}</div>
                      {list.map((entry) => {
                        const isCapturing = capturingAction === entry.action;
                        const combo =
                          settings.shortcuts[entry.action] ||
                          DEFAULT_SHORTCUTS[entry.action];
                        return (
                          <div
                            key={entry.action}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              padding: '6px 8px',
                              borderRadius: 8,
                              background: 'var(--panel)',
                              border: '1px solid var(--border)',
                            }}
                          >
                            <span style={{ fontSize: 12.5 }}>{t(entry.labelKey)}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setCapturingAction(isCapturing ? null : entry.action)
                              }
                              style={{
                                minWidth: 118,
                                padding: '5px 10px',
                                borderRadius: 7,
                                fontFamily: "'JetBrains Mono', monospace",
                                fontSize: 11.5,
                                fontWeight: 700,
                                background: isCapturing
                                  ? 'color-mix(in srgb, var(--gold) 20%, var(--bg))'
                                  : 'var(--bg)',
                                color: isCapturing ? 'var(--gold)' : 'var(--accent)',
                                border: isCapturing
                                  ? '1.5px solid var(--gold)'
                                  : '1px solid var(--border-strong)',
                              }}
                            >
                              {isCapturing ? t('shortcuts.pressKeys') : formatShortcut(combo)}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </>
            )}

            {/* TAB: HARDWARE (GPU & MEMORY) */}
            {activeTab === 'hardware' && (
              <>
                <HardwareExtras />
                <div className="prop-group">
                  <div className="prop-group-title">{t('settings.hardwareTitle')}</div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 9,
                        background: 'var(--panel)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        {t('settings.cpuThreads')}
                      </div>
                      <strong style={{ fontSize: 16, fontFamily: "'JetBrains Mono', monospace" }}>
                        {hardwareDetected.cpuThreads} threads
                      </strong>
                    </div>

                    <div
                      style={{
                        padding: 10,
                        borderRadius: 9,
                        background: 'var(--panel)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        {t('settings.ffmpegStatus')}
                      </div>
                      <strong
                        style={{
                          fontSize: 13.5,
                          color: hardwareDetected.ffmpegAvailable
                            ? 'var(--ok)'
                            : 'var(--gold)',
                        }}
                      >
                        {hardwareDetected.ffmpegAvailable
                          ? t('settings.available')
                          : t('settings.unavailable')}
                      </strong>
                    </div>

                    <div
                      style={{
                        padding: 10,
                        borderRadius: 9,
                        background: 'var(--panel)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      {!!hardwareDetected.gpuAdapters?.length && (
                        <ul style={{ margin: '0 0 6px', paddingInlineStart: 16, fontSize: 12 }}>
                          {hardwareDetected.gpuAdapters.map((adapter, index) => <li key={`${index}-${adapter}`}>{adapter}</li>)}
                        </ul>
                      )}
                      {hardwareDetected.previewRenderer && (
                        <div style={{ fontSize: 11, marginBottom: 6 }}>WebGL · {hardwareDetected.previewRenderer}</div>
                      )}
                      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        Encoders GPU
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                        {hardwareDetected.gpuEncoders.length > 0 ? (
                          hardwareDetected.gpuEncoders.map((enc) => (
                            <span key={enc} className="gpu-chip" style={{ padding: '2px 7px' }}>
                              {enc}
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            libx264 (CPU)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="prop-group">
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 12.5 }}>{t('settings.gpuAcceleration')}</span>
                    <input
                      type="checkbox"
                      checked={settings.hardware.gpuAcceleration}
                      onChange={(e) =>
                        updateHardwareSettings({ gpuAcceleration: e.target.checked })
                      }
                    />
                  </label>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t('settings.preferredEncoder')}</label>
                    <select
                      className="select"
                      value={settings.hardware.preferredEncoder}
                      onChange={(e) =>
                        updateHardwareSettings({ preferredEncoder: e.target.value })
                      }
                    >
                      {availableEncoders.map((enc) => (
                        <option key={enc} value={enc}>
                          {enc === 'auto' ? 'Auto (Melhor GPU)' : enc}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <span style={{ fontSize: 12.5 }}>{t('settings.optimizeOnImport')}</span>
                    <select
                      className="select"
                      style={{ width: 'auto', minWidth: 170 }}
                      value={settings.hardware.optimizeOnImport ?? 'auto'}
                      onChange={(e) =>
                        updateHardwareSettings({
                          optimizeOnImport: e.target.value as 'auto' | 'always' | 'off',
                        })
                      }
                    >
                      <option value="auto">{t('settings.optimizeAuto')}</option>
                      <option value="always">{t('settings.optimizeAlways')}</option>
                      <option value="off">{t('settings.optimizeOff')}</option>
                    </select>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <span style={{ fontSize: 12.5 }} title={t('settings.previewEngineHint')}>
                      {t('settings.previewEngine')}
                    </span>
                    <select
                      className="select"
                      style={{ width: 'auto', minWidth: 170 }}
                      value={settings.hardware.previewEngine ?? 'webview'}
                      onChange={(e) =>
                        updateHardwareSettings({ previewEngine: e.target.value as 'native' | 'webview', previewEngineV2: true })
                      }
                    >
                      <option value="native">{t('settings.previewEngineNative')}</option>
                      <option value="webview">{t('settings.previewEngineWebview')}</option>
                    </select>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <span style={{ fontSize: 12.5 }} title={t('settings.audioLatencyHint')}>
                      {t('settings.audioLatency')}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="range"
                        min={0}
                        max={400}
                        step={10}
                        value={settings.hardware.audioLatencyMs ?? 0}
                        onChange={(e) => updateHardwareSettings({ audioLatencyMs: Number(e.target.value) })}
                      />
                      <span style={{ fontSize: 12, minWidth: 48, textAlign: 'right' }}>
                        {settings.hardware.audioLatencyMs ?? 0} ms
                      </span>
                    </span>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 12.5 }}>{t('settings.autoProxy4k')}</span>
                    <input
                      type="checkbox"
                      checked={settings.hardware.autoProxy4k}
                      onChange={(e) =>
                        updateHardwareSettings({ autoProxy4k: e.target.checked })
                      }
                    />
                  </label>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                      {t('settings.proxyResolution')}
                    </span>
                    <div className="segmented">
                      {([540, 720, 1080] as const).map((res) => (
                        <button
                          key={res}
                          type="button"
                          className={
                            settings.hardware.proxyResolution === res ? 'active' : ''
                          }
                          onClick={() => updateHardwareSettings({ proxyResolution: res })}
                        >
                          {res}p
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>{t('settings.ramCacheLimit')}</span>
                      <span>{settings.hardware.ramCacheLimitMb} MB</span>
                    </div>
                    <input
                      type="range"
                      min={512}
                      max={8192}
                      step={256}
                      value={settings.hardware.ramCacheLimitMb}
                      onChange={(e) =>
                        updateHardwareSettings({
                          ramCacheLimitMb: Number(e.target.value),
                        })
                      }
                    />
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                      {t('settings.previewQuality')}
                    </span>
                    <div className="segmented">
                      {(
                        [
                          { id: 'full', label: t('settings.qualityFull') },
                          { id: 'half', label: t('settings.qualityHalf') },
                          { id: 'quarter', label: t('settings.qualityQuarter') },
                        ] as const
                      ).map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          className={
                            settings.hardware.previewQuality === q.id ? 'active' : ''
                          }
                          onClick={() => updateHardwareSettings({ previewQuality: q.id })}
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 12.5 }}>{t('settings.realtimeWaveforms')}</span>
                    <input
                      type="checkbox"
                      checked={settings.hardware.realtimeWaveforms}
                      onChange={(e) =>
                        updateHardwareSettings({ realtimeWaveforms: e.target.checked })
                      }
                    />
                  </label>
                </div>
              </>
            )}

            {/* TAB: PERMISSIONS */}
            {activeTab === 'permissions' && (
              <>
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span>{t('settings.permissionsTitle')}</span>
                    <button
                      className="btn sm"
                      onClick={() => void refreshPermStatus()}
                    >
                      <RefreshCw size={12} /> {t('common.refresh')}
                    </button>
                  </div>
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
                    {t('settings.permissionsDesc')}
                  </p>

                  {isMacDesktop() ? <PermissionRows /> : [
                    {
                      key: 'mic' as const,
                      label: t('settings.permMic'),
                      icon: <Mic size={16} color="var(--accent)" />,
                    },
                    {
                      key: 'camera' as const,
                      label: t('settings.permCamera'),
                      icon: <Camera size={16} color="var(--ok)" />,
                    },
                    {
                      key: 'media' as const,
                      label: t('settings.permMedia'),
                      icon: <FolderOpen size={16} color="var(--gold)" />,
                    },
                    {
                      key: 'notify' as const,
                      label: t('settings.permNotify'),
                      icon: <Bell size={16} color="var(--pink)" />,
                    },
                  ].map((item) => (
                    <div
                      key={item.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '9px 11px',
                        borderRadius: 9,
                        background: 'var(--panel)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9, fontSize: 12.5 }}>
                        {item.icon} {item.label}
                      </span>
                      {renderPermBadge(permStatus[item.key])}
                    </div>
                  ))}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
                    <button
                      className="btn primary"
                      disabled={permBusy}
                      onClick={() => void handleRequestAllPerms()}
                    >
                      <ShieldCheck size={14} /> {t('perm.allowAll')}
                    </button>
                    <button
                      className="btn"
                      onClick={async () => {
                        const opened = await openAppSettings();
                        if (!opened) {
                          toast(
                            t('settings.openSettingsManually'),
                            'info',
                          );
                        }
                      }}
                    >
                      <ExternalLink size={14} /> {t('settings.openSystemSettings')}
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* TAB: UPDATES */}
            {activeTab === 'updates' && (
              <>
                <div className="prop-group">
                  <div className="prop-group-title">{t('settings.updatesTitle')}</div>
                  <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)' }}>
                    {t('settings.updatesDesc')}
                  </p>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {t('settings.currentVersion')}
                      </div>
                      <strong style={{ fontSize: 16, fontFamily: "'JetBrains Mono', monospace" }}>
                        v{updateResult?.currentVersion || APP_VERSION}
                      </strong>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        className="btn primary"
                        disabled={checkingUpdate}
                        onClick={() => void handleCheckUpdates()}
                      >
                        {checkingUpdate ? (
                          <>
                            <Loader2
                              size={14}
                              style={{ animation: 'vfxSpinSlow 1s linear infinite' }}
                            />{' '}
                            {t('settings.checking')}
                          </>
                        ) : (
                          <>
                            <RefreshCw size={14} /> Verificar Atualizações Agora
                          </>
                        )}
                      </button>
                      <button
                        className="btn"
                        onClick={() => void openUrl(RELEASES_PAGE_URL)}
                      >
                        <ExternalLink size={14} /> GitHub Releases
                      </button>
                    </div>
                  </div>

                  {updateResult && !updateResult.hasUpdate && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '9px 12px',
                        borderRadius: 9,
                        background: 'color-mix(in srgb, var(--ok) 14%, var(--bg))',
                        border: '1px solid color-mix(in srgb, var(--ok) 40%, transparent)',
                        color: 'var(--ok)',
                        fontSize: 12.5,
                        fontWeight: 600,
                      }}
                    >
                      <CheckCircle2 size={16} /> {t('settings.upToDate')}
                    </div>
                  )}

                  {updateResult && updateResult.hasUpdate && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                        padding: 12,
                        borderRadius: 10,
                        background: 'color-mix(in srgb, var(--accent) 12%, var(--panel))',
                        border: '1px solid color-mix(in srgb, var(--accent) 45%, transparent)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                          <ArrowUpCircle size={15} color="var(--gold)" />{' '}
                          {t('settings.updateAvailable', { version: updateResult.latestVersion })}
                        </strong>
                        <button
                          className="btn primary"
                          disabled={installProgress !== null}
                          onClick={() => void handleDownloadInstall()}
                        >
                          <Download size={14} /> {t('settings.downloadInstall')}
                        </button>
                      </div>

                      {installProgress && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <div style={{ fontSize: 11.5, color: 'var(--accent)', fontWeight: 700 }}>
                            {installProgress.stage === 'verifying'
                              ? t('settings.verifyingSha')
                              : installProgress.stage === 'installing'
                                ? t('settings.installing')
                                : t('settings.downloading', { percent: installProgress.percent })}
                          </div>
                          <div
                            style={{
                              height: 8,
                              borderRadius: 99,
                              background: 'var(--bg)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${installProgress.percent}%`,
                                height: '100%',
                                background: 'var(--accent)',
                              }}
                            />
                          </div>
                        </div>
                      )}

                      {updateResult.releaseNotes && (
                        <div>
                          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>
                            {t('settings.releaseNotes')}
                          </div>
                          <pre
                            style={{
                              margin: 0,
                              padding: 10,
                              borderRadius: 8,
                              background: 'var(--bg)',
                              border: '1px solid var(--border)',
                              fontSize: 11.5,
                              whiteSpace: 'pre-wrap',
                              maxHeight: 160,
                              overflowY: 'auto',
                              fontFamily: 'inherit',
                            }}
                          >
                            {updateResult.releaseNotes}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}

                  {updateError && (
                    <div
                      style={{
                        padding: '8px 11px',
                        borderRadius: 9,
                        background: 'color-mix(in srgb, var(--danger) 14%, var(--bg))',
                        color: '#fda4af',
                        fontSize: 12,
                      }}
                    >
                      {t('settings.updateError', { error: updateError })}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB: ABOUT */}
            {activeTab === 'about' && (
              <div
                className="prop-group"
                style={{ alignItems: 'center', textAlign: 'center', padding: 22, gap: 12 }}
              >
                <Logo size={76} />
                <div>
                  <h3 style={{ margin: '0 0 4px', fontSize: 20, fontWeight: 800 }}>
                    {t('app.name')}
                  </h3>
                  <div style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                    <span className="gpu-chip">v{APP_VERSION}</span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '3px 9px',
                        borderRadius: 99,
                        background: 'var(--panel-2)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      GPL-3.0-or-later
                    </span>
                  </div>
                </div>

                <p style={{ margin: 0, maxWidth: 480, color: 'var(--text-muted)', fontSize: 12.5 }}>
                  {t('settings.aboutDesc')}
                </p>

                <div
                  style={{
                    width: '100%',
                    maxWidth: 460,
                    padding: 14,
                    borderRadius: 12,
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <strong style={{ fontSize: 13.5 }}>
                    Desenvolvido por Bruno Albertini | Gestão Cultural Pro
                  </strong>
                  <button
                    className="link-btn"
                    onClick={() => void openUrl(DEV_URL)}
                  >
                    https://www.gestaoculturalpro.com.br <ExternalLink size={12} />
                  </button>
                  <small style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                    {t('support.freeBadge')}
                  </small>
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 }}>
                  <button
                    className="btn"
                    style={{
                      background: 'linear-gradient(135deg, #f45b84 0%, #e11d48 100%)',
                      color: '#ffffff',
                      borderColor: 'transparent',
                    }}
                    onClick={() => {
                      useUiStore.getState().openModal('settings', false);
                      useUiStore.getState().openModal('support', true);
                    }}
                  >
                    <Heart size={15} fill="currentColor" /> Apoiar o Projeto ♥
                  </button>
                  <button
                    className="btn"
                    onClick={() => void openUrl(GITHUB_URL)}
                  >
                    <ExternalLink size={14} /> {t('settings.githubRepo')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn primary" onClick={close}>
            {t('common.done')}
          </button>
        </div>
      </div>
    </div>
  );
};
