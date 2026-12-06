import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Lang, MotionConfig, TimelineClip } from '../types/editor';
import { DEFAULT_MOTION, MOTION_PRESETS, evaluateMotion, type MotionCategory } from '../lib/motion';
import { useEditorStore } from '../store/editorStore';
import { useT } from '../i18n';

const L: Record<string, Record<Lang, string>> = {
  maskTitle: { pt: 'Animações da máscara', en: 'Mask animations', es: 'Animaciones de la máscara' },
  title: { pt: 'Banco de Animações', en: 'Animation Bank', es: 'Banco de Animaciones' },
  in: { pt: 'Entrada', en: 'Entrance', es: 'Entrada' },
  out: { pt: 'Saída', en: 'Exit', es: 'Salida' },
  loop: { pt: 'Ênfase (loop)', en: 'Emphasis (loop)', es: 'Énfasis (bucle)' },
  path: { pt: 'Movimento & Posição', en: 'Movement & Position', es: 'Movimiento & Posición' },
  none: { pt: 'Nenhuma', en: 'None', es: 'Ninguna' },
  inDur: { pt: 'Duração da entrada', en: 'Entrance duration', es: 'Duración de entrada' },
  outDur: { pt: 'Duração da saída', en: 'Exit duration', es: 'Duración de salida' },
  speed: { pt: 'Velocidade do loop', en: 'Loop speed', es: 'Velocidad del bucle' },
  amount: { pt: 'Intensidade do movimento', en: 'Motion strength', es: 'Intensidad del movimiento' },
  hint: {
    pt: 'Passe o mouse (ou toque) numa animação para pré-visualizar. Combine entrada, ênfase, movimento e saída.',
    en: 'Hover (or tap) an animation to preview it. Combine entrance, emphasis, movement and exit.',
    es: 'Pasa el ratón (o toca) una animación para previsualizar. Combina entrada, énfasis, movimiento y salida.',
  },
  reset: { pt: 'Limpar', en: 'Clear', es: 'Limpiar' },
};

const CATS: MotionCategory[] = ['in', 'loop', 'path', 'out'];

/** Small live preview of the current (or hovered) combination. Pauses during main video playback. */
const MotionPreview: React.FC<{ motion: MotionConfig }> = ({ motion }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const playing = useEditorStore((s) => s.playing);
  useEffect(() => {
    if (playing) return;
    let raf = 0;
    const t0 = performance.now();
    let lastDraw = 0;
    const cycle = 3.2;
    const loop = (now: number) => {
      if (now - lastDraw >= 33) {
        lastDraw = now;
        const el = ref.current;
        if (el) {
          const lt = (((now - t0) / 1000) % (cycle + 0.4));
          const s = evaluateMotion(motion, Math.min(lt, cycle), cycle);
          el.style.transform = `translate(${(s.dx / 100) * 50}%, ${(s.dy / 100) * 50}%) translate(-50%, -50%) rotate(${s.rot}deg) scale(${s.scale})`;
          el.style.opacity = String(lt > cycle ? 0 : s.alpha);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [motion, playing]);
  return (
    <div className="motion-preview">
      <div className="motion-preview-box" ref={ref}>
        GCP
      </div>
    </div>
  );
};

export const MotionPanel: React.FC<{ clip: TimelineClip; target?: 'clip' | 'mask' }> = ({ clip, target = 'clip' }) => {
  const { lang } = useT();
  const updateClip = useEditorStore((s) => s.updateClip);
  const savedMotion = target === 'mask' ? clip.mask.motion : clip.motion;
  const motion: MotionConfig = { ...DEFAULT_MOTION, ...savedMotion };
  const [hover, setHover] = useState<{ cat: MotionCategory; id: string } | null>(null);

  const previewMotion = useMemo<MotionConfig>(() => {
    if (!hover) return motion;
    return { ...motion, [hover.cat]: hover.id };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover, savedMotion]);

  const patch = (p: Partial<MotionConfig>, record = true) =>
    updateClip(clip.id, target === 'mask'
      ? { mask: { ...clip.mask, motion: { ...motion, ...p } } }
      : { motion: { ...motion, ...p } }, record);

  const applyPreset = (cat: MotionCategory, id: string) => {
    patch({ [cat]: id });
    const state = useEditorStore.getState();
    if (state.playing) return;
    if (cat === 'in') {
      state.setPlayhead(clip.start + Math.min(clip.duration * 0.35, motion.inDuration * 0.25));
    } else if (cat === 'out') {
      state.setPlayhead(clip.start + clip.duration - Math.min(clip.duration * 0.35, motion.outDuration * 0.25));
    } else if (state.playhead < clip.start || state.playhead >= clip.start + clip.duration) {
      state.setPlayhead(clip.start + clip.duration * 0.25);
    }
  };

  return (
    <div className="prop-group">
      <div className="prop-group-title">
        <span>{L[target === 'mask' ? 'maskTitle' : 'title'][lang]}</span>
        <button className="link-btn" style={{ fontSize: 10.5, color: 'var(--accent)' }} onClick={() => patch({ ...DEFAULT_MOTION })}>
          <RotateCcw size={11} /> {L.reset[lang]}
        </button>
      </div>
      <MotionPreview motion={previewMotion} />
      <p className="motion-hint">{L.hint[lang]}</p>

      {CATS.map((cat) => {
        const list = MOTION_PRESETS.filter((p) => p.category === cat);
        const current = motion[cat];
        return (
          <div key={cat} className="motion-section">
            <div className="motion-section-title">{L[cat][lang]}</div>
            <div className="motion-chips">
              <button
                className={`motion-chip ${current === 'none' ? 'active' : ''}`}
                onClick={() => patch({ [cat]: 'none' } as Partial<MotionConfig>)}
              >
                {L.none[lang]}
              </button>
              {list.map((p) => (
                <button
                  key={p.id}
                  className={`motion-chip ${current === p.id ? 'active' : ''} ${p.premium ? 'premium' : ''}`}
                  onPointerEnter={() => setHover({ cat, id: p.id })}
                  onPointerLeave={() => setHover(null)}
                  onClick={() => applyPreset(cat, p.id)}
                >
                  {p.name[lang]}
                  {p.premium && <span className="motion-pro">✦</span>}
                </button>
              ))}
            </div>
            {cat === 'in' && current !== 'none' && (
              <Slider label={L.inDur[lang]} value={motion.inDuration} min={0.1} max={3} step={0.05} unit="s" onChange={(v) => patch({ inDuration: v }, false)} />
            )}
            {cat === 'out' && current !== 'none' && (
              <Slider label={L.outDur[lang]} value={motion.outDuration} min={0.1} max={3} step={0.05} unit="s" onChange={(v) => patch({ outDuration: v }, false)} />
            )}
            {cat === 'loop' && current !== 'none' && (
              <Slider label={L.speed[lang]} value={motion.loopSpeed} min={0.1} max={4} step={0.05} unit="×" onChange={(v) => patch({ loopSpeed: v }, false)} />
            )}
          </div>
        );
      })}
      <Slider label={L.amount[lang]} value={motion.amount} min={0} max={2} step={0.05} unit="×" onChange={(v) => patch({ amount: v }, false)} />
    </div>
  );
};

const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, unit, onChange }) => (
  <div className="slider-row">
    <div className="slider-head">
      <span>{label}</span>
      <span>
        {value.toFixed(2)}
        {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onPointerDown={() => useEditorStore.getState().pushHistory()}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  </div>
);
