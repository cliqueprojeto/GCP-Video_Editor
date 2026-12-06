/**
 * Animation bank: entrance, exit, loop (emphasis) and movement-path presets that work on any
 * visual clip (video, image, text, subtitle, sticker, icon, shape, drawing).
 *
 * The compositor turns the evaluated state into an adjusted clip transform, so every draw
 * routine (and the export) gets the animation for free.
 */
import type { Lang, MotionConfig, TransformConfig } from '../types/editor';

export type MotionCategory = 'in' | 'out' | 'loop' | 'path';

export interface MotionState {
  dx: number; // % of half-width (transform units)
  dy: number; // % of half-height
  scale: number;
  rot: number; // degrees
  alpha: number;
}

export interface MotionPreset {
  id: string;
  category: MotionCategory;
  name: Record<Lang, string>;
  premium?: boolean;
  /** p: 0 → 1. For 'in' 1 = at rest; for 'out' 1 = at rest too (q runs backwards). */
  fn: (p: number, amount: number) => Partial<MotionState>;
}

export const IDENTITY: MotionState = { dx: 0, dy: 0, scale: 1, rot: 0, alpha: 1 };

export const DEFAULT_MOTION: MotionConfig = {
  in: 'none',
  out: 'none',
  loop: 'none',
  path: 'none',
  inDuration: 0.6,
  outDuration: 0.6,
  loopSpeed: 1,
  amount: 1,
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const backOut = (p: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
};
const elasticOut = (p: number) =>
  p <= 0 ? 0 : p >= 1 ? 1 : Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
const bounceOut = (p: number) => {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (p < 1 / d1) return n1 * p * p;
  if (p < 2 / d1) return n1 * (p -= 1.5 / d1) * p + 0.75;
  if (p < 2.5 / d1) return n1 * (p -= 2.25 / d1) * p + 0.9375;
  return n1 * (p -= 2.625 / d1) * p + 0.984375;
};
const TAU = Math.PI * 2;

const n = (pt: string, en: string, es: string) => ({ pt, en, es });

// ----------------------------------------------------------------------------- entrances
const IN: MotionPreset[] = [
  { id: 'fade', category: 'in', name: n('Surgir', 'Fade In', 'Aparecer'), fn: (p) => ({ alpha: easeOut(p) }) },
  { id: 'rise', category: 'in', name: n('Subir Suave', 'Rise', 'Subir Suave'), fn: (p, a) => ({ alpha: easeOut(p), dy: (1 - easeOut(p)) * 18 * a }) },
  { id: 'slide-left', category: 'in', name: n('Entrar pela Esquerda', 'Slide from Left', 'Entrar por la Izquierda'), fn: (p, a) => ({ dx: -(1 - easeOut(p)) * 160 * a }) },
  { id: 'slide-right', category: 'in', name: n('Entrar pela Direita', 'Slide from Right', 'Entrar por la Derecha'), fn: (p, a) => ({ dx: (1 - easeOut(p)) * 160 * a }) },
  { id: 'slide-up', category: 'in', name: n('Entrar por Baixo', 'Slide from Bottom', 'Entrar por Abajo'), fn: (p, a) => ({ dy: (1 - easeOut(p)) * 160 * a }) },
  { id: 'slide-down', category: 'in', name: n('Entrar por Cima', 'Slide from Top', 'Entrar por Arriba'), fn: (p, a) => ({ dy: -(1 - easeOut(p)) * 160 * a }) },
  { id: 'zoom', category: 'in', name: n('Zoom de Entrada', 'Zoom In', 'Zoom de Entrada'), fn: (p, a) => ({ scale: 1 - (1 - easeOut(p)) * 0.8 * Math.min(1, a), alpha: easeOut(p) }) },
  { id: 'zoom-down', category: 'in', name: n('Zoom do Alto', 'Zoom Down', 'Zoom desde Arriba'), fn: (p, a) => ({ scale: 1 + (1 - easeOut(p)) * 1.4 * a, alpha: easeOut(p) }) },
  { id: 'pop', category: 'in', name: n('Pop', 'Pop', 'Pop'), fn: (p) => ({ scale: Math.max(0.01, backOut(p)), alpha: clamp01(p * 3) }) },
  { id: 'elastic', category: 'in', name: n('Elástico', 'Elastic', 'Elástico'), premium: true, fn: (p) => ({ scale: Math.max(0.01, elasticOut(p)), alpha: clamp01(p * 4) }) },
  { id: 'bounce', category: 'in', name: n('Quicar', 'Bounce Drop', 'Rebotar'), premium: true, fn: (p, a) => ({ dy: -(1 - bounceOut(p)) * 140 * a, alpha: clamp01(p * 4) }) },
  { id: 'spin', category: 'in', name: n('Girar', 'Spin In', 'Girar'), premium: true, fn: (p, a) => ({ rot: -(1 - easeOut(p)) * 360 * a, scale: Math.max(0.01, easeOut(p)), alpha: easeOut(p) }) },
  { id: 'swing', category: 'in', name: n('Balanço', 'Swing In', 'Balanceo'), premium: true, fn: (p, a) => ({ rot: (1 - elasticOut(p)) * -35 * a, alpha: clamp01(p * 3) }) },
  { id: 'roll', category: 'in', name: n('Rolar', 'Roll In', 'Rodar'), premium: true, fn: (p, a) => ({ dx: -(1 - easeOut(p)) * 150 * a, rot: -(1 - easeOut(p)) * 240 * a, alpha: clamp01(p * 2) }) },
  { id: 'drop-spin', category: 'in', name: n('Queda com Giro', 'Drop & Spin', 'Caída con Giro'), premium: true, fn: (p, a) => ({ dy: -(1 - bounceOut(p)) * 120 * a, rot: (1 - easeOut(p)) * 90 * a, alpha: clamp01(p * 3) }) },
  { id: 'glide-diagonal', category: 'in', name: n('Diagonal', 'Diagonal Glide', 'Diagonal'), premium: true, fn: (p, a) => ({ dx: -(1 - easeOut(p)) * 120 * a, dy: (1 - easeOut(p)) * 120 * a, alpha: easeOut(p) }) },
];

// ----------------------------------------------------------------------------- exits
const OUT: MotionPreset[] = [
  { id: 'fade', category: 'out', name: n('Sumir', 'Fade Out', 'Desvanecer'), fn: (p) => ({ alpha: easeOut(p) }) },
  { id: 'sink', category: 'out', name: n('Descer Suave', 'Sink', 'Bajar Suave'), fn: (p, a) => ({ alpha: easeOut(p), dy: (1 - easeOut(p)) * 18 * a }) },
  { id: 'slide-left', category: 'out', name: n('Sair pela Esquerda', 'Exit Left', 'Salir por la Izquierda'), fn: (p, a) => ({ dx: -(1 - easeOut(p)) * 160 * a }) },
  { id: 'slide-right', category: 'out', name: n('Sair pela Direita', 'Exit Right', 'Salir por la Derecha'), fn: (p, a) => ({ dx: (1 - easeOut(p)) * 160 * a }) },
  { id: 'slide-up', category: 'out', name: n('Sair por Cima', 'Exit Top', 'Salir por Arriba'), fn: (p, a) => ({ dy: -(1 - easeOut(p)) * 160 * a }) },
  { id: 'slide-down', category: 'out', name: n('Sair por Baixo', 'Exit Bottom', 'Salir por Abajo'), fn: (p, a) => ({ dy: (1 - easeOut(p)) * 160 * a }) },
  { id: 'zoom', category: 'out', name: n('Encolher', 'Shrink', 'Encoger'), fn: (p) => ({ scale: Math.max(0.01, easeOut(p)), alpha: easeOut(p) }) },
  { id: 'zoom-up', category: 'out', name: n('Explodir Zoom', 'Zoom Burst', 'Zoom Estallido'), fn: (p, a) => ({ scale: 1 + (1 - p) * 1.6 * a, alpha: easeOut(p) }) },
  { id: 'pop', category: 'out', name: n('Pop', 'Pop Out', 'Pop'), fn: (p) => ({ scale: Math.max(0.01, backOut(p)), alpha: clamp01(p * 3) }) },
  { id: 'spin', category: 'out', name: n('Girar', 'Spin Out', 'Girar'), premium: true, fn: (p, a) => ({ rot: (1 - easeOut(p)) * 360 * a, scale: Math.max(0.01, easeOut(p)), alpha: easeOut(p) }) },
  { id: 'fall', category: 'out', name: n('Cair', 'Fall', 'Caer'), premium: true, fn: (p, a) => ({ dy: Math.pow(1 - p, 2) * 170 * a, rot: (1 - p) * 40 * a, alpha: clamp01(p * 2) }) },
  { id: 'roll', category: 'out', name: n('Rolar', 'Roll Out', 'Rodar'), premium: true, fn: (p, a) => ({ dx: (1 - easeOut(p)) * 150 * a, rot: (1 - easeOut(p)) * 240 * a, alpha: clamp01(p * 2) }) },
  { id: 'fly-away', category: 'out', name: n('Voar', 'Fly Away', 'Volar'), premium: true, fn: (p, a) => ({ dx: Math.pow(1 - p, 2) * 140 * a, dy: -Math.pow(1 - p, 2) * 140 * a, scale: 0.6 + 0.4 * p, alpha: clamp01(p * 2) }) },
];

// ----------------------------------------------------------------------------- loops / emphasis
const LOOP: MotionPreset[] = [
  { id: 'pulse', category: 'loop', name: n('Pulsar', 'Pulse', 'Pulsar'), fn: (p, a) => ({ scale: 1 + Math.sin(p * TAU) * 0.06 * a }) },
  { id: 'heartbeat', category: 'loop', name: n('Batimento', 'Heartbeat', 'Latido'), fn: (p, a) => {
    const f = p % 1;
    const beat = Math.max(0, Math.sin(f * TAU * 2)) * (f < 0.5 ? 1 : 0);
    return { scale: 1 + beat * 0.1 * a };
  } },
  { id: 'float', category: 'loop', name: n('Flutuar', 'Float', 'Flotar'), fn: (p, a) => ({ dy: Math.sin(p * TAU) * 4 * a }) },
  { id: 'breathe', category: 'loop', name: n('Respirar', 'Breathe', 'Respirar'), fn: (p, a) => ({ scale: 1 + (0.5 - 0.5 * Math.cos(p * TAU)) * 0.05 * a, alpha: 0.88 + 0.12 * Math.cos(p * TAU) }) },
  { id: 'wobble', category: 'loop', name: n('Balançar', 'Wobble', 'Tambalear'), fn: (p, a) => ({ rot: Math.sin(p * TAU) * 6 * a }) },
  { id: 'swing', category: 'loop', name: n('Pêndulo', 'Pendulum', 'Péndulo'), fn: (p, a) => ({ rot: Math.sin(p * TAU) * 14 * a, dx: Math.sin(p * TAU) * 2 * a }) },
  { id: 'shake', category: 'loop', name: n('Tremer', 'Shake', 'Temblar'), fn: (p, a) => ({ dx: Math.sin(p * TAU * 7) * 1.6 * a, dy: Math.cos(p * TAU * 9) * 1.2 * a }) },
  { id: 'bounce', category: 'loop', name: n('Pular', 'Bounce', 'Saltar'), fn: (p, a) => ({ dy: -Math.abs(Math.sin(p * Math.PI * 2)) * 8 * a }) },
  { id: 'spin', category: 'loop', name: n('Rotação Contínua', 'Continuous Spin', 'Rotación Continua'), premium: true, fn: (p, a) => ({ rot: (p * 360 * a) % 360 }) },
  { id: 'flicker', category: 'loop', name: n('Piscar', 'Flicker', 'Parpadear'), premium: true, fn: (p, a) => {
    const f = Math.floor(p * 12);
    const r = Math.sin(f * 91.7) * 43758.5453;
    return { alpha: 1 - (r - Math.floor(r) > 0.78 ? 0.55 * Math.min(1, a) : 0) };
  } },
  { id: 'jelly', category: 'loop', name: n('Gelatina', 'Jelly', 'Gelatina'), premium: true, fn: (p, a) => ({ scale: 1 + Math.sin(p * TAU * 2) * Math.exp(-((p % 1) * 3)) * 0.12 * a, rot: Math.sin(p * TAU * 2) * 3 * a }) },
  { id: 'glitch-jump', category: 'loop', name: n('Salto Glitch', 'Glitch Jump', 'Salto Glitch'), premium: true, fn: (p, a) => {
    const f = Math.floor(p * 16);
    const r = Math.sin(f * 12.9898) * 43758.5453;
    const k = r - Math.floor(r);
    return k > 0.82 ? { dx: (k - 0.91) * 40 * a, dy: (0.5 - k) * 6 * a } : {};
  } },
];

// ----------------------------------------------------------------------------- movement paths
const PATH: MotionPreset[] = [
  { id: 'pan-lr', category: 'path', name: n('Atravessar →', 'Cross Left → Right', 'Cruzar →'), fn: (u, a) => ({ dx: (-1 + 2 * easeInOut(u)) * 60 * a }) },
  { id: 'pan-rl', category: 'path', name: n('Atravessar ←', 'Cross Right → Left', 'Cruzar ←'), fn: (u, a) => ({ dx: (1 - 2 * easeInOut(u)) * 60 * a }) },
  { id: 'rise-up', category: 'path', name: n('Subir pela Tela', 'Rise Across', 'Subir por la Pantalla'), fn: (u, a) => ({ dy: (1 - 2 * easeInOut(u)) * 55 * a }) },
  { id: 'drift-diag', category: 'path', name: n('Deriva Diagonal', 'Diagonal Drift', 'Deriva Diagonal'), fn: (u, a) => ({ dx: (-1 + 2 * u) * 30 * a, dy: (1 - 2 * u) * 20 * a }) },
  { id: 'ken-burns-in', category: 'path', name: n('Ken Burns (aproximar)', 'Ken Burns In', 'Ken Burns (acercar)'), fn: (u, a) => ({ scale: 1 + easeInOut(u) * 0.22 * a, dx: easeInOut(u) * 4 * a }) },
  { id: 'ken-burns-out', category: 'path', name: n('Ken Burns (afastar)', 'Ken Burns Out', 'Ken Burns (alejar)'), fn: (u, a) => ({ scale: 1 + (1 - easeInOut(u)) * 0.22 * a, dx: -easeInOut(u) * 4 * a }) },
  { id: 'orbit', category: 'path', name: n('Órbita', 'Orbit', 'Órbita'), premium: true, fn: (u, a) => ({ dx: Math.cos(u * TAU) * 35 * a, dy: Math.sin(u * TAU) * 35 * a }) },
  { id: 'figure8', category: 'path', name: n('Infinito (8)', 'Figure Eight', 'Ocho'), premium: true, fn: (u, a) => ({ dx: Math.sin(u * TAU) * 40 * a, dy: Math.sin(u * TAU * 2) * 20 * a }) },
  { id: 'zigzag', category: 'path', name: n('Zigue-zague', 'Zigzag', 'Zigzag'), premium: true, fn: (u, a) => {
    const tri = Math.abs(((u * 4) % 2) - 1) * 2 - 1;
    return { dx: (-1 + 2 * u) * 55 * a, dy: tri * 22 * a };
  } },
  { id: 'wave', category: 'path', name: n('Onda', 'Wave', 'Ola'), premium: true, fn: (u, a) => ({ dx: (-1 + 2 * u) * 55 * a, dy: Math.sin(u * TAU * 2) * 18 * a }) },
  { id: 'spiral', category: 'path', name: n('Espiral', 'Spiral', 'Espiral'), premium: true, fn: (u, a) => ({ dx: Math.cos(u * TAU * 2) * 45 * (1 - u) * a, dy: Math.sin(u * TAU * 2) * 45 * (1 - u) * a, rot: u * 360 * a * 0.25 }) },
  { id: 'corners', category: 'path', name: n('Volta nos Cantos', 'Corner Tour', 'Recorrido de Esquinas'), premium: true, fn: (u, a) => {
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]];
    const s = Math.min(3.9999, u * 4);
    const i = Math.floor(s);
    const f = easeInOut(s - i);
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    return { dx: (x0 + (x1 - x0) * f) * 45 * a, dy: (y0 + (y1 - y0) * f) * 40 * a };
  } },
  { id: 'pendulum-path', category: 'path', name: n('Arco Pendular', 'Pendulum Arc', 'Arco Pendular'), premium: true, fn: (u, a) => {
    const ang = Math.sin(u * TAU) * 0.9;
    return { dx: Math.sin(ang) * 50 * a, dy: (1 - Math.cos(ang)) * 40 * a, rot: (-ang * 180) / Math.PI * 0.4 * a };
  } },
];

