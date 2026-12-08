import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Film, FolderOpen, LayoutGrid, Plus, Search, Trash2, X } from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore } from '../store/uiStore';
import { listLibraryProjects, type ProjectSummary } from '../lib/localDb';
import { useT } from '../i18n';

function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** Project library: open, duplicate and delete projects saved on this device. */
export type ProjectAction = () => boolean | void | Promise<boolean | void>;
export type RequestProjectAction = (action: ProjectAction) => void;

export const ProjectsModal: React.FC<{ requestProjectAction: RequestProjectAction }> = ({ requestProjectAction }) => {
  const { t, lang } = useT();
  const open = useUiStore((s) => s.projectsOpen);
  const close = () => useUiStore.getState().setProjectsOpen(false);
  const currentId = useEditorStore((s) => s.project.id);
  const recoveryAvailable = useEditorStore((s) => s.recoveryAvailable);
  const [items, setItems] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [recent] = await Promise.all([
        listLibraryProjects(),
        useEditorStore.getState().checkProjectRecovery(),
      ]);
      setItems(recent);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setConfirmId(null);
      void refresh();
    }
  }, [open, refresh]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') useUiStore.getState().setProjectsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items;
  }, [items, query]);

  if (!open) return null;

  const store = useEditorStore.getState();
  const dateFmt = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const doOpen = async (id: string) => {
    const ok = await store.openLibraryProject(id);
    if (ok) {
      toast(t('toast.projectLoaded'), 'ok');
      close();
    } else {
      toast(t('toast.projectActionFailed'), 'error');
    }
    return ok;
  };

  const doDuplicate = async (id: string) => {
    if (await store.duplicateLibraryProject(id)) {
      toast(t('projects.duplicated'), 'ok');
      void refresh();
    }
  };

  const doDelete = async (id: string) => {
    setConfirmId(null);
    if (await store.deleteLibraryProject(id)) {
      toast(t('projects.deleted'), 'ok');
      void refresh();
    }
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('projects.title')}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <LayoutGrid size={16} /> {t('projects.title')}
          </div>
          <button className="icon-btn" onClick={close} aria-label={t('common.close')}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-content">
          <p style={{ margin: '0 0 10px', color: 'var(--text-muted)', fontSize: 12 }}>{t('projects.subtitle')}</p>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            <button
              className="btn primary sm"
              onClick={() => requestProjectAction(() => {
                store.newProject(store.project.aspectRatio);
                toast(t('toast.newProject'), 'ok');
                close();
              })}
            >
              <Plus size={14} /> {t('topbar.newProject')}
            </button>
            <button
              className="btn sm"
              onClick={() => requestProjectAction(async () => {
                const ok = await store.openProjectFile();
                if (ok) {
                  toast(t('toast.projectLoaded'), 'ok');
                  close();
                }
                return ok;
              })}
            >
              <FolderOpen size={14} /> {t('projects.openFile')}
            </button>
            <label className="input-with-icon" style={{ flex: '1 1 180px', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Search size={14} />
              <input
                className="input"
                style={{ flex: 1, minWidth: 0 }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('projects.search')}
              />
            </label>
          </div>

          {recoveryAvailable && (
            <div className="project-recovery-row">
              <button className="btn sm" onClick={() => requestProjectAction(async () => {
                const recovered = await store.recoverProject();
                if (recovered) close();
                return recovered;
              })}>{t('projects.recover')}</button>
            </div>
          )}
          {!loading && filtered.length === 0 && (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>{t('projects.empty')}</div>
          )}

          <div className="project-grid">
            {filtered.map((p) => {
              const isCurrent = p.id === currentId;
              const confirming = confirmId === p.id;
              return (
                <div key={p.id} className={`project-card ${isCurrent ? 'current' : ''}`}>
                  <button
                    className="project-thumb"
                    style={{ backgroundImage: p.thumbnail ? `url("${p.thumbnail}")` : undefined, border: 0, cursor: 'pointer' }}
                    onClick={() => requestProjectAction(() => doOpen(p.id))}
                    title={t('projects.open')}
                  >
                    {!p.thumbnail && <Film size={26} />}
                  </button>
                  <div className="project-meta">
                    <strong title={p.name}>
                      {p.name}
                      {isCurrent && <span style={{ marginLeft: 6, fontSize: 10, padding: '1px 6px', borderRadius: 999, background: 'var(--accent)', color: '#fff' }}>{t('projects.current')}</span>}
                    </strong>
                    <span>
                      {dateFmt.format(new Date(p.updatedAt || Date.now()))} · {p.aspectRatio} · {fmtDuration(p.durationSec)} ·{' '}
                      {p.clipCount} {t('projects.clips')}
                    </span>
                  </div>
                  {confirming ? (
                    <div className="project-actions" style={{ flexDirection: 'column' }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {t('projects.confirmDelete', { name: p.name })}
                      </span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button className="btn danger sm" style={{ flex: 1 }} onClick={() => void doDelete(p.id)}>
                          <Trash2 size={13} /> {t('projects.delete')}
                        </button>
                        <button className="btn sm" style={{ flex: 1 }} onClick={() => setConfirmId(null)}>
                          {t('common.cancel')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="project-actions">
                      <button className="btn sm" style={{ flex: 1 }} onClick={() => requestProjectAction(() => doOpen(p.id))} disabled={isCurrent}>
                        <FolderOpen size={13} /> {t('projects.open')}
                      </button>
                      <button className="icon-btn" title={t('projects.duplicate')} onClick={() => void doDuplicate(p.id)}>
                        <Copy size={14} />
                      </button>
                      <button className="icon-btn" title={t('projects.delete')} onClick={() => setConfirmId(p.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
