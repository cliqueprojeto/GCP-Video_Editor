/**
 * Bundled (offline) fonts. All are SIL Open Font License fonts from @fontsource, latin subset
 * (covers Portuguese and Spanish accents). They ship inside the app so text looks identical in
 * the preview, the detached window and the exported video, without internet access.
 */
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
import '@fontsource/inter/latin-900.css';
import '@fontsource/montserrat/latin-400.css';
import '@fontsource/montserrat/latin-700.css';
import '@fontsource/montserrat/latin-800.css';
import '@fontsource/montserrat/latin-900.css';
import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import '@fontsource/poppins/latin-800.css';
import '@fontsource/space-grotesk/latin-400.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/bebas-neue/latin-400.css';
import '@fontsource/anton/latin-400.css';
import '@fontsource/oswald/latin-400.css';
import '@fontsource/oswald/latin-700.css';
import '@fontsource/bungee/latin-400.css';
import '@fontsource/bangers/latin-400.css';
import '@fontsource/righteous/latin-400.css';
import '@fontsource/abril-fatface/latin-400.css';
import '@fontsource/playfair-display/latin-400.css';
import '@fontsource/playfair-display/latin-700.css';
import '@fontsource/playfair-display/latin-900.css';
import '@fontsource/roboto-slab/latin-400.css';
import '@fontsource/roboto-slab/latin-700.css';
import '@fontsource/lobster/latin-400.css';
import '@fontsource/pacifico/latin-400.css';
import '@fontsource/dancing-script/latin-400.css';
import '@fontsource/dancing-script/latin-700.css';
import '@fontsource/great-vibes/latin-400.css';
import '@fontsource/caveat/latin-400.css';
import '@fontsource/caveat/latin-700.css';
import '@fontsource/permanent-marker/latin-400.css';
import '@fontsource/orbitron/latin-400.css';
import '@fontsource/orbitron/latin-700.css';
import '@fontsource/orbitron/latin-900.css';
import '@fontsource/press-start-2p/latin-400.css';
import '@fontsource/monoton/latin-400.css';
import '@fontsource/creepster/latin-400.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-700.css';

export type FontCategory = 'sans' | 'display' | 'serif' | 'script' | 'fun';

export interface FontOption {
  family: string;
  /** CSS font-family value with fallback. */
  value: string;
  label: string;
  category: FontCategory;
  weights: number[];
}

export const FONT_LIBRARY: FontOption[] = [
  { family: 'Inter', value: "'Inter', sans-serif", label: 'Inter (Moderna)', category: 'sans', weights: [400, 600, 700, 800, 900] },
  { family: 'Montserrat', value: "'Montserrat', sans-serif", label: 'Montserrat (Studio)', category: 'sans', weights: [400, 700, 800, 900] },
  { family: 'Poppins', value: "'Poppins', sans-serif", label: 'Poppins (Clean)', category: 'sans', weights: [400, 600, 700, 800] },
  { family: 'Space Grotesk', value: "'Space Grotesk', sans-serif", label: 'Space Grotesk (Tech)', category: 'sans', weights: [400, 700] },
  { family: 'Bebas Neue', value: "'Bebas Neue', sans-serif", label: 'Bebas Neue (Cinema)', category: 'display', weights: [400] },
  { family: 'Anton', value: "'Anton', sans-serif", label: 'Anton (Viral Impact)', category: 'display', weights: [400] },
  { family: 'Oswald', value: "'Oswald', sans-serif", label: 'Oswald (Condensada)', category: 'display', weights: [400, 700] },
  { family: 'Bungee', value: "'Bungee', sans-serif", label: 'Bungee (Urbana)', category: 'display', weights: [400] },
  { family: 'Bangers', value: "'Bangers', cursive", label: 'Bangers (Quadrinhos)', category: 'display', weights: [400] },
  { family: 'Righteous', value: "'Righteous', sans-serif", label: 'Righteous (Retrô)', category: 'display', weights: [400] },
  { family: 'Abril Fatface', value: "'Abril Fatface', serif", label: 'Abril Fatface (Revista)', category: 'serif', weights: [400] },
  { family: 'Playfair Display', value: "'Playfair Display', serif", label: 'Playfair Display (Elegante)', category: 'serif', weights: [400, 700, 900] },
  { family: 'Roboto Slab', value: "'Roboto Slab', serif", label: 'Roboto Slab (Jornal)', category: 'serif', weights: [400, 700] },
  { family: 'Lobster', value: "'Lobster', cursive", label: 'Lobster (Vintage)', category: 'script', weights: [400] },
  { family: 'Pacifico', value: "'Pacifico', cursive", label: 'Pacifico (Praia)', category: 'script', weights: [400] },
  { family: 'Dancing Script', value: "'Dancing Script', cursive", label: 'Dancing Script (Assinatura)', category: 'script', weights: [400, 700] },
  { family: 'Great Vibes', value: "'Great Vibes', cursive", label: 'Great Vibes (Casamento)', category: 'script', weights: [400] },
  { family: 'Caveat', value: "'Caveat', cursive", label: 'Caveat (Manuscrita)', category: 'script', weights: [400, 700] },
  { family: 'Permanent Marker', value: "'Permanent Marker', cursive", label: 'Permanent Marker (Pincel)', category: 'script', weights: [400] },
  { family: 'Orbitron', value: "'Orbitron', sans-serif", label: 'Orbitron (Futurista)', category: 'fun', weights: [400, 700, 900] },
  { family: 'Press Start 2P', value: "'Press Start 2P', monospace", label: 'Press Start 2P (Gamer 8-bit)', category: 'fun', weights: [400] },
  { family: 'Monoton', value: "'Monoton', cursive", label: 'Monoton (Neon)', category: 'fun', weights: [400] },
  { family: 'Creepster', value: "'Creepster', cursive", label: 'Creepster (Terror)', category: 'fun', weights: [400] },
  { family: 'JetBrains Mono', value: "'JetBrains Mono', monospace", label: 'JetBrains Mono (Código)', category: 'fun', weights: [400, 700] },
  { family: 'Georgia', value: 'Georgia, Times New Roman, serif', label: 'Georgia (Sistema)', category: 'serif', weights: [400, 700] },
  { family: 'Impact', value: 'Impact, Anton, sans-serif', label: 'Impact (Sistema)', category: 'display', weights: [400] },
  { family: 'Arial', value: 'Arial, Helvetica, sans-serif', label: 'Arial (Sistema)', category: 'sans', weights: [400, 700] },
];

let preloaded: Promise<void> | null = null;

/**
 * Asks the browser to load every bundled font face so canvas text never draws with a fallback
 * on the first frames. Safe to call many times.
 */
export function preloadFonts(): Promise<void> {
  if (preloaded) return preloaded;
  if (typeof document === 'undefined' || !document.fonts?.load) return (preloaded = Promise.resolve());
  const jobs: Promise<unknown>[] = [];
  for (const f of FONT_LIBRARY) {
    for (const w of f.weights) jobs.push(document.fonts.load(`${w} 32px '${f.family}'`).catch(() => undefined));
  }
  preloaded = Promise.all(jobs).then(() => undefined);
  return preloaded;
}