export const MOTION_PRESETS: MotionPreset[] = [...IN, ...OUT, ...LOOP, ...PATH];

const byKey = new Map(MOTION_PRESETS.map((p) => [`${p.category}:${p.id}`, p]));
export const getMotionPreset = (category: MotionCategory, id: string) => byKey.get(`${category}:${id}`);

export function hasMotion(m?: MotionConfig | null): m is MotionConfig {
  return !!m && (m.in !== 'none' || m.out !== 'none' || m.loop !== 'none' || m.path !== 'none');
}

function merge(acc: MotionState, s: Partial<MotionState> | undefined) {
  if (!s) return;
  if (s.dx) acc.dx += s.dx;
  if (s.dy) acc.dy += s.dy;
  if (s.rot) acc.rot += s.rot;
  if (s.scale !== undefined) acc.scale *= s.scale;
  if (s.alpha !== undefined) acc.alpha *= clamp01(s.alpha);
}

/** Evaluates the combined motion of a clip at `localTime` (seconds from clip start). */
export function evaluateMotion(m: MotionConfig, localTime: number, duration: number): MotionState {
  const st: MotionState = { ...IDENTITY };
  const amount = Math.max(0, m.amount ?? 1);
  const dur = Math.max(0.05, duration);
  let inD = Math.max(0.05, m.inDuration ?? 0.6);
  let outD = Math.max(0.05, m.outDuration ?? 0.6);
  const useIn = m.in !== 'none';
  const useOut = m.out !== 'none';
  const budget = dur * 0.9;
  const total = (useIn ? inD : 0) + (useOut ? outD : 0);
  if (total > budget) {
    const k = budget / total;
    inD *= k;
    outD *= k;
  }
  if (useIn && localTime < inD) merge(st, getMotionPreset('in', m.in)?.fn(clamp01(localTime / inD), amount));
  if (useOut && localTime > dur - outD) merge(st, getMotionPreset('out', m.out)?.fn(clamp01((dur - localTime) / outD), amount));
  if (m.loop !== 'none') {
    const speed = Math.max(0.05, m.loopSpeed ?? 1);
    merge(st, getMotionPreset('loop', m.loop)?.fn(localTime * speed, amount));
  }
  if (m.path !== 'none') merge(st, getMotionPreset('path', m.path)?.fn(clamp01(localTime / dur), amount));
  st.scale = Math.max(0.01, st.scale);
  return st;
}

/** Applies a motion state to a clip transform (returns a new object). */
export function applyMotionToTransform(tr: TransformConfig, s: MotionState, subtitleDefaultY = false): TransformConfig {
  const baseY = subtitleDefaultY && tr.y === 0 ? 68 : tr.y || 0;
  return {
    ...tr,
    x: (tr.x || 0) + s.dx,
    y: baseY + s.dy || (subtitleDefaultY ? 0.0001 : 0),
    scale: (tr.scale || 1) * s.scale,
    rotation: (tr.rotation || 0) + s.rot,
    opacity: (tr.opacity ?? 1) * s.alpha,
  };
}
