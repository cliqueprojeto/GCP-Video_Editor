import React from 'react';
import {
  Film,
  Flame,
  Layers,
  Mic,
  Music,
  Palette,
  Scissors,
  Sliders,
  Sticker,
  Subtitles,
  Type,
  Wand2,
  X,
} from 'lucide-react';
import { PreviewStage } from './PreviewStage';
import { Timeline } from './Timeline';
import { AssetPanel } from './AssetPanel';
import { InspectorPanel } from './InspectorPanel';
import { SplitHandle } from './SplitHandle';
import { useUiStore, type AssetTab } from '../store/uiStore';
import { useEditorStore } from '../store/editorStore';
import { useT } from '../i18n';

export const MobileWorkspace: React.FC = () => {
  const { t } = useT();
  const isLandscape = useUiStore((s) => s.isLandscape);
  const assetTab = useUiStore((s) => s.assetTab);
  const setAssetTab = useUiStore((s) => s.setAssetTab);
  const mobileSheetOpen = useUiStore((s) => s.mobileSheetOpen);
  const setMobileSheetOpen = useUiStore((s) => s.setMobileSheetOpen);
  const openModal = useUiStore((s) => s.openModal);
  const splitAtPlayhead = useEditorStore((s) => s.splitAtPlayhead);
  const drawerMode = useUiStore((s) => s.mobileDrawerMode);
  const setDrawerMode = useUiStore((s) => s.setMobileDrawerMode);
  const layout = useUiStore((s) => s.layout);
  const updateLayout = useUiStore((s) => s.updateLayout);
  const resetLayoutKey = useUiStore((s) => s.resetLayoutKey);
  const viewportWidth = useUiStore((s) => s.viewportWidth);
  const viewportHeight = useUiStore((s) => s.viewportHeight);

  const openAssetDrawer = (tab: AssetTab) => {
    setAssetTab(tab);
    setDrawerMode('assets');
    setMobileSheetOpen(true);
  };

  const openInspectorDrawer = () => {
    setDrawerMode('inspector');
    setMobileSheetOpen(true);
  };

  if (isLandscape) {
    // 100% Native Android Landscape Studio Layout with Resizable Horizontal & Vertical Splitters
    const sidePct = layout.mobileLandscapeSidePct;
    const previewPct = Math.max(36, 100 - sidePct);
    return (
      <div
        className="mobile-landscape-grid"
        style={{
          gridTemplateRows: `minmax(140px, 1fr) 8px ${layout.mobileLandscapeTimelineHeight}px`,
        }}
      >
        <div
          className="mobile-landscape-top"
          style={{
            gridTemplateColumns: `${previewPct}% 8px minmax(0, 1fr)`,
          }}
        >
          <PreviewStage compact />
          <SplitHandle
            orientation="vertical"
            onDelta={(dx) => {
              const deltaPct = (dx / Math.max(360, viewportWidth)) * 100;
              updateLayout({ mobileLandscapeSidePct: layout.mobileLandscapeSidePct - deltaPct });
            }}
            onReset={() => resetLayoutKey('mobileLandscapeSidePct')}
          />
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, background: 'var(--panel)' }}>
            <div
              style={{
                display: 'flex',
                gap: 4,
                padding: 6,
                background: 'var(--bg-elev)',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <button
                className={`btn sm ${drawerMode === 'assets' ? 'primary' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setDrawerMode('assets')}
              >
                <Layers size={12} /> {t('mobile.library')}
              </button>
              <button
                className={`btn sm ${drawerMode === 'inspector' ? 'primary' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setDrawerMode('inspector')}
              >
                <Sliders size={12} /> {t('mobile.inspector')}
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex' }}>
              {drawerMode === 'assets' ? <AssetPanel compact /> : <InspectorPanel />}
            </div>
          </div>
        </div>
        <SplitHandle
          orientation="horizontal"
          onDelta={(dy) => updateLayout({ mobileLandscapeTimelineHeight: layout.mobileLandscapeTimelineHeight - dy })}
          onReset={() => resetLayoutKey('mobileLandscapeTimelineHeight')}
        />
        <Timeline />
      </div>
    );
  }

  // 100% Native Android Portrait CapCut-Style Ergonomic Layout with Resizable Preview/Timeline Divider
  return (
    <div className="mobile-shell">
      <div
        className="mobile-portrait-stage"
        style={{ height: `${layout.mobilePortraitStagePct}%`, minHeight: 160, maxHeight: '68%' }}
      >
        <PreviewStage compact />
      </div>

      <SplitHandle
        orientation="horizontal"
        onDelta={(dy) => {
          const usableH = Math.max(320, viewportHeight - 110);
          const deltaPct = (dy / usableH) * 100;
          updateLayout({ mobilePortraitStagePct: layout.mobilePortraitStagePct + deltaPct });
        }}
        onReset={() => resetLayoutKey('mobilePortraitStagePct')}
      />

      <div className="mobile-portrait-timeline">
        <Timeline />
      </div>

      {mobileSheetOpen && (
        <div className="mobile-drawer">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 12px',
              background: 'var(--bg-elev)',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <strong style={{ fontSize: 12.5 }}>
              {drawerMode === 'inspector' ? t('mobile.inspector') : t('mobile.library')}
            </strong>
            <button
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={() => setMobileSheetOpen(false)}
              aria-label={t('common.close')}
            >
              <X size={14} />
            </button>
          </div>
          <div className="mobile-drawer-body" style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex' }}>
            {drawerMode === 'assets' ? <AssetPanel compact /> : <InspectorPanel />}
          </div>
        </div>
      )}

      <nav className="mobile-bottom-nav" aria-label="Editor tools">
        <button
          className={`mobile-nav-btn ${mobileSheetOpen && drawerMode === 'assets' && assetTab === 'media' ? 'active' : ''}`}
          onClick={() => openAssetDrawer('media')}
        >
          <Film size={17} />
          <span>{t('tabs.media')}</span>
        </button>
        <button className="mobile-nav-btn" onClick={() => splitAtPlayhead()}>
          <Scissors size={17} color="var(--gold)" />
          <span>{t('mobile.split')}</span>
        </button>
        <button
          className={`mobile-nav-btn ${mobileSheetOpen && drawerMode === 'inspector' ? 'active' : ''}`}
          onClick={openInspectorDrawer}
        >
          <Sliders size={17} />
          <span>{t('mobile.inspector')}</span>
        </button>
        <button
          className={`mobile-nav-btn ${mobileSheetOpen && drawerMode === 'assets' && assetTab === 'transitions' ? 'active' : ''}`}
          onClick={() => openAssetDrawer('transitions')}
        >
          <Wand2 size={17} />
          <span>{t('tabs.transitions')}</span>
        </button>
        <button
          className={`mobile-nav-btn ${mobileSheetOpen && drawerMode === 'assets' && assetTab === 'text' ? 'active' : ''}`}
          onClick={() => openAssetDrawer('text')}
        >
          <Type size={17} />
          <span>{t('tabs.text')}</span>
        </button>
        <button
          className={`mobile-nav-btn ${mobileSheetOpen && drawerMode === 'assets' && assetTab === 'subtitles' ? 'active' : ''}`}
          onClick={() => openAssetDrawer('subtitles')}
        >
          <Subtitles size={17} />
          <span>{t('tabs.subtitles')}</span>
        </button>
        <button
          className={`mobile-nav-btn ${mobileSheetOpen && drawerMode === 'assets' && assetTab === 'filters' ? 'active' : ''}`}
          onClick={() => openAssetDrawer('filters')}
        >
          <Palette size={17} />
          <span>{t('tabs.filters')}</span>
        </button>
        <button
          className={`mobile-nav-btn ${mobileSheetOpen && drawerMode === 'assets' && assetTab === 'vfx' ? 'active' : ''}`}
          onClick={() => openAssetDrawer('vfx')}
        >
          <Flame size={17} />
          <span>{t('tabs.vfx')}</span>
        </button>
        <button
          className={`mobile-nav-btn ${mobileSheetOpen && drawerMode === 'assets' && assetTab === 'stickers' ? 'active' : ''}`}
          onClick={() => openAssetDrawer('stickers')}
        >
          <Sticker size={17} />
          <span>{t('tabs.stickers')}</span>
        </button>
        <button
          className={`mobile-nav-btn ${mobileSheetOpen && drawerMode === 'assets' && assetTab === 'audio' ? 'active' : ''}`}
          onClick={() => openAssetDrawer('audio')}
        >
          <Music size={17} />
          <span>{t('tabs.audio')}</span>
        </button>
        <button className="mobile-nav-btn" onClick={() => openModal('voiceover', true)}>
          <Mic size={17} color="#fb7185" />
          <span>{t('timeline.voiceover')}</span>
        </button>
      </nav>
    </div>
  );
};
