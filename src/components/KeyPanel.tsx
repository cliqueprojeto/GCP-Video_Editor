import React, { useState } from 'react';
import { Pipette, RotateCcw, Wand2 } from 'lucide-react';
import type { KeyConfig, Lang, TimelineClip } from '../types/editor';
import { DEFAULT_KEY, detectBackgroundColor } from '../lib/chromaKey';
import { openFrameReader } from '../lib/frameGrab';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore } from '../store/uiStore';
import { useT } from '../i18n';

const L: Record<string, Record<Lang, string>> = {
  title: { pt: 'Chroma Key & Troca de Fundo', en: 'Chroma Key & Background Swap', es: 'Chroma Key & Cambio de Fondo' },
  enable: { pt: 'Remover fundo', en: 'Remove background', es: 'Quitar fondo' },
  mode: { pt: 'Modo', en: 'Mode', es: 'Modo' },
  chroma: { pt: 'Tela verde/azul', en: 'Green/blue screen', es: 'Pantalla verde/azul' },
  color: { pt: 'Cor selecionada', en: 'Picked color', es: 'Color elegido' },
  lumaDark: { pt: 'Remover escuro', en: 'Remove dark', es: 'Quitar oscuro' },
  lumaLight: { pt: 'Remover claro', en: 'Remove light', es: 'Quitar claro' },
  keyColor: { pt: 'Cor a remover', en: 'Color to remove', es: 'Color a quitar' },
  pick: { pt: 'Conta-gotas (clique na prévia)', en: 'Eyedropper (click the preview)', es: 'Cuentagotas (clic en la vista)' },
  picking: { pt: 'Clique na cor do fundo na prévia…', en: 'Click the background color in the preview…', es: 'Haz clic en el color de fondo en la vista…' },
  auto: { pt: 'Detectar fundo automaticamente (IA)', en: 'Auto-detect background (AI)', es: 'Detectar fondo automáticamente (IA)' },
  detected: { pt: 'Fundo detectado', en: 'Background detected', es: 'Fondo detectado' },
  notDetected: { pt: 'Não foi possível analisar este clipe', en: 'Could not analyze this clip', es: 'No se pudo analizar este clip' },
  similarity: { pt: 'Tolerância', en: 'Similarity', es: 'Tolerancia' },
  smoothness: { pt: 'Suavidade da borda', en: 'Edge smoothness', es: 'Suavidad del borde' },
  spill: { pt: 'Remover reflexo da cor', en: 'Spill suppression', es: 'Quitar reflejo de color' },
  invert: { pt: 'Inverter (manter só a cor)', en: 'Invert (keep only the color)', es: 'Invertir (mantener solo el color)' },
  newBg: { pt: 'Novo fundo', en: 'New background', es: 'Nuevo fondo' },
  bgNone: { pt: 'Transparente (camadas abaixo)', en: 'Transparent (layers below)', es: 'Transparente (capas debajo)' },
  bgColor: { pt: 'Cor sólida', en: 'Solid color', es: 'Color sólido' },
  bgBlur: { pt: 'Desfoque do original', en: 'Blurred original', es: 'Original desenfocado' },
  reset: { pt: 'Redefinir', en: 'Reset', es: 'Restablecer' },
  hint: {
    pt: 'Dica: coloque outro vídeo ou imagem numa trilha abaixo para usá-lo como novo fundo.',
    en: 'Tip: put another video or image on a track below to use it as the new background.',
    es: 'Consejo: pon otro video o imagen en una pista inferior para usarlo como fondo nuevo.',
  },
};

const SWATCHES = ['#00ff00', '#00b140', '#0047bb', '#ffffff', '#000000'];

