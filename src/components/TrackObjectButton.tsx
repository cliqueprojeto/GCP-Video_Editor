import React, { useRef, useState } from 'react';
import { Crosshair, X } from 'lucide-react';
import type { Lang, TimelineClip } from '../types/editor';
import { trackMaskRegion } from '../lib/tracker';
import { useEditorStore } from '../store/editorStore';
import { toast } from '../store/uiStore';
import { useT } from '../i18n';

const L: Record<string, Record<Lang, string>> = {
  title: { pt: 'Rastrear objeto / pessoa (IA local)', en: 'Track object / person (local AI)', es: 'Seguir objeto / persona (IA local)' },
  hint: {
    pt: 'Posicione e dimensione a máscara sobre o objeto ou pessoa na agulha atual. O rastreador segue a seleção até o fim do clipe e cria os keyframes — use com Holofote, Desfoque, Lupa ou Inverter.',
    en: 'Place and size the mask over the object or person at the playhead. The tracker follows the selection to the end of the clip and creates keyframes — use with Spotlight, Blur, Loupe or Invert.',
    es: 'Coloca y ajusta la máscara sobre el objeto o persona en el cabezal. El seguidor sigue la selección hasta el final del clip y crea keyframes — úsalo con Foco, Desenfoque, Lupa o Invertir.',
  },
  done: { pt: 'Rastreamento concluído', en: 'Tracking finished', es: 'Seguimiento terminado' },
  fail: { pt: 'Não foi possível ler os quadros deste vídeo', en: 'Could not read this video’s frames', es: 'No se pudieron leer los cuadros de este video' },
  cancel: { pt: 'Cancelar', en: 'Cancel', es: 'Cancelar' },
};

export const TrackObjectButton: React.FC<{ clip: TimelineClip }> = ({ clip }) => {
  const { lang } = useT();
  const [progress, setProgress] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const run = async () => {
    const st = useEditorStore.getState();
    const asset = st.project.assets.find((a) => a.id === clip.assetId);
    if (!asset) return;
    const from = Math.max(0, Math.min(clip.duration - 0.1, st.playhead - clip.start));
    const ac = new AbortController();
    abortRef.current = ac;
    setProgress(0);
    try {
      const kfs = await trackMaskRegion(clip, asset, from, {
        projectW: st.project.width,
        projectH: st.project.height,
        step: clip.duration > 40 ? 0.2 : 0.1,
        signal: ac.signal,
        onProgress: (p) => setProgress(p),
      });
      if (!kfs || kfs.length < 2) {
        toast(L.fail[lang], 'warn');
        return;
      }
      const cur = useEditorStore.getState().project.clips.find((c) => c.id === clip.id);
      if (!cur) return;
      const keep = (cur.mask.keyframes ?? []).filter((k) => k.time < from - 0.01);
      useEditorStore.getState().pushHistory();
      useEditorStore.getState().updateClip(clip.id, { mask: { ...cur.mask, keyframes: [...keep, ...kfs] } }, false);
      toast(`${L.done[lang]} · ${kfs.length} keyframes`, 'ok');
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  };

  return (
    <div className="prop-group track-box">
      {progress === null ? (
        <button className="btn track-btn" onClick={() => void run()}>
          <Crosshair size={14} /> {L.title[lang]}
        </button>
      ) : (
        <div className="track-progress">
          <div className="track-bar">
            <div style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <span>{Math.round(progress * 100)}%</span>
          <button className="btn" onClick={() => abortRef.current?.abort()} title={L.cancel[lang]}>
            <X size={12} />
          </button>
        </div>
      )}
      <p className="motion-hint" style={{ marginTop: 6 }}>{L.hint[lang]}</p>
    </div>
  );
};
