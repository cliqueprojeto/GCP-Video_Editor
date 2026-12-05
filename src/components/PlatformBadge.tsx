import React from 'react';
import {
  AudioWaveform,
  Clapperboard,
  Disc3,
  Film,
  Globe,
  Music,
  Smartphone,
  Tv,
} from 'lucide-react';

/**
 * Contextual platform badges for the export presets (simplified glyphs drawn for the app,
 * in each service's identity colour) — makes the render screen easier to scan and more premium.
 */
interface BadgeDef {
  bg: string;
  glyph: React.ReactNode;
  label: string;
}

const W = '#ffffff';

const svg = (children: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    {children}
  </svg>
);

const text = (t: string, size = 13, weight = 800, family = 'Inter, Arial, sans-serif') => (
  <span style={{ fontFamily: family, fontWeight: weight, fontSize: size, lineHeight: 1, color: W }}>{t}</span>
);

const DEFS: Record<string, BadgeDef> = {
  youtube: {
    label: 'YouTube',
    bg: 'linear-gradient(135deg,#ff3d3d,#c4000b)',
    glyph: svg(
      <>
        <rect x="2.5" y="5.5" width="19" height="13" rx="4" fill={W} />
        <path d="M10 9v6l5-3z" fill="#e00010" />
      </>,
    ),
  },
  shorts: {
    label: 'YouTube Shorts',
    bg: 'linear-gradient(135deg,#ff3d3d,#c4000b)',
    glyph: svg(
      <>
        <rect x="7" y="2.5" width="10" height="19" rx="4" fill={W} />
        <path d="M10.5 9.5v5l4-2.5z" fill="#e00010" />
      </>,
    ),
  },
  instagram: {
    label: 'Instagram',
    bg: 'radial-gradient(circle at 30% 107%,#fdf497 0%,#fdf497 5%,#fd5949 45%,#d6249f 60%,#285aeb 90%)',
    glyph: svg(
      <>
        <rect x="4" y="4" width="16" height="16" rx="5" stroke={W} strokeWidth="2" />
        <circle cx="12" cy="12" r="3.6" stroke={W} strokeWidth="2" />
        <circle cx="17" cy="7" r="1.2" fill={W} />
      </>,
    ),
  },
  tiktok: {
    label: 'TikTok',
    bg: 'linear-gradient(135deg,#111,#000)',
    glyph: svg(
      <>
        <path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5" stroke="#25f4ee" strokeWidth="2.4" strokeLinecap="round" transform="translate(-0.8 0.6)" />
        <path d="M14 4c.4 2.4 2 4 4.5 4.3" stroke="#fe2c55" strokeWidth="2.4" strokeLinecap="round" transform="translate(0.8 -0.4)" />
        <path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5M14 4c.4 2.4 2 4 4.5 4.3" stroke={W} strokeWidth="2" strokeLinecap="round" />
      </>,
    ),
  },
  whatsapp: {
    label: 'WhatsApp',
    bg: 'linear-gradient(135deg,#2fe271,#128c4a)',
    glyph: svg(
      <>
        <path d="M12 3.5a8.5 8.5 0 0 0-7.3 12.9L3.6 20.5l4.2-1.1A8.5 8.5 0 1 0 12 3.5z" stroke={W} strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M9.2 8.6c.3-.6.7-.6 1-.5l.7 1.6c.1.3 0 .5-.2.7l-.5.6c.6 1.2 1.6 2.1 2.8 2.7l.6-.6c.2-.2.5-.3.7-.2l1.6.8c.2.1.2.6-.1 1-.6.8-1.7 1-2.7.5-2-.9-3.6-2.5-4.4-4.4-.3-.8-.1-1.7.5-2.2z" fill={W} />
      </>,
    ),
  },
  telegram: {
    label: 'Telegram',
    bg: 'linear-gradient(135deg,#37bbfe,#007dbb)',
    glyph: svg(<path d="M3.5 11.4l15.6-6c.7-.3 1.4.2 1.2 1.1l-2.7 12.6c-.2.8-.8 1-1.4.6l-4-3-2 1.9c-.2.2-.4.3-.8.3l.3-4.1 7.4-6.7c.3-.3 0-.5-.5-.2l-9.1 5.7-3.9-1.2c-.9-.3-.9-.9.2-1.3z" fill={W} />),
  },
  discord: {
    label: 'Discord',
    bg: 'linear-gradient(135deg,#7289ff,#4752c4)',
    glyph: svg(
      <>
        <path d="M7 7.2c1.6-.8 3.2-1.1 5-1.1s3.4.3 5 1.1c1.4 2 2.2 4.3 2.1 7.4-1.3 1-2.7 1.6-4.1 2l-.8-1.4c-1.4.4-3 .4-4.4 0l-.8 1.4c-1.4-.4-2.8-1-4.1-2-.1-3.1.7-5.4 2.1-7.4z" fill={W} />
        <circle cx="9.6" cy="12.2" r="1.3" fill="#5865f2" />
        <circle cx="14.4" cy="12.2" r="1.3" fill="#5865f2" />
      </>,
    ),
  },
  facebook: {
    label: 'Facebook',
    bg: 'linear-gradient(135deg,#3b8bff,#0b5cd6)',
    glyph: text('f', 18, 900, 'Arial Black, Arial, sans-serif'),
  },
  linkedin: { label: 'LinkedIn', bg: 'linear-gradient(135deg,#1f8fe0,#0a66c2)', glyph: text('in', 13, 900) },
  x: { label: 'X', bg: 'linear-gradient(135deg,#2b2b2b,#000)', glyph: text('𝕏', 15, 700) },
  threads: { label: 'Threads', bg: 'linear-gradient(135deg,#2b2b2b,#000)', glyph: text('@', 16, 800) },
  kwai: { label: 'Kwai', bg: 'linear-gradient(135deg,#ff9a2e,#ff6000)', glyph: text('K', 15, 900) },
  pinterest: { label: 'Pinterest', bg: 'linear-gradient(135deg,#f0323c,#bd081c)', glyph: text('P', 16, 900, 'Georgia, serif') },
  snapchat: {
    label: 'Snapchat',
    bg: 'linear-gradient(135deg,#fffc00,#f5d800)',
    glyph: svg(<path d="M12 4c2.6 0 4.4 2 4.4 4.6v2l1.6-.4c.5 0 .7.5.3.8l-1.8 1c.6 1.6 1.8 2.7 3.3 3.2-.3.6-1.2.8-2.2.9l-.3 1.1c-1-.2-2-.1-2.9.5-.8.5-1.5.8-2.4.8s-1.6-.3-2.4-.8c-.9-.6-1.9-.7-2.9-.5l-.3-1.1c-1-.1-1.9-.3-2.2-.9 1.5-.5 2.7-1.6 3.3-3.2l-1.8-1c-.4-.3-.2-.8.3-.8l1.6.4v-2C7.6 6 9.4 4 12 4z" fill={W} stroke="#111" strokeWidth="1.1" strokeLinejoin="round" />),
  },
  twitch: {
    label: 'Twitch',
    bg: 'linear-gradient(135deg,#a970ff,#6a2fd1)',
    glyph: svg(
      <>
        <path d="M5 3.5h15v10l-4 4h-3.5l-2.5 2.5V17.5H6.5L5 16z" stroke={W} strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M11 7.5v4M15.5 7.5v4" stroke={W} strokeWidth="1.8" strokeLinecap="round" />
      </>,
    ),
  },
  kick: { label: 'Kick', bg: 'linear-gradient(135deg,#53fc18,#2fbf00)', glyph: <span style={{ fontWeight: 900, fontSize: 15, color: '#0b0e0f' }}>K</span> },
  vimeo: { label: 'Vimeo', bg: 'linear-gradient(135deg,#3fc6ff,#1295c9)', glyph: text('v', 17, 900, 'Georgia, serif') },
  spotify: {
    label: 'Spotify',
    bg: 'linear-gradient(135deg,#2fe36f,#139e47)',
    glyph: svg(
      <>
        <path d="M6 9.4c4-1.2 8.3-.9 12 1" stroke="#0b0e0f" strokeWidth="2" strokeLinecap="round" />
        <path d="M6.8 12.6c3.4-.9 6.7-.6 9.8.9" stroke="#0b0e0f" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M7.6 15.6c2.6-.6 5.1-.4 7.4.7" stroke="#0b0e0f" strokeWidth="1.6" strokeLinecap="round" />
      </>,
    ),
  },
  streaming: { label: 'Streaming', bg: 'linear-gradient(135deg,#e50914,#7a0008)', glyph: <Tv color={W} /> },
  cinema: { label: 'Cinema', bg: 'linear-gradient(135deg,#d4a017,#8a6400)', glyph: <Clapperboard color={W} /> },
  gif: { label: 'GIF', bg: 'linear-gradient(135deg,#ff6ec4,#7873f5)', glyph: <Film color={W} /> },
  web: { label: 'Web', bg: 'linear-gradient(135deg,#38bdf8,#0369a1)', glyph: <Globe color={W} /> },
  stories: { label: 'Stories', bg: 'linear-gradient(135deg,#f58529,#dd2a7b)', glyph: <Smartphone color={W} /> },
  mp3: { label: 'MP3', bg: 'linear-gradient(135deg,#f59e0b,#b45309)', glyph: <Music color={W} /> },
  wav: { label: 'WAV', bg: 'linear-gradient(135deg,#22d3ee,#0e7490)', glyph: <AudioWaveform color={W} /> },
  flac: { label: 'FLAC', bg: 'linear-gradient(135deg,#a78bfa,#6d28d9)', glyph: <Disc3 color={W} /> },
};

export function platformKeyForPreset(id: string): string {
  const k = id.toLowerCase();
  if (k.includes('shorts')) return 'shorts';
  const order = [
    'youtube', 'instagram', 'tiktok', 'whatsapp', 'telegram', 'discord', 'facebook', 'linkedin',
    'threads', 'kwai', 'pinterest', 'snapchat', 'twitch', 'kick', 'vimeo', 'spotify', 'streaming',
  ];
  const found = order.find((p) => k.includes(p));
  if (found) return found;
  if (k.startsWith('x-') || k.includes('twitter')) return 'x';
  if (k.includes('gif')) return 'gif';
  if (k.includes('mp3')) return 'mp3';
  if (k.includes('wav')) return 'wav';
  if (k.includes('flac')) return 'flac';
  if (k.includes('cinema') || k.includes('master')) return 'cinema';
  return 'web';
}

export const PlatformBadge: React.FC<{ presetId: string; size?: number }> = ({ presetId, size = 26 }) => {
  const def = DEFS[platformKeyForPreset(presetId)] ?? DEFS.web;
  return (
    <span
      className="platform-badge"
      style={{ background: def.bg, width: size, height: size }}
      title={def.label}
      aria-label={def.label}
    >
      {def.glyph}
    </span>
  );
};