export const KeyPanel: React.FC<{ clip: TimelineClip }> = ({ clip }) => {
  const { lang } = useT();
  const updateClip = useEditorStore((s) => s.updateClip);
  const picking = useUiStore((s) => !!s.eyedropper);
  const [busy, setBusy] = useState(false);
  const key: KeyConfig = { ...DEFAULT_KEY, ...(clip.key ?? {}) };

  const patch = (p: Partial<KeyConfig>, record = true) => updateClip(clip.id, { key: { ...key, ...p } }, record);

  const startPick = () => {
    const ui = useUiStore.getState();
    if (ui.eyedropper) {
      ui.setEyedropper(null);
      return;
    }
    // Show the untouched frame while picking.
    const wasMode = key.mode;
    patch({ enabled: false }, false);
    ui.setEyedropper((hex) => {
      const cur = useEditorStore.getState().project.clips.find((c) => c.id === clip.id);
      const base = { ...DEFAULT_KEY, ...(cur?.key ?? {}) };
      updateClip(clip.id, { key: { ...base, enabled: true, color: hex, mode: wasMode === 'chroma' || wasMode === 'color' ? wasMode : 'color' } }, true);
    });
    toast(L.picking[lang], 'info');
  };

  const autoDetect = async () => {
    const asset = useEditorStore.getState().project.assets.find((a) => a.id === clip.assetId);
    if (!asset) return;
    setBusy(true);
    try {
      const reader = await openFrameReader(asset);
      const ph = useEditorStore.getState().playhead;
      const local = Math.max(0, Math.min(clip.duration, ph - clip.start));
      const frame = await reader?.read((clip.trimStart || 0) + local * (clip.speed || 1), 320);
      reader?.dispose();
      const hex = frame ? detectBackgroundColor(frame.canvas, frame.w, frame.h) : null;
      if (!hex) {
        toast(L.notDetected[lang], 'warn');
        return;
      }
      // Saturated green/blue → chroma; anything else → exact color select.
      const n = parseInt(hex.slice(1), 16);
      const r = (n >> 16) & 255;
      const g = (n >> 8) & 255;
      const b = n & 255;
      const isScreen = (g > r * 1.3 && g > b * 1.15) || (b > r * 1.3 && b > g * 1.1);
      patch({ enabled: true, color: hex, mode: isScreen ? 'chroma' : 'color', similarity: isScreen ? 38 : 22 });
      toast(`${L.detected[lang]}: ${hex}`, 'ok');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="prop-group">
      <div className="prop-group-title">
        <span>{L.title[lang]}</span>
        <button className="link-btn" style={{ fontSize: 10.5, color: 'var(--accent)' }} onClick={() => patch({ ...DEFAULT_KEY })}>
          <RotateCcw size={11} /> {L.reset[lang]}
        </button>
      </div>

      <label className="key-toggle">
        <input type="checkbox" checked={key.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
        <span>{L.enable[lang]}</span>
      </label>

      <button className="btn key-auto" disabled={busy} onClick={() => void autoDetect()}>
        <Wand2 size={14} /> {busy ? '…' : L.auto[lang]}
      </button>

      <div className="field">
        <label>{L.mode[lang]}</label>
        <select className="select" value={key.mode} onChange={(e) => patch({ mode: e.target.value as KeyConfig['mode'], enabled: true })}>
          <option value="chroma">{L.chroma[lang]}</option>
          <option value="color">{L.color[lang]}</option>
          <option value="luma-dark">{L.lumaDark[lang]}</option>
          <option value="luma-light">{L.lumaLight[lang]}</option>
        </select>
      </div>

      {(key.mode === 'chroma' || key.mode === 'color') && (
        <div className="field">
          <label>{L.keyColor[lang]}</label>
          <div className="key-color-row">
            <input type="color" value={key.color} onChange={(e) => patch({ color: e.target.value, enabled: true })} />
            {SWATCHES.map((c) => (
              <button
                key={c}
                className={`key-swatch ${key.color.toLowerCase() === c ? 'active' : ''}`}
                style={{ background: c }}
                title={c}
                onClick={() => patch({ color: c, enabled: true })}
              />
            ))}
            <button className={`btn key-pick ${picking ? 'active' : ''}`} onClick={startPick} title={L.pick[lang]}>
              <Pipette size={14} />
            </button>
          </div>
        </div>
      )}

      <Range label={L.similarity[lang]} value={key.similarity} onChange={(v) => patch({ similarity: v }, false)} />
      <Range label={L.smoothness[lang]} value={key.smoothness} onChange={(v) => patch({ smoothness: v }, false)} />
      {(key.mode === 'chroma' || key.mode === 'color') && (
        <Range label={L.spill[lang]} value={key.spill} onChange={(v) => patch({ spill: v }, false)} />
      )}
      <label className="key-toggle">
        <input type="checkbox" checked={!!key.invert} onChange={(e) => patch({ invert: e.target.checked })} />
        <span>{L.invert[lang]}</span>
      </label>

      <div className="field">
        <label>{L.newBg[lang]}</label>
        <div className="segmented" style={{ width: '100%', flexWrap: 'wrap' }}>
          {(
            [
              ['transparent', L.bgNone[lang]],
              ['color', L.bgColor[lang]],
              ['blur', L.bgBlur[lang]],
            ] as const
          ).map(([m, label]) => (
            <button key={m} className={key.bgMode === m ? 'active' : ''} onClick={() => patch({ bgMode: m })}>
              {label}
            </button>
          ))}
        </div>
        {key.bgMode === 'color' && (
          <input
            type="color"
            value={key.bgColor}
            onChange={(e) => patch({ bgColor: e.target.value })}
            style={{ width: '100%', height: 30, marginTop: 6, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
          />
        )}
      </div>
      <p className="motion-hint">{L.hint[lang]}</p>
    </div>
  );
};

const Range: React.FC<{ label: string; value: number; onChange: (v: number) => void }> = ({ label, value, onChange }) => (
  <div className="slider-row">
    <div className="slider-head">
      <span>{label}</span>
      <span>{Math.round(value)}</span>
    </div>
    <input
      type="range"
      min={0}
      max={100}
      step={1}
      value={value}
      onPointerDown={() => useEditorStore.getState().pushHistory()}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  </div>
);
