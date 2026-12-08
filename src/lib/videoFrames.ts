/**
 * Video Frames & Broadcast/Social/Educational/Party Overlays renderer & preset library.
 * Rendered directly on Canvas 2D so preview and FFmpeg export match identically across OSes.
 */
import type { Lang, ShapeStyleConfig, VideoFrameStyle } from '../types/editor';
import type { SfxId } from './audioEngine';

export type VideoFrameCategory =
  | 'social'
  | 'news'
  | 'sports'
  | 'party'
  | 'education'
  | 'cinema';

export interface VideoFramePreset {
  id: VideoFrameStyle;
  category: VideoFrameCategory;
  name: Record<Lang, string>;
  defaultLabel: Record<Lang, string>;
  defaultSublabel: Record<Lang, string>;
  strokeColor: string;
  accentColor: string;
  fillColor: string;
  textColor: string;
  contextualSfx?: SfxId;
}

const n = (pt: string, en: string, es: string): Record<Lang, string> => ({ pt, en, es });

export const VIDEO_FRAME_PRESETS: VideoFramePreset[] = [
  // ---- Redes Sociais ----
  {
    id: 'social-reels',
    category: 'social',
    name: n('Reels / TikTok / Shorts', 'Reels / TikTok / Shorts', 'Reels / TikTok / Shorts'),
    defaultLabel: n('@seu_perfil', '@your_handle', '@tu_perfil'),
    defaultSublabel: n('Curta, comente e compartilhe!', 'Like, comment & share!', '¡Dale like y comparte!'),
    strokeColor: '#ec4899',
    accentColor: '#22d3ee',
    fillColor: '#0f172a',
    textColor: '#ffffff',
    contextualSfx: 'like-pop',
  },
  {
    id: 'social-instagram',
    category: 'social',
    name: n('Post Feed Social', 'Social Feed Card', 'Tarjeta Feed Social'),
    defaultLabel: n('perfil_oficial', 'official_account', 'cuenta_oficial'),
    defaultSublabel: n('12,4 mil curtidas • Novo vídeo no ar', '12.4K likes • New video live', '12,4 mil me gusta • Nuevo video'),
    strokeColor: '#f43f5e',
    accentColor: '#f59e0b',
    fillColor: '#ffffff',
    textColor: '#0f172a',
    contextualSfx: 'pop',
  },
  {
    id: 'social-youtube',
    category: 'social',
    name: n('YouTube / Podcast Pro', 'YouTube / Podcast Pro', 'YouTube / Podcast Pro'),
    defaultLabel: n('SEU CANAL OFICIAL', 'YOUR CHANNEL NAME', 'TU CANAL OFICIAL'),
    defaultSublabel: n('INSCREVA-SE E ATIVE O SININHO', 'SUBSCRIBE & HIT THE BELL', 'SUSCRÍBETE Y ACTIVA LA CAMPANA'),
    strokeColor: '#ef4444',
    accentColor: '#facc15',
    fillColor: '#090d16',
    textColor: '#ffffff',
    contextualSfx: 'subscribe-chime',
  },
  {
    id: 'social-live',
    category: 'social',
    name: n('Live Redes Sociais', 'Social Live Stream', 'En Vivo Redes'),
    defaultLabel: n('AO VIVO', 'LIVE', 'EN VIVO'),
    defaultSublabel: n('2,8 mil assistindo agora', '2.8K watching now', '2,8 mil viendo ahora'),
    strokeColor: '#f43f5e',
    accentColor: '#a855f7',
    fillColor: '#111827',
    textColor: '#ffffff',
    contextualSfx: 'notify',
  },

  // ---- Jornalístico & TV ----
  {
    id: 'news-breaking',
    category: 'news',
    name: n('Plantão Jornalístico', 'Breaking News Broadcast', 'Última Hora Noticias'),
    defaultLabel: n('PLANTÃO • ÚLTIMAS NOTÍCIAS', 'BREAKING NEWS', 'ÚLTIMA HORA • NOTICIAS'),
    defaultSublabel: n('ACOMPANHE AO VIVO A COBERTURA COMPLETA EM TEMPO REAL', 'LIVE COVERAGE AND UPDATES IN REAL TIME', 'COBERTURA EN VIVO EN TIEMPO REAL'),
    strokeColor: '#dc2626',
    accentColor: '#facc15',
    fillColor: '#0b1120',
    textColor: '#ffffff',
    contextualSfx: 'news-alert',
  },
  {
    id: 'news-interview',
    category: 'news',
    name: n('Telejornal / Entrevista', 'TV News / Interview', 'Noticiero / Entrevista'),
    defaultLabel: n('JORNALISMO • REPORTAGEM ESPECIAL', 'NEWS • SPECIAL REPORT', 'NOTICIAS • INFORME ESPECIAL'),
    defaultSublabel: n('SÃO PAULO • DIRETO DO ESTÚDIO', 'LIVE FROM THE STUDIO', 'EN DIRECTO DESDE EL ESTUDIO'),
    strokeColor: '#1d4ed8',
    accentColor: '#38bdf8',
    fillColor: '#0f172a',
    textColor: '#ffffff',
    contextualSfx: 'whoosh',
  },

  // ---- Esportivo & Games ----
  {
    id: 'sports-scoreboard',
    category: 'sports',
    name: n('Placar Esportivo / Arena', 'Sports Scoreboard', 'Marcador Deportivo'),
    defaultLabel: n('TIME A  2 × 1  TIME B', 'TEAM A  2 - 1  TEAM B', 'EQUIPO A  2 - 1  EQUIPO B'),
    defaultSublabel: n('2º TEMPO • 38:45 • FINAL', '2ND HALF • 38:45 • FINAL', '2º TIEMPO • 38:45 • FINAL'),
    strokeColor: '#10b981',
    accentColor: '#facc15',
    fillColor: '#064e3b',
    textColor: '#ffffff',
    contextualSfx: 'referee-whistle',
  },
  {
    id: 'gaming-webcam',
    category: 'sports',
    name: n('Moldura Gamer / Stream', 'Gamer / Stream Frame', 'Marco Gamer / Stream'),
    defaultLabel: n('LIVE STREAM • PRO PLAYER', 'LIVE STREAM • PRO PLAYER', 'DIRECTO • PRO PLAYER'),
    defaultSublabel: n('60 FPS • FULL HD', '60 FPS • FULL HD', '60 FPS • FULL HD'),
    strokeColor: '#22d3ee',
    accentColor: '#ec4899',
    fillColor: '#090d16',
    textColor: '#ffffff',
    contextualSfx: 'power-up',
  },

  // ---- Festas & Eventos ----
  {
    id: 'party-neon',
    category: 'party',
    name: n('Festa & Balada Neon', 'Neon Party Glow', 'Fiesta Neón'),
    defaultLabel: n('NOITE INESQUECÍVEL', 'UNFORGETTABLE NIGHT', 'NOCHE INOLVIDABLE'),
    defaultSublabel: n('SHOW AO VIVO • PISTA LIBERADA', 'LIVE PARTY • DANCE FLOOR', 'FIESTA EN VIVO'),
    strokeColor: '#d946ef',
    accentColor: '#22d3ee',
    fillColor: '#09071a',
    textColor: '#ffffff',
    contextualSfx: 'sparkle',
  },
  {
    id: 'wedding-gold',
    category: 'party',
    name: n('Casamento & Gala Dourado', 'Golden Wedding & Gala', 'Boda y Gala Dorada'),
    defaultLabel: n('MOMENTO ESPECIAL', 'SPECIAL MOMENT', 'MOMENTO ESPECIAL'),
    defaultSublabel: n('CELEBRAÇÃO & MEMÓRIAS', 'CELEBRATION & MEMORIES', 'CELEBRACIÓN Y RECUERDOS'),
    strokeColor: '#f5b942',
    accentColor: '#fef08a',
    fillColor: '#1c1917',
    textColor: '#fef3c7',
    contextualSfx: 'sparkle',
  },
  {
    id: 'birthday-confetti',
    category: 'party',
    name: n('Aniversário & Confetes', 'Birthday & Confetti', 'Cumpleaños y Confeti'),
    defaultLabel: n('FELIZ ANIVERSÁRIO!', 'HAPPY BIRTHDAY!', '¡FELIZ CUMPLEAÑOS!'),
    defaultSublabel: n('COMEMORANDO EM GRANDE ESTILO', 'CELEBRATING IN STYLE', 'CELEBRANDO A LO GRANDE'),
    strokeColor: '#f59e0b',
    accentColor: '#ec4899',
    fillColor: '#1e1b4b',
    textColor: '#ffffff',
    contextualSfx: 'fanfare',
  },

  // ---- Educativo & Corporativo ----
  {
    id: 'edu-chalkboard',
    category: 'education',
    name: n('Quadro Negro / Lousa', 'School Chalkboard', 'Pizarra Escolar'),
    defaultLabel: n('AULA 01 • CONCEITOS ESSENCIAIS', 'LESSON 01 • KEY CONCEPTS', 'CLASE 01 • CONCEPTOS CLAVE'),
    defaultSublabel: n('ANOTE OS PONTOS PRINCIPAIS', 'TAKE NOTES OF KEY POINTS', 'ANOTA LOS PUNTOS CLAVE'),
    strokeColor: '#92400e',
    accentColor: '#fef3c7',
    fillColor: '#14532d',
    textColor: '#f8fafc',
    contextualSfx: 'chalk-write',
  },
  {
    id: 'edu-whiteboard',
    category: 'education',
    name: n('Quadro Branco / Aula Online', 'Whiteboard / Online Class', 'Pizarra Blanca / Clase'),
    defaultLabel: n('MÓDULO 01 • PASSO A PASSO', 'MODULE 01 • STEP BY STEP', 'MÓDULO 01 • PASO A PASO'),
    defaultSublabel: n('CURSO ONLINE • MATERIAL DIDÁTICO', 'ONLINE COURSE • STUDY GUIDE', 'CURSO ONLINE • GUÍA'),
    strokeColor: '#2563eb',
    accentColor: '#facc15',
    fillColor: '#f8fafc',
    textColor: '#0f172a',
    contextualSfx: 'pen-write',
  },
  {
    id: 'corporate-webinar',
    category: 'education',
    name: n('Corporativo / Webinar', 'Corporate / Webinar', 'Corporativo / Webinar'),
    defaultLabel: n('APRESENTAÇÃO EXECUTIVA', 'EXECUTIVE PRESENTATION', 'PRESENTACIÓN EJECUTIVA'),
    defaultSublabel: n('PALESTRA • TRANSMISSÃO OFICIAL', 'KEYNOTE • OFFICIAL STREAM', 'PONENCIA • TRANSMISIÓN'),
    strokeColor: '#38bdf8',
    accentColor: '#6366f1',
    fillColor: '#0f172a',
    textColor: '#f8fafc',
    contextualSfx: 'swoosh',
  },

  // ---- Cinema, Câmera & Retrô ----
  {
    id: 'cinema-letterbox',
    category: 'cinema',
    name: n('Cinema 2.39:1 Letterbox', 'Cinema 2.39:1 Letterbox', 'Cine 2.39:1 Letterbox'),
    defaultLabel: n('PRODUÇÃO CINEMATOGRÁFICA', 'CINEMA PRODUCTION', 'PRODUCCIÓN DE CINE'),
    defaultSublabel: n('24 FPS • ANAMORPHIC', '24 FPS • ANAMORPHIC', '24 FPS • ANAMÓRFICO'),
    strokeColor: '#e2e8f0',
    accentColor: '#f5b942',
    fillColor: '#000000',
    textColor: '#e2e8f0',
    contextualSfx: 'boom',
  },
  {
    id: 'camera-viewfinder',
    category: 'cinema',
    name: n('Visor Câmera REC 4K', 'Camera Viewfinder REC 4K', 'Visor Cámara REC 4K'),
    defaultLabel: n('REC', 'REC', 'REC'),
    defaultSublabel: n('4K 60FPS  •  ISO 400  •  F/2.8', '4K 60FPS  •  ISO 400  •  F/2.8', '4K 60FPS  •  ISO 400  •  F/2.8'),
    strokeColor: '#f8fafc',
    accentColor: '#ef4444',
    fillColor: '#000000',
    textColor: '#ffffff',
    contextualSfx: 'shutter',
  },
  {
    id: 'polaroid-vintage',
    category: 'cinema',
    name: n('Moldura Polaroid Retrô', 'Vintage Polaroid Frame', 'Marco Polaroid Retro'),
    defaultLabel: n('Memórias de 2026', 'Memories 2026', 'Recuerdos 2026'),
    defaultSublabel: n('EDIÇÃO ESPECIAL', 'SPECIAL EDITION', 'EDICIÓN ESPECIAL'),
    strokeColor: '#e7e5e4',
    accentColor: '#78716c',
    fillColor: '#fafaf9',
    textColor: '#1c1917',
    contextualSfx: 'shutter',
  },
  {
    id: 'pip-floating',
    category: 'cinema',
    name: n('Quadro Flutuante PiP', 'Floating PiP Frame', 'Marco Flotante PiP'),
    defaultLabel: n('DESTAQUE', 'FEATURED', 'DESTACADO'),
    defaultSublabel: n('', '', ''),
    strokeColor: '#38bdf8',
    accentColor: '#a855f7',
    fillColor: '#0f172a',
    textColor: '#ffffff',
    contextualSfx: 'pop',
  },
];

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawCornerBrackets(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  len: number
): void {
  ctx.beginPath();
  // Top-left
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  // Top-right
  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);
  // Bottom-right
  ctx.moveTo(x + w, y + h - len);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - len, y + h);
  // Bottom-left
  ctx.moveTo(x + len, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - len);
  ctx.stroke();
}

/**
 * Renders any of the 18 Video Frame styles centered at (0,0) with size (sw, sh).
 */
export function drawVideoFrameOverlay(
  ctx: CanvasRenderingContext2D,
  shape: ShapeStyleConfig,
  sw: number,
  sh: number,
  localTime: number,
  scaleFactor: number
): void {
  const style: VideoFrameStyle = shape.frameStyle || 'news-breaking';
  const primary = shape.strokeColor || '#dc2626';
  const accent = shape.accentColor || '#facc15';
  const panelBg = shape.fillColor && shape.fillColor !== 'transparent' ? shape.fillColor : '#0b1120';
  const textCol = shape.textColor || '#ffffff';
  const label = (shape.label ?? '').trim();
  const sublabel = (shape.sublabel ?? '').trim();

  const x0 = -sw / 2;
  const y0 = -sh / 2;
  const m = Math.min(sw, sh) * 0.032; // outer safe margin
  const bw = Math.max(2, (shape.strokeWidth || 4) * scaleFactor);
  const pulse = 0.5 + 0.5 * Math.sin(localTime * 5.2);
  const blink = Math.sin(localTime * 4.5) > -0.15;

  switch (style) {
    case 'news-breaking': {
      // Subtle top live tag + bold bottom breaking news broadcast bar + animated ticker
      const topH = Math.max(26 * scaleFactor, sh * 0.055);
      const botH = Math.max(66 * scaleFactor, sh * 0.145);
      const tickerH = botH * 0.36;
      const headH = botH - tickerH;

      // Subtle outer broadcast border
      ctx.strokeStyle = primary;
      ctx.lineWidth = Math.max(2, bw * 0.7);
      ctx.strokeRect(x0 + bw / 2, y0 + bw / 2, sw - bw, sh - bw);

      // Top-left AO VIVO badge
      const liveW = topH * 3.2;
      ctx.fillStyle = primary;
      roundedRect(ctx, x0 + m, y0 + m, liveW, topH, 4 * scaleFactor);
      ctx.fill();
      if (blink) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x0 + m + topH * 0.5, y0 + m + topH / 2, topH * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(topH * 0.5)}px Montserrat, Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('AO VIVO', x0 + m + topH * 0.9, y0 + m + topH / 2);

      // Bottom broadcast lower banner
      const by = y0 + sh - botH - m * 0.6;
      const bx = x0 + m;
      const bWidth = sw - m * 2;

      // Main headline bar
      const g = ctx.createLinearGradient(bx, by, bx + bWidth, by);
      g.addColorStop(0, primary);
      g.addColorStop(0.75, primary);
      g.addColorStop(1, panelBg);
      ctx.fillStyle = g;
      ctx.fillRect(bx, by, bWidth, headH);

      // Accent left stripe
      ctx.fillStyle = accent;
      ctx.fillRect(bx, by, Math.max(5, 7 * scaleFactor), botH);

      ctx.fillStyle = textCol;
      ctx.font = `900 ${Math.round(headH * 0.52)}px Montserrat, Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'PLANTÃO • ÚLTIMAS NOTÍCIAS', bx + 18 * scaleFactor, by + headH / 2, bWidth - 28 * scaleFactor);

      // Ticker bar below
      ctx.fillStyle = panelBg;
      ctx.globalAlpha *= 0.94;
      ctx.fillRect(bx + 7 * scaleFactor, by + headH, bWidth - 7 * scaleFactor, tickerH);
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx + 12 * scaleFactor, by + headH, bWidth - 18 * scaleFactor, tickerH);
      ctx.clip();
      ctx.fillStyle = accent;
      ctx.font = `700 ${Math.round(tickerH * 0.55)}px Inter, sans-serif`;
      const tickerText = (sublabel || 'ACOMPANHE AO VIVO A COBERTURA COMPLETA') + '   •   ';
      const tw = Math.max(120, ctx.measureText(tickerText).width);
      const scroll = (localTime * 68 * scaleFactor) % tw;
      for (let tx = bx + 14 * scaleFactor - scroll; tx < bx + bWidth + tw; tx += tw) {
        ctx.fillText(tickerText, tx, by + headH + tickerH / 2);
      }
      ctx.restore();
      break;
    }

    case 'news-interview': {
      // Clean TV news frame with top header strip and clean lower-third bar
      const barH = Math.max(32 * scaleFactor, sh * 0.068);
      ctx.fillStyle = panelBg;
      ctx.save();
      ctx.globalAlpha *= 0.85;
      ctx.fillRect(x0, y0, sw, barH);
      ctx.fillRect(x0, y0 + sh - barH * 1.15, sw, barH * 1.15);
      ctx.restore();

      ctx.fillStyle = primary;
      ctx.fillRect(x0, y0 + barH - 3 * scaleFactor, sw, 3 * scaleFactor);
      ctx.fillStyle = accent;
      ctx.fillRect(x0, y0 + sh - barH * 1.15, sw, 3 * scaleFactor);

      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.round(barH * 0.44)}px Montserrat, Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'JORNALISMO • REPORTAGEM ESPECIAL', x0 + m * 1.1, y0 + barH / 2, sw - m * 3);

      ctx.fillStyle = accent;
      ctx.font = `700 ${Math.round(barH * 0.42)}px Inter, sans-serif`;
      ctx.fillText(sublabel || 'DIRETO DO ESTÚDIO', x0 + m * 1.1, y0 + sh - barH * 0.56, sw - m * 2.5);
      break;
    }

    case 'cinema-letterbox': {
      // Authentic 2.39:1 widescreen cinematic matte bars + subtle film framing
      const barH = Math.max(24 * scaleFactor, sh * 0.115);
      ctx.fillStyle = panelBg;
      ctx.fillRect(x0, y0, sw, barH);
      ctx.fillRect(x0, y0 + sh - barH, sw, barH);

      // Subtle hairline framing
      ctx.strokeStyle = primary;
      ctx.globalAlpha *= 0.35;
      ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
      ctx.beginPath();
      ctx.moveTo(x0, y0 + barH);
      ctx.lineTo(x0 + sw, y0 + barH);
      ctx.moveTo(x0, y0 + sh - barH);
      ctx.lineTo(x0 + sw, y0 + sh - barH);
      ctx.stroke();

      ctx.globalAlpha = 0.85;
      ctx.fillStyle = textCol;
      ctx.font = `600 ${Math.round(barH * 0.28)}px 'Space Grotesk', Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      if (label) ctx.fillText(label, x0 + m * 1.2, y0 + barH / 2);
      ctx.textAlign = 'right';
      ctx.fillStyle = accent;
      if (sublabel) ctx.fillText(sublabel, x0 + sw - m * 1.2, y0 + sh - barH / 2);
      break;
    }

    case 'sports-scoreboard': {
      // Top arena scoreboard pill + dynamic angled side corners
      const pillW = Math.min(sw * 0.72, 520 * scaleFactor);
      const pillH = Math.max(48 * scaleFactor, sh * 0.095);
      const px = -pillW / 2;
      const py = y0 + m * 0.9;

      // Dynamic outer angled frame lines
      ctx.strokeStyle = primary;
      ctx.lineWidth = Math.max(2.5, bw);
      drawCornerBrackets(ctx, x0 + m * 0.6, y0 + m * 0.6, sw - m * 1.2, sh - m * 1.2, Math.min(sw, sh) * 0.08);

      // Scoreboard capsule
      const g = ctx.createLinearGradient(px, py, px + pillW, py);
      g.addColorStop(0, panelBg);
      g.addColorStop(0.5, primary);
      g.addColorStop(1, panelBg);
      ctx.fillStyle = g;
      roundedRect(ctx, px, py, pillW, pillH, 10 * scaleFactor);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(1.5, 2.2 * scaleFactor);
      ctx.stroke();

      ctx.fillStyle = textCol;
      ctx.font = `900 ${Math.round(pillH * 0.42)}px Montserrat, Impact, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'TIME A  2 × 1  TIME B', 0, py + pillH * 0.38, pillW - 24 * scaleFactor);

      ctx.fillStyle = accent;
      ctx.font = `700 ${Math.round(pillH * 0.26)}px 'JetBrains Mono', monospace`;
      ctx.fillText(sublabel || '2º TEMPO • 38:45', 0, py + pillH * 0.76, pillW - 24 * scaleFactor);
      break;
    }

    case 'gaming-webcam': {
      // Chamfered neon cyber streamer border with animated dual glow
      const cut = Math.min(sw, sh) * 0.06;
      const ix = x0 + m * 0.7;
      const iy = y0 + m * 0.7;
      const iw = sw - m * 1.4;
      const ih = sh - m * 1.4;

      const traceChamfer = () => {
        ctx.beginPath();
        ctx.moveTo(ix + cut, iy);
        ctx.lineTo(ix + iw - cut, iy);
        ctx.lineTo(ix + iw, iy + cut);
        ctx.lineTo(ix + iw, iy + ih - cut);
        ctx.lineTo(ix + iw - cut, iy + ih);
        ctx.lineTo(ix + cut, iy + ih);
        ctx.lineTo(ix, iy + ih - cut);
        ctx.lineTo(ix, iy + cut);
        ctx.closePath();
      };

      const g = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
      g.addColorStop(0, primary);
      g.addColorStop(0.5, accent);
      g.addColorStop(1, primary);

      ctx.save();
      ctx.shadowColor = primary;
      ctx.shadowBlur = (14 + pulse * 10) * scaleFactor;
      traceChamfer();
      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(3, bw * 1.15);
      ctx.stroke();
      ctx.restore();

      // Bottom streamer plate
      const plateW = Math.min(iw * 0.56, 360 * scaleFactor);
      const plateH = Math.max(28 * scaleFactor, sh * 0.055);
      ctx.fillStyle = panelBg;
      roundedRect(ctx, -plateW / 2, iy + ih - plateH * 0.6, plateW, plateH, 6 * scaleFactor);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(1.5, 2 * scaleFactor);
      ctx.stroke();

      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.round(plateH * 0.48)}px Orbitron, Montserrat, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'LIVE STREAM • PRO', 0, iy + ih - plateH * 0.1, plateW - 18 * scaleFactor);
      break;
    }

    case 'social-reels': {
      // Vibrant gradient social frame + @handle pill + bottom engagement bar
      const g = ctx.createLinearGradient(x0, y0, x0 + sw, y0 + sh);
      g.addColorStop(0, primary);
      g.addColorStop(0.5, accent);
      g.addColorStop(1, primary);

      roundedRect(ctx, x0 + m * 0.6, y0 + m * 0.6, sw - m * 1.2, sh - m * 1.2, 22 * scaleFactor);
      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(3, bw * 1.1);
      ctx.stroke();

      // Top @profile badge
      const pillH = Math.max(30 * scaleFactor, sh * 0.052);
      const pillW = Math.min(sw * 0.55, 240 * scaleFactor);
      ctx.save();
      ctx.fillStyle = panelBg;
      ctx.globalAlpha *= 0.82;
      roundedRect(ctx, x0 + m * 1.3, y0 + m * 1.3, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = primary;
      ctx.lineWidth = Math.max(1.2, 1.8 * scaleFactor);
      ctx.stroke();

      // Profile dot
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.arc(x0 + m * 1.3 + pillH * 0.5, y0 + m * 1.3 + pillH / 2, pillH * 0.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.round(pillH * 0.44)}px Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || '@seu_perfil', x0 + m * 1.3 + pillH * 0.95, y0 + m * 1.3 + pillH / 2, pillW - pillH * 1.1);

      // Bottom caption pill
      if (sublabel) {
        const capH = Math.max(28 * scaleFactor, sh * 0.048);
        const capW = Math.min(sw - m * 2.6, sw * 0.82);
        ctx.save();
        ctx.fillStyle = panelBg;
        ctx.globalAlpha *= 0.78;
        roundedRect(ctx, -capW / 2, y0 + sh - m * 1.3 - capH, capW, capH, capH / 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.round(capH * 0.45)}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(sublabel, 0, y0 + sh - m * 1.3 - capH / 2, capW - 20 * scaleFactor);
      }
      break;
    }

    case 'social-instagram': {
      // Classic social feed post card frame (header + footer, transparent video window inside)
      const headH = Math.max(44 * scaleFactor, sh * 0.085);
      const footH = Math.max(54 * scaleFactor, sh * 0.11);
      const pad = Math.max(10 * scaleFactor, Math.min(sw, sh) * 0.024);

      ctx.fillStyle = panelBg;
      // Top, bottom, left, right frame bars (leave center fully open for video!)
      ctx.fillRect(x0, y0, sw, headH);
      ctx.fillRect(x0, y0 + sh - footH, sw, footH);
      ctx.fillRect(x0, y0 + headH, pad, sh - headH - footH);
      ctx.fillRect(x0 + sw - pad, y0 + headH, pad, sh - headH - footH);

      // Avatar gradient ring in header
      const avR = headH * 0.3;
      const avX = x0 + pad + avR + 4 * scaleFactor;
      const avY = y0 + headH / 2;
      const rg = ctx.createLinearGradient(avX - avR, avY - avR, avX + avR, avY + avR);
      rg.addColorStop(0, primary);
      rg.addColorStop(1, accent);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(avX, avY, avR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.round(headH * 0.36)}px Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'perfil_oficial', avX + avR + 10 * scaleFactor, avY, sw * 0.65);

      // Footer heart + engagement caption
      const hy = y0 + sh - footH * 0.52;
      const hx = x0 + pad + 14 * scaleFactor;
      const hs = footH * 0.18;
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(hx, hy + hs * 0.7);
      ctx.bezierCurveTo(hx - hs * 1.4, hy - hs * 0.2, hx - hs * 0.8, hy - hs * 1.2, hx, hy - hs * 0.35);
      ctx.bezierCurveTo(hx + hs * 0.8, hy - hs * 1.2, hx + hs * 1.4, hy - hs * 0.2, hx, hy + hs * 0.7);
      ctx.fill();

      ctx.fillStyle = textCol;
      ctx.font = `700 ${Math.round(footH * 0.28)}px Inter, sans-serif`;
      ctx.fillText(sublabel || '12,4 mil curtidas', hx + hs * 2.2, hy, sw - pad * 3 - hs * 3);
      break;
    }

    case 'social-youtube': {
      // YouTube / Podcast studio frame with glowing accent edge + bottom channel bar + audio bars
      const botH = Math.max(46 * scaleFactor, sh * 0.09);
      roundedRect(ctx, x0 + m * 0.6, y0 + m * 0.6, sw - m * 1.2, sh - m * 1.2, 14 * scaleFactor);
      ctx.strokeStyle = primary;
      ctx.lineWidth = Math.max(2.5, bw);
      ctx.stroke();

      const bx = x0 + m * 1.1;
      const by = y0 + sh - botH - m * 1.0;
      const bWidth = sw - m * 2.2;
      ctx.save();
      ctx.fillStyle = panelBg;
      ctx.globalAlpha *= 0.88;
      roundedRect(ctx, bx, by, bWidth, botH, 10 * scaleFactor);
      ctx.fill();
      ctx.restore();

      // Red play pill
      const playW = botH * 1.25;
      ctx.fillStyle = primary;
      roundedRect(ctx, bx + 8 * scaleFactor, by + botH * 0.18, playW, botH * 0.64, 7 * scaleFactor);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      const pcx = bx + 8 * scaleFactor + playW / 2;
      const pcy = by + botH / 2;
      const pr = botH * 0.16;
      ctx.moveTo(pcx - pr * 0.55, pcy - pr);
      ctx.lineTo(pcx + pr * 0.95, pcy);
      ctx.lineTo(pcx - pr * 0.55, pcy + pr);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.round(botH * 0.36)}px Montserrat, Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'SEU CANAL OFICIAL', bx + playW + 18 * scaleFactor, by + botH * 0.36, bWidth * 0.62);

      ctx.fillStyle = accent;
      ctx.font = `700 ${Math.round(botH * 0.25)}px Inter, sans-serif`;
      ctx.fillText(sublabel || 'INSCREVA-SE E ATIVE O SININHO', bx + playW + 18 * scaleFactor, by + botH * 0.7, bWidth * 0.62);

      // Animated equalizer bars on right
      const barCount = 7;
      const eqRight = bx + bWidth - 14 * scaleFactor;
      for (let i = 0; i < barCount; i++) {
        const amp = 0.25 + 0.75 * Math.abs(Math.sin(localTime * 6 + i * 0.9));
        const bh = botH * 0.52 * amp;
        ctx.fillStyle = i % 2 === 0 ? primary : accent;
        ctx.fillRect(eqRight - (barCount - i) * 7 * scaleFactor, by + botH / 2 - bh / 2, 4 * scaleFactor, bh);
      }
      break;
    }

    case 'social-live': {
      // Animated gradient border + pulsing LIVE badge + viewer count pill
      const g = ctx.createLinearGradient(x0, y0, x0 + sw, y0 + sh);
      g.addColorStop(0, primary);
      g.addColorStop(0.5, accent);
      g.addColorStop(1, primary);
      roundedRect(ctx, x0 + m * 0.5, y0 + m * 0.5, sw - m, sh - m, 18 * scaleFactor);
      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(3, bw * 1.15);
      ctx.stroke();

      const badgeH = Math.max(28 * scaleFactor, sh * 0.05);
      const liveW = badgeH * 3.1;
      ctx.fillStyle = primary;
      roundedRect(ctx, x0 + m * 1.2, y0 + m * 1.2, liveW, badgeH, 6 * scaleFactor);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x0 + m * 1.2 + badgeH * 0.45, y0 + m * 1.2 + badgeH / 2, badgeH * (0.14 + pulse * 0.06), 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `900 ${Math.round(badgeH * 0.46)}px Montserrat, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'AO VIVO', x0 + m * 1.2 + badgeH * 0.82, y0 + m * 1.2 + badgeH / 2);

      // Viewers pill next to LIVE
      const viewW = badgeH * 5.2;
      ctx.save();
      ctx.fillStyle = panelBg;
      ctx.globalAlpha *= 0.78;
      roundedRect(ctx, x0 + m * 1.2 + liveW + 8 * scaleFactor, y0 + m * 1.2, viewW, badgeH, 6 * scaleFactor);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = textCol;
      ctx.font = `700 ${Math.round(badgeH * 0.42)}px Inter, sans-serif`;
      ctx.fillText(sublabel || '2,8 mil assistindo', x0 + m * 1.2 + liveW + 18 * scaleFactor, y0 + m * 1.2 + badgeH / 2, viewW - 14 * scaleFactor);
      break;
    }

    case 'party-neon': {
      // Double neon glowing party border with animated corner sparkles
      const ix = x0 + m * 0.8;
      const iy = y0 + m * 0.8;
      const iw = sw - m * 1.6;
      const ih = sh - m * 1.6;

      ctx.save();
      ctx.shadowColor = primary;
      ctx.shadowBlur = (18 + pulse * 10) * scaleFactor;
      roundedRect(ctx, ix, iy, iw, ih, 18 * scaleFactor);
      ctx.strokeStyle = primary;
      ctx.lineWidth = Math.max(3, bw);
      ctx.stroke();

      ctx.shadowColor = accent;
      ctx.shadowBlur = 12 * scaleFactor;
      roundedRect(ctx, ix + 8 * scaleFactor, iy + 8 * scaleFactor, iw - 16 * scaleFactor, ih - 16 * scaleFactor, 12 * scaleFactor);
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(1.5, bw * 0.45);
      ctx.stroke();
      ctx.restore();

      // Animated star glints at 4 corners
      const corners = [
        [ix + 6 * scaleFactor, iy + 6 * scaleFactor],
        [ix + iw - 6 * scaleFactor, iy + 6 * scaleFactor],
        [ix + 6 * scaleFactor, iy + ih - 6 * scaleFactor],
        [ix + iw - 6 * scaleFactor, iy + ih - 6 * scaleFactor],
      ];
      corners.forEach(([cx, cy], idx) => {
        const sp = 0.55 + 0.45 * Math.sin(localTime * 5 + idx * 1.5);
        const r = (10 + sp * 7) * scaleFactor;
        ctx.strokeStyle = idx % 2 === 0 ? '#ffffff' : accent;
        ctx.lineWidth = 2 * scaleFactor;
        ctx.beginPath();
        ctx.moveTo(cx - r, cy);
        ctx.lineTo(cx + r, cy);
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx, cy + r);
        ctx.stroke();
      });

      if (label) {
        ctx.fillStyle = textCol;
        ctx.shadowColor = primary;
        ctx.shadowBlur = 10 * scaleFactor;
        ctx.font = `900 ${Math.round(Math.max(18 * scaleFactor, sh * 0.036))}px Montserrat, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, iy + ih - 22 * scaleFactor, iw * 0.8);
      }
      break;
    }

    case 'wedding-gold': {
      // Ornamental double golden hairline frame with art-deco diamond corners
      const ix = x0 + m * 1.1;
      const iy = y0 + m * 1.1;
      const iw = sw - m * 2.2;
      const ih = sh - m * 2.2;
      const g = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
      g.addColorStop(0, accent);
      g.addColorStop(0.5, primary);
      g.addColorStop(1, accent);

      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(2, bw * 0.75);
      ctx.strokeRect(ix, iy, iw, ih);

      ctx.lineWidth = Math.max(1, bw * 0.35);
      ctx.strokeRect(ix + 7 * scaleFactor, iy + 7 * scaleFactor, iw - 14 * scaleFactor, ih - 14 * scaleFactor);

      // Corner diamonds
      const d = 8 * scaleFactor;
      const pts = [
        [ix + 3.5 * scaleFactor, iy + 3.5 * scaleFactor],
        [ix + iw - 3.5 * scaleFactor, iy + 3.5 * scaleFactor],
        [ix + 3.5 * scaleFactor, iy + ih - 3.5 * scaleFactor],
        [ix + iw - 3.5 * scaleFactor, iy + ih - 3.5 * scaleFactor],
      ];
      ctx.fillStyle = accent;
      for (const [px, py] of pts) {
        ctx.beginPath();
        ctx.moveTo(px, py - d);
        ctx.lineTo(px + d, py);
        ctx.lineTo(px, py + d);
        ctx.lineTo(px - d, py);
        ctx.closePath();
        ctx.fill();
      }

      if (label) {
        const ribbonW = Math.min(iw * 0.56, 360 * scaleFactor);
        const ribbonH = Math.max(30 * scaleFactor, sh * 0.055);
        ctx.save();
        ctx.fillStyle = panelBg;
        ctx.globalAlpha *= 0.82;
        roundedRect(ctx, -ribbonW / 2, iy + ih - ribbonH / 2, ribbonW, ribbonH, ribbonH / 2);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.6 * scaleFactor;
        ctx.stroke();

        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.round(ribbonH * 0.48)}px 'Playfair Display', Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, iy + ih, ribbonW - 24 * scaleFactor);
      }
      break;
    }

    case 'birthday-confetti': {
      // Festive colorful frame with animated confetti ribbons around edges
      const g = ctx.createLinearGradient(x0, y0, x0 + sw, y0 + sh);
      g.addColorStop(0, primary);
      g.addColorStop(0.5, accent);
      g.addColorStop(1, '#38bdf8');
      roundedRect(ctx, x0 + m * 0.7, y0 + m * 0.7, sw - m * 1.4, sh - m * 1.4, 20 * scaleFactor);
      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(4, bw * 1.25);
      ctx.stroke();

      const palette = [primary, accent, '#22d3ee', '#a3e635', '#facc15', '#ffffff'];
      for (let i = 0; i < 24; i++) {
        const edge = i % 4;
        const frac = ((i * 0.193 + localTime * 0.08) % 1);
        let cx = 0;
        let cy = 0;
        if (edge === 0) {
          cx = x0 + m + frac * (sw - m * 2);
          cy = y0 + m * 1.1 + Math.sin(localTime * 3 + i) * 6 * scaleFactor;
        } else if (edge === 1) {
          cx = x0 + sw - m * 1.1 + Math.cos(localTime * 3 + i) * 6 * scaleFactor;
          cy = y0 + m + frac * (sh - m * 2);
        } else if (edge === 2) {
          cx = x0 + m + frac * (sw - m * 2);
          cy = y0 + sh - m * 1.1 + Math.sin(localTime * 3 + i) * 6 * scaleFactor;
        } else {
          cx = x0 + m * 1.1 + Math.cos(localTime * 3 + i) * 6 * scaleFactor;
          cy = y0 + m + frac * (sh - m * 2);
        }
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(localTime * 2.5 + i);
        ctx.fillStyle = palette[i % palette.length];
        ctx.fillRect(-5 * scaleFactor, -2.5 * scaleFactor, 10 * scaleFactor, 5 * scaleFactor);
        ctx.restore();
      }

      if (label) {
        const banH = Math.max(36 * scaleFactor, sh * 0.068);
        const banW = Math.min(sw * 0.65, 420 * scaleFactor);
        ctx.fillStyle = accent;
        roundedRect(ctx, -banW / 2, y0 + m * 0.9, banW, banH, banH / 2);
        ctx.fill();
        ctx.fillStyle = textCol;
        ctx.font = `900 ${Math.round(banH * 0.48)}px Poppins, Montserrat, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, y0 + m * 0.9 + banH / 2, banW - 24 * scaleFactor);
      }
      break;
    }

    case 'edu-chalkboard': {
      // Classroom wooden chalkboard frame + chalk-dashed inner line + chalk tray at bottom
      const wood = Math.max(14 * scaleFactor, Math.min(sw, sh) * 0.032);
      ctx.strokeStyle = primary;
      ctx.lineWidth = wood;
      ctx.strokeRect(x0 + wood / 2, y0 + wood / 2, sw - wood, sh - wood);

      // Inner wood bevel highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = Math.max(1.5, 2 * scaleFactor);
      ctx.strokeRect(x0 + wood, y0 + wood, sw - wood * 2, sh - wood * 2);

      // Dashed chalk inner border
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.globalAlpha *= 0.62;
      ctx.lineWidth = Math.max(1.5, 2 * scaleFactor);
      ctx.setLineDash([8 * scaleFactor, 6 * scaleFactor]);
      ctx.strokeRect(x0 + wood + 8 * scaleFactor, y0 + wood + 8 * scaleFactor, sw - (wood + 8 * scaleFactor) * 2, sh - (wood + 8 * scaleFactor) * 2);
      ctx.setLineDash([]);
      ctx.restore();

      // Top chalkboard lesson title badge
      if (label) {
        const lh = Math.max(30 * scaleFactor, sh * 0.056);
        const lw = Math.min(sw * 0.68, 460 * scaleFactor);
        ctx.save();
        ctx.fillStyle = panelBg;
        ctx.globalAlpha *= 0.9;
        roundedRect(ctx, -lw / 2, y0 + wood + 10 * scaleFactor, lw, lh, 6 * scaleFactor);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.round(lh * 0.56)}px Caveat, cursive`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, y0 + wood + 10 * scaleFactor + lh / 2, lw - 20 * scaleFactor);
      }

      // Little chalk sticks on bottom tray
      const trayY = y0 + sh - wood * 0.55;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sw * 0.16, trayY - 3 * scaleFactor, 32 * scaleFactor, 6 * scaleFactor);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(sw * 0.16 + 40 * scaleFactor, trayY - 3 * scaleFactor, 26 * scaleFactor, 6 * scaleFactor);
      break;
    }

    case 'edu-whiteboard': {
      // Clean modern educational whiteboard frame with top module header bar
      const headH = Math.max(40 * scaleFactor, sh * 0.075);
      const border = Math.max(8 * scaleFactor, Math.min(sw, sh) * 0.016);
      ctx.fillStyle = panelBg;
      ctx.fillRect(x0, y0, sw, headH);
      ctx.fillRect(x0, y0 + sh - border, sw, border);
      ctx.fillRect(x0, y0 + headH, border, sh - headH - border);
      ctx.fillRect(x0 + sw - border, y0 + headH, border, sh - headH - border);

      ctx.fillStyle = primary;
      ctx.fillRect(x0, y0 + headH - 3 * scaleFactor, sw, 3 * scaleFactor);

      // Yellow highlighter accent pill on left
      ctx.fillStyle = accent;
      roundedRect(ctx, x0 + border + 8 * scaleFactor, y0 + headH * 0.22, 10 * scaleFactor, headH * 0.56, 4 * scaleFactor);
      ctx.fill();

      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.round(headH * 0.42)}px Poppins, Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'MÓDULO 01 • PASSO A PASSO', x0 + border + 26 * scaleFactor, y0 + headH / 2, sw * 0.72);
      break;
    }

    case 'corporate-webinar': {
      // Executive minimal corner frame + clean lower slide footer
      const pad = m * 0.9;
      ctx.strokeStyle = primary;
      ctx.lineWidth = Math.max(2, bw * 0.65);
      drawCornerBrackets(ctx, x0 + pad, y0 + pad, sw - pad * 2, sh - pad * 2, Math.min(sw, sh) * 0.07);

      const footH = Math.max(36 * scaleFactor, sh * 0.068);
      ctx.save();
      ctx.fillStyle = panelBg;
      ctx.globalAlpha *= 0.86;
      roundedRect(ctx, x0 + pad, y0 + sh - pad - footH, sw - pad * 2, footH, 8 * scaleFactor);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = primary;
      roundedRect(ctx, x0 + pad, y0 + sh - pad - footH, 6 * scaleFactor, footH, 3 * scaleFactor);
      ctx.fill();

      ctx.fillStyle = textCol;
      ctx.font = `700 ${Math.round(footH * 0.4)}px Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'APRESENTAÇÃO EXECUTIVA', x0 + pad + 18 * scaleFactor, y0 + sh - pad - footH / 2, sw * 0.55);

      ctx.fillStyle = accent;
      ctx.textAlign = 'right';
      ctx.font = `600 ${Math.round(footH * 0.34)}px Inter, sans-serif`;
      ctx.fillText(sublabel || 'TRANSMISSÃO OFICIAL', x0 + sw - pad - 16 * scaleFactor, y0 + sh - pad - footH / 2, sw * 0.35);
      break;
    }

    case 'camera-viewfinder': {
      // Cinema camera HUD: 4 viewfinder brackets, center crosshair, blinking REC + live TC + specs
      const pad = m * 1.1;
      const len = Math.min(sw, sh) * 0.075;
      ctx.strokeStyle = primary;
      ctx.lineWidth = Math.max(2, 2.6 * scaleFactor);
      drawCornerBrackets(ctx, x0 + pad, y0 + pad, sw - pad * 2, sh - pad * 2, len);

      // Subtle center focus crosshair
      const ch = 12 * scaleFactor;
      ctx.save();
      ctx.globalAlpha *= 0.45;
      ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
      ctx.beginPath();
      ctx.moveTo(-ch, 0);
      ctx.lineTo(ch, 0);
      ctx.moveTo(0, -ch);
      ctx.lineTo(0, ch);
      ctx.stroke();
      ctx.restore();

      // Blinking REC indicator
      const fs = Math.max(13 * scaleFactor, sh * 0.028);
      const rx = x0 + pad + 16 * scaleFactor;
      const ry = y0 + pad + 18 * scaleFactor;
      if (blink) {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(rx, ry, fs * 0.38, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.round(fs)}px 'JetBrains Mono', monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'REC', rx + fs * 0.75, ry);

      // Live timecode top-right
      const secs = Math.floor(localTime);
      const frames = Math.floor((localTime % 1) * 30);
      const mm = String(Math.floor(secs / 60)).padStart(2, '0');
      const ss = String(secs % 60).padStart(2, '0');
      const ff = String(frames).padStart(2, '0');
      ctx.textAlign = 'right';
      ctx.fillText(`00:${mm}:${ss}:${ff}`, x0 + sw - pad - 12 * scaleFactor, ry);

      // Bottom camera specs
      ctx.textAlign = 'center';
      ctx.font = `600 ${Math.round(fs * 0.82)}px 'JetBrains Mono', monospace`;
      ctx.fillText(sublabel || '4K 60FPS  •  ISO 400  •  F/2.8', 0, y0 + sh - pad - 14 * scaleFactor);
      break;
    }

    case 'polaroid-vintage': {
      // Classic instant photo Polaroid border (thick bottom chin with handwritten caption)
      const side = Math.max(16 * scaleFactor, Math.min(sw, sh) * 0.042);
      const bot = Math.max(58 * scaleFactor, sh * 0.16);
      ctx.fillStyle = panelBg;
      ctx.fillRect(x0, y0, sw, side);
      ctx.fillRect(x0, y0 + sh - bot, sw, bot);
      ctx.fillRect(x0, y0 + side, side, sh - side - bot);
      ctx.fillRect(x0 + sw - side, y0 + side, side, sh - side - bot);

      // Inner photo recess edge
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = Math.max(1.5, 2 * scaleFactor);
      ctx.strokeRect(x0 + side, y0 + side, sw - side * 2, sh - side - bot);

      ctx.fillStyle = textCol;
      ctx.font = `700 ${Math.round(bot * 0.42)}px Caveat, cursive`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label || 'Memórias', 0, y0 + sh - bot * 0.52, sw - side * 2);
      break;
    }

    case 'pip-floating':
    default: {
      // Clean rounded glowing PiP floating frame
      const rad = 18 * scaleFactor;
      const g = ctx.createLinearGradient(x0, y0, x0 + sw, y0 + sh);
      g.addColorStop(0, primary);
      g.addColorStop(1, accent);
      ctx.save();
      ctx.shadowColor = primary;
      ctx.shadowBlur = 14 * scaleFactor;
      roundedRect(ctx, x0 + bw, y0 + bw, sw - bw * 2, sh - bw * 2, rad);
      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(3, bw * 1.15);
      ctx.stroke();
      ctx.restore();

      if (label) {
        const lh = Math.max(24 * scaleFactor, sh * 0.05);
        const lw = Math.min(sw * 0.45, 200 * scaleFactor);
        ctx.fillStyle = primary;
        roundedRect(ctx, x0 + bw + 12 * scaleFactor, y0 + bw + 10 * scaleFactor, lw, lh, lh / 2);
        ctx.fill();
        ctx.fillStyle = textCol;
        ctx.font = `800 ${Math.round(lh * 0.48)}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x0 + bw + 12 * scaleFactor + lw / 2, y0 + bw + 10 * scaleFactor + lh / 2, lw - 16 * scaleFactor);
      }
      break;
    }
  }
}
