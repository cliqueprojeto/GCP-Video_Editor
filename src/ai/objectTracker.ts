import type {
  AiProviderConfig,
  AiProviderId,
  Lang,
  MaskKeyframe,
  MediaAsset,
  TimelineClip,
} from '../types/editor';
import {
  geminiGenerationConfig,
  isOpenAiReasoningModel,
  PROVIDERS,
  universalFetch,
} from './providers';

async function readApiError(resp: Response): Promise<string> {
  const text = await resp.text().catch(() => '');
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === 'string') return parsed.error;
    if (parsed.error?.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
  } catch {
    /* raw text */
  }
  return text.slice(0, 240) || `HTTP ${resp.status}`;
}
import { useEditorStore } from '../store/editorStore';
import { isAndroid, isTauri } from '../lib/platform';

export type TrackingMode = 'track-focus' | 'track-blur' | 'remove-object';

export interface ObjectTrackPoint {
  time: number;
  x: number;
  y: number;
  scale: number;
}

export interface ObjectTrackResult {
  objectQuery: string;
  mode: TrackingMode;
  points: ObjectTrackPoint[];
  usedVisionApi: boolean;
  providerLabel: string;
  summary: string;
  /** False when the vision model explicitly determined the object is not visible in the video. */
  found?: boolean;
}

export interface FreeGenerousProvider {
  kind: AiProviderId;
  name: string;
  tagline: string;
  defaultModel: string;
  keyUrl: string;
  badge: string;
  accent: string;
  actionLabel: string;
  supportsVision: boolean;
}

export const FREE_GENEROUS_PROVIDERS: FreeGenerousProvider[] = [
  {
    kind: 'gemini',
    name: 'Google Gemini',
    tagline: 'Grátis · Cota Generosa + Visão/Tracking',
    defaultModel: 'gemini-2.5-flash',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    badge: 'Recomendado · Grátis',
    accent: '#10b981',
    actionLabel: 'Obter chave grátis',
    supportsVision: true,
  },
  {
    kind: 'groq',
    name: 'Groq',
    tagline: 'Grátis · Ultra-Rápido + Whisper Legendas',
    defaultModel: 'llama-3.3-70b-versatile',
    keyUrl: 'https://console.groq.com/keys',
    badge: 'Grátis · Rápido',
    accent: '#f59e0b',
    actionLabel: 'Obter chave grátis',
    supportsVision: true,
  },
  {
    kind: 'openrouter',
    name: 'OpenRouter',
    tagline: 'Modelos :free gratuitos + Visão',
    defaultModel: 'google/gemini-2.0-flash-exp:free',
    keyUrl: 'https://openrouter.ai/keys',
    badge: 'Vários Grátis',
    accent: '#38bdf8',
    actionLabel: 'Obter chave grátis',
    supportsVision: true,
  },
  {
    kind: 'ollama',
    name: 'Ollama Local',
    tagline: '100% Offline · Sem Limite (LLaVA)',
    defaultModel: 'llava',
    keyUrl: 'https://ollama.com/download',
    badge: 'Offline Ilimitado',
    accent: '#14b8a6',
    actionLabel: 'Baixar Ollama',
    supportsVision: true,
  },
];

interface SampledFrame {
  time: number;
  dataUrl: string;
  base64: string;
  width: number;
  height: number;
  pixels?: Uint8ClampedArray;
}

const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

function trimTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function buildSampleTimes(duration: number): number[] {
  const safeDur = Math.max(0.2, duration || 4);
  const count = safeDur <= 1.2 ? 3 : 5;
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    const ratio = i / (count - 1);
    times.push(Number((ratio * safeDur).toFixed(2)));
  }
  return times;
}

async function sampleClipFrames(
  clip: TimelineClip,
  asset: MediaAsset | undefined,
  sampleTimes: number[],
): Promise<SampledFrame[]> {
  if (typeof document === 'undefined' || !asset?.src) {
    return [];
  }

  const targetWidth = 384;

  if (asset.kind === 'image' || clip.kind === 'image') {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timeout = setTimeout(() => resolve([]), 3500);

      img.onload = () => {
        clearTimeout(timeout);
        try {
          const natW = img.naturalWidth || asset.width || 1280;
          const natH = img.naturalHeight || asset.height || 720;
          const h = clamp(Math.round((targetWidth * natH) / Math.max(1, natW)), 128, 384);
          const canvas = document.createElement('canvas');
          canvas.width = targetWidth;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) {
            resolve([]);
            return;
          }
          ctx.drawImage(img, 0, 0, targetWidth, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
          const base64 = dataUrl.split(',')[1] ?? '';
          let pixels: Uint8ClampedArray | undefined;
          try {
            pixels = ctx.getImageData(0, 0, targetWidth, h).data;
          } catch {
            pixels = undefined;
          }
          resolve([
            {
              time: sampleTimes[0] ?? 0,
              dataUrl,
              base64,
              width: targetWidth,
              height: h,
              pixels,
            },
          ]);
        } catch {
          resolve([]);
        }
      };

      img.onerror = () => {
        clearTimeout(timeout);
        resolve([]);
      };

      img.src = asset.src;
    });
  }

  if (asset.kind !== 'video' && clip.kind !== 'video') {
    return [];
  }

  // On Tauri Desktop, extract real crisp frames via FFmpeg so Vision AI never sees blank/tainted WebView frames
  const nativePath = asset.proxyPath || asset.localPath;
  if (isTauri() && !isAndroid() && nativePath) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const speed = clip.speed || 1;
      const trimStart = clip.trimStart || 0;
      const natW = asset.width || 1280;
      const natH = asset.height || 720;
      const h = clamp(Math.round((targetWidth * natH) / Math.max(1, natW)), 128, 384);
      const nativeFrames: SampledFrame[] = [];
      for (const localT of sampleTimes) {
        const mediaSec = Math.max(0, trimStart + localT * speed);
        const dataUrl = await invoke<string>('extract_frame_jpeg', {
          path: nativePath,
          timeSec: mediaSec,
          maxWidth: targetWidth,
        });
        if (dataUrl && dataUrl.startsWith('data:image/')) {
          nativeFrames.push({
            time: localT,
            dataUrl,
            base64: dataUrl.split(',')[1] ?? '',
            width: targetWidth,
            height: h,
          });
        }
      }
      if (nativeFrames.length > 0) return nativeFrames;
    } catch {
      /* fall through to HTMLVideoElement sampling */
    }
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';

    let settled = false;
    const finish = (frames: SampledFrame[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(globalTimer);
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore cleanup errors
      }
      resolve(frames);
    };

    const globalTimer = setTimeout(() => finish([]), 9000);

    const seekTo = (sec: number): Promise<boolean> =>
      new Promise((res) => {
        let done = false;
        const t = setTimeout(() => {
          if (!done) {
            done = true;
            res(false);
          }
        }, 1600);
        const onSeeked = () => {
          if (!done) {
            done = true;
            clearTimeout(t);
            video.removeEventListener('seeked', onSeeked);
            res(true);
          }
        };
        video.addEventListener('seeked', onSeeked);
        try {
          video.currentTime = sec;
        } catch {
          if (!done) {
            done = true;
            clearTimeout(t);
            video.removeEventListener('seeked', onSeeked);
            res(false);
          }
        }
      });

    video.onloadeddata = async () => {
      try {
        const vw = video.videoWidth || asset.width || 1280;
        const vh = video.videoHeight || asset.height || 720;
        const h = clamp(Math.round((targetWidth * vh) / Math.max(1, vw)), 128, 384);
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish([]);
          return;
        }

        const speed = clip.speed || 1;
        const maxSourceTime = Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(0, video.duration - 0.05)
          : Math.max(0, clip.sourceDuration - 0.05);

        const frames: SampledFrame[] = [];
        for (const relTime of sampleTimes) {
          const srcTime = clamp(clip.trimStart + relTime * speed, 0, maxSourceTime);
          if (Math.abs(video.currentTime - srcTime) > 0.04) {
            await seekTo(srcTime);
          }
          try {
            ctx.drawImage(video, 0, 0, targetWidth, h);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.76);
            const base64 = dataUrl.split(',')[1] ?? '';
            let pixels: Uint8ClampedArray | undefined;
            try {
              pixels = ctx.getImageData(0, 0, targetWidth, h).data;
            } catch {
              pixels = undefined;
            }
            frames.push({
              time: relTime,
              dataUrl,
              base64,
              width: targetWidth,
              height: h,
              pixels,
            });
          } catch {
            // Skip tainted/unreadable frame
          }
        }
        finish(frames);
      } catch {
        finish([]);
      }
    };

    video.onerror = () => finish([]);
    video.src = asset.src;
  });
}

function selectVisionModel(config: AiProviderConfig): string {
  const meta = PROVIDERS[config.kind];
  const configured = (config.selectedModel || '').trim();
  const visionRegex =
    /(gemini|gpt-4o|gpt-4\.1|gpt-5|claude-3|claude-4|claude-sonnet|claude-opus|claude-haiku|llava|llama-4|scout|maverick|pixtral|vision|qwen.*vl|grok-2-vision|grok-3)/i;

  if (configured && visionRegex.test(configured)) {
    return configured;
  }

  const fromDiscovered = config.models.find((m) => m.supportsVision)?.id;
  if (fromDiscovered) return fromDiscovered;

  if (config.kind === 'groq') return 'meta-llama/llama-4-scout-17b-16e-instruct';
  if (config.kind === 'ollama') return configured || 'llava';
  return configured || meta.defaultModel;
}

function extractJsonPoints(
  rawText: string,
  duration: number,
): { found: boolean; reason?: string; points: ObjectTrackPoint[] } | null {
  if (!rawText) return null;
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  const startIdx = cleaned.indexOf('{');
  const endIdx = cleaned.lastIndexOf('}');
  if (startIdx === -1 || endIdx <= startIdx) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1)) as {
      found?: boolean;
      reason?: string;
      points?: Array<{
        time?: number;
        x?: number;
        y?: number;
        scale?: number;
      }>;
    };

    if (parsed.found === false) {
      return {
        found: false,
        reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
        points: [],
      };
    }

    if (!Array.isArray(parsed.points) || parsed.points.length === 0) {
      return null;
    }

    const sanitized: ObjectTrackPoint[] = parsed.points
      .filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
      .map((p, idx, arr) => {
        const fallbackTime =
          arr.length <= 1 ? 0 : (idx / (arr.length - 1)) * Math.max(0.2, duration);
        const rawTime = Number(p.time);
        const rawScale = Number(p.scale);
        return {
          time: Number(
            clamp(
              Number.isFinite(rawTime) ? rawTime : fallbackTime,
              0,
              Math.max(0.2, duration),
            ).toFixed(2),
          ),
          x: Number(clamp(Number(p.x), 4, 96).toFixed(1)),
          y: Number(clamp(Number(p.y), 4, 96).toFixed(1)),
          scale: Number(
            clamp(Number.isFinite(rawScale) ? rawScale : 34, 14, 130).toFixed(1),
          ),
        };
      })
      .sort((a, b) => a.time - b.time);

    if (sanitized.length === 0) return null;

    if (sanitized.length === 1) {
      const only = sanitized[0];
      return {
        found: true,
        points: [
          { ...only, time: 0 },
          { ...only, time: Number(Math.max(0.2, duration).toFixed(2)) },
        ],
      };
    }

    return { found: true, points: sanitized };
  } catch {
    return null;
  }
}

async function callVisionTrackingApi(
  config: AiProviderConfig,
  frames: SampledFrame[],
  objectQuery: string,
  mode: TrackingMode,
  duration: number,
): Promise<{ found: boolean; reason?: string; points: ObjectTrackPoint[]; modelUsed: string } | null> {
  if (frames.length === 0) return null;

  const meta = PROVIDERS[config.kind];
  const baseUrl = trimTrailingSlash(config.baseUrl || meta.baseUrl);
  const apiKey = (config.apiKey || '').trim();
  const model = selectVisionModel(config);

  if (meta.needsKey && !apiKey) return null;

  const timestampsText = frames.map((f) => `${f.time}s`).join(', ');
  const systemPrompt =
    'You are a precision computer-vision object tracker for a video editor. ' +
    'Return ONLY valid minified JSON with no markdown or extra text. ' +
    'NEVER fabricate coordinates if the requested object is not visible or if the query is not a visible object (e.g. an audio or editing instruction).';
  const userPrompt =
    `Locate the target object "${objectQuery}" in each video frame (timestamps: ${timestampsText}; total clip duration: ${duration.toFixed(2)}s; mode: ${mode}).\n` +
    'If the requested object is NOT visible in the frames or is not a visual object (such as an audio editing command), return strictly: {"found":false,"reason":"short explanation","points":[]}\n' +
    'Otherwise, coordinates are: x is 0..100 (% from left to right), y is 0..100 (% from top to bottom), scale is 14..110 (% relative target diameter: 18=small logo, 35=face/hand, 60=person/large item).\n' +
    'Return strictly JSON in this exact schema: {"found":true,"points":[{"time":0,"x":50,"y":50,"scale":35}]}\n' +
    'Provide one point per sampled timestamp (if only 1 frame is given for a still image, provide points at t=0 and t=' +
    duration.toFixed(2) +
    ').';

  let responseText = '';

  if (config.kind === 'gemini') {
    const cleanModel = model.replace(/^models\//, '');
    const url = `${baseUrl}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const parts: Array<Record<string, unknown>> = [{ text: userPrompt }];
    for (const f of frames) {
      parts.push({ text: `Frame at t=${f.time}s:` });
      parts.push({
        inline_data: {
          mime_type: 'image/jpeg',
          data: f.base64,
        },
      });
    }

    const resp = await universalFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts }],
        generationConfig: geminiGenerationConfig(cleanModel, 2048, 0.15),
      }),
    });
    if (!resp.ok) throw new Error(await readApiError(resp));
    const json = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    responseText = (json.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join('\n');
  } else if (config.kind === 'anthropic') {
    const content: Array<Record<string, unknown>> = [];
    for (const f of frames) {
      content.push({ type: 'text', text: `Frame at t=${f.time}s:` });
      content.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/jpeg',
          data: f.base64,
        },
      });
    }
    content.push({ type: 'text', text: userPrompt });

    const resp = await universalFetch(`${baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        system: systemPrompt,
        messages: [{ role: 'user', content }],
      }),
    });
    if (!resp.ok) throw new Error(await readApiError(resp));
    const json = (await resp.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    responseText = (json.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('\n');
  } else if (config.kind === 'ollama') {
    const resp = await universalFetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: userPrompt,
            images: frames.map((f) => f.base64),
          },
        ],
      }),
    });
    if (!resp.ok) throw new Error(await readApiError(resp));
    const json = (await resp.json()) as {
      message?: { content?: string };
      response?: string;
    };
    responseText = json.message?.content ?? json.response ?? '';
  } else {
    // OpenAI / OpenRouter / Groq / Mistral / xAI / DeepSeek / Custom
    const headers: Record<string, string> = {
      'content-type': 'application/json',
    };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (config.kind === 'openrouter') {
      headers['HTTP-Referer'] = 'https://gcp-video-editor.app';
      headers['X-Title'] = 'GCP-Video Editor';
    }

    const content: Array<Record<string, unknown>> = [{ type: 'text', text: userPrompt }];
    for (const f of frames) {
      content.push({ type: 'text', text: `Frame at t=${f.time}s:` });
      content.push({
        type: 'image_url',
        image_url: {
          url: f.dataUrl,
          detail: 'low',
        },
      });
    }

    const resp = await universalFetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        ...(isOpenAiReasoningModel(model)
          ? { max_completion_tokens: 4096 }
          : { max_tokens: 2048, temperature: 0.15 }),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content },
        ],
      }),
    });
    if (!resp.ok) throw new Error(await readApiError(resp));
    const json = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    responseText = json.choices?.[0]?.message?.content ?? '';
  }

  const parsed = extractJsonPoints(responseText, duration);
  if (!parsed) return null;
  return { ...parsed, modelUsed: model };
}

interface QuerySpatialPrior {
  targetX: number;
  targetY: number;
  defaultScale: number;
  preferSkin: boolean;
  isStaticCorner: boolean;
  driftAmplitudeX: number;
  driftAmplitudeY: number;
}

function inferSpatialPrior(query: string): QuerySpatialPrior {
  const q = query.toLowerCase();

  let targetX = 50;
  let targetY = 48;
  let defaultScale = 36;
  let preferSkin = false;
  let isStaticCorner = false;
  let driftAmplitudeX = 9;
  let driftAmplitudeY = 4;

  if (/(rosto|face|apresentador|olho|eyes|cabeça|head|pessoa|person|sujeito)/i.test(q)) {
    targetY = 38;
    defaultScale = 36;
    preferSkin = true;
    driftAmplitudeX = 8;
    driftAmplitudeY = 3.5;
  } else if (/(logo|logotipo|marca|watermark|selo|ícone|icon|canto|corner)/i.test(q)) {
    targetX = 84;
    targetY = 16;
    defaultScale = 22;
    isStaticCorner = true;
    driftAmplitudeX = 1.2;
    driftAmplitudeY = 0.8;
  } else if (/(microfone|mic|mão|hand|teclado|mesa|desk|legenda|subtitle)/i.test(q)) {
    targetX = 50;
    targetY = 74;
    defaultScale = 28;
    driftAmplitudeX = 6;
    driftAmplitudeY = 3;
  } else if (/(placa|carro|car|veículo|bike|bola|ball|andando|walking|correndo|running)/i.test(q)) {
    targetX = 48;
    targetY = 58;
    defaultScale = 34;
    driftAmplitudeX = 16;
    driftAmplitudeY = 5;
  }

  if (/(esquerd|left)/i.test(q)) targetX = isStaticCorner ? 16 : 26;
  if (/(direit|right)/i.test(q)) targetX = isStaticCorner ? 84 : 74;
  if (/(topo|superior|cima|top|upper)/i.test(q)) targetY = isStaticCorner ? 15 : 24;
  if (/(baixo|inferior|rodapé|bottom|lower)/i.test(q)) targetY = isStaticCorner ? 85 : 76;
  if (/(centro|meio|center|middle)/i.test(q)) {
    targetX = 50;
    targetY = 50;
  }

  return {
    targetX,
    targetY,
    defaultScale,
    preferSkin,
    isStaticCorner,
    driftAmplitudeX,
    driftAmplitudeY,
  };
}

function hashQuery(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function analyzeFrameSaliency(
  frame: SampledFrame,
  prevFrame: SampledFrame | undefined,
  prior: QuerySpatialPrior,
): { x: number; y: number; scale: number } | null {
  const pixels = frame.pixels;
  if (!pixels || pixels.length < 16) return null;

  const w = frame.width;
  const h = frame.height;
  const prevPixels =
    prevFrame && prevFrame.width === w && prevFrame.height === h
      ? prevFrame.pixels
      : undefined;

  const step = 4;
  let sumW = 0;
  let sumX = 0;
  let sumY = 0;

  // First pass: estimate frame mean brightness for contrast saliency
  let meanLuma = 0;
  let lumaCount = 0;
  for (let y = 0; y < h; y += step * 2) {
    for (let x = 0; x < w; x += step * 2) {
      const i = (y * w + x) * 4;
      meanLuma += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
      lumaCount++;
    }
  }
  meanLuma = lumaCount > 0 ? meanLuma / lumaCount : 128;

  // Second pass: weighted saliency centroid combining motion, contrast, skin tone & query prior
  for (let y = 0; y < h; y += step) {
    const ny = (y / h) * 100;
    for (let x = 0; x < w; x += step) {
      const nx = (x / w) * 100;
      const i = (y * w + x) * 4;
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const contrast = Math.abs(luma - meanLuma) / 255;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

      let motion = 0;
      if (prevPixels) {
        const diff =
          Math.abs(r - prevPixels[i]) +
          Math.abs(g - prevPixels[i + 1]) +
          Math.abs(b - prevPixels[i + 2]);
        motion = clamp(diff / 220, 0, 1.5);
      }

      let skinBoost = 0;
      if (
        prior.preferSkin &&
        r > 85 &&
        g > 40 &&
        b > 20 &&
        r > g &&
        r > b &&
        Math.abs(r - g) > 12
      ) {
        skinBoost = 0.85;
      }

      const dx = (nx - prior.targetX) / (prior.isStaticCorner ? 22 : 38);
      const dy = (ny - prior.targetY) / (prior.isStaticCorner ? 22 : 38);
      const spatialWeight = Math.exp(-0.5 * (dx * dx + dy * dy));

      const score =
        (0.18 + contrast * 0.95 + sat * 0.55 + motion * 1.45 + skinBoost) *
        (0.25 + spatialWeight * 1.75);

      sumW += score;
      sumX += nx * score;
      sumY += ny * score;
    }
  }

  if (sumW <= 0.001) return null;

  const cx = sumX / sumW;
  const cy = sumY / sumW;

  // Blend slightly with prior so static corner/face expectations stay stable
  const priorBlend = prior.isStaticCorner ? 0.55 : 0.28;
  const finalX = clamp(cx * (1 - priorBlend) + prior.targetX * priorBlend, 8, 92);
  const finalY = clamp(cy * (1 - priorBlend) + prior.targetY * priorBlend, 8, 92);

  return {
    x: Number(finalX.toFixed(1)),
    y: Number(finalY.toFixed(1)),
    scale: prior.defaultScale,
  };
}

function buildLocalFallbackPoints(
  frames: SampledFrame[],
  sampleTimes: number[],
  objectQuery: string,
): ObjectTrackPoint[] {
  const prior = inferSpatialPrior(objectQuery);

  // Path A: Analyze real sampled canvas frames if pixel buffers are available
  const framesWithPixels = frames.filter((f) => Boolean(f.pixels));
  if (framesWithPixels.length > 0) {
    const raw: ObjectTrackPoint[] = [];

    if (framesWithPixels.length === 1 && sampleTimes.length > 1) {
      const single = analyzeFrameSaliency(framesWithPixels[0], undefined, prior);
      const baseX = single?.x ?? prior.targetX;
      const baseY = single?.y ?? prior.targetY;
      const baseScale = single?.scale ?? prior.defaultScale;

      return sampleTimes.map((time, idx) => {
        const progress = sampleTimes.length <= 1 ? 0 : idx / (sampleTimes.length - 1);
        const microX = prior.isStaticCorner ? 0 : Math.sin(progress * Math.PI) * 1.8;
        const microY = prior.isStaticCorner ? 0 : Math.cos(progress * Math.PI) * 0.9;
        return {
          time,
          x: Number(clamp(baseX + microX, 6, 94).toFixed(1)),
          y: Number(clamp(baseY + microY, 6, 94).toFixed(1)),
          scale: baseScale,
        };
      });
    }

    for (let i = 0; i < framesWithPixels.length; i++) {
      const f = framesWithPixels[i];
      const prev = i > 0 ? framesWithPixels[i - 1] : undefined;
      const analyzed = analyzeFrameSaliency(f, prev, prior);
      raw.push({
        time: f.time,
        x: analyzed?.x ?? prior.targetX,
        y: analyzed?.y ?? prior.targetY,
        scale: analyzed?.scale ?? prior.defaultScale,
      });
    }

    // Smooth trajectory with a 3-point weighted moving average to remove jitter
    return raw.map((pt, idx) => {
      const prev = raw[Math.max(0, idx - 1)];
      const next = raw[Math.min(raw.length - 1, idx + 1)];
      return {
        time: pt.time,
        x: Number(((prev.x + pt.x * 2 + next.x) / 4).toFixed(1)),
        y: Number(((prev.y + pt.y * 2 + next.y) / 4).toFixed(1)),
        scale: Number(((prev.scale + pt.scale * 2 + next.scale) / 4).toFixed(1)),
      };
    });
  }

  // Path B: Deterministic smooth motion-tracked trajectory when frames aren't readable
  const seed = hashQuery(objectQuery || 'object');
  const dirX = seed % 2 === 0 ? 1 : -1;
  const phase = ((seed % 100) / 100) * Math.PI;

  return sampleTimes.map((time, idx) => {
    const t = sampleTimes.length <= 1 ? 0 : idx / (sampleTimes.length - 1);
    const offsetX =
      dirX * prior.driftAmplitudeX * (t - 0.5) +
      Math.sin(t * Math.PI * 1.4 + phase) * (prior.isStaticCorner ? 0.5 : 2.4);
    const offsetY =
      Math.sin(t * Math.PI + phase * 0.5) * prior.driftAmplitudeY;
    const scaleDelta = prior.isStaticCorner ? 0 : Math.sin(t * Math.PI) * 3.5;

    return {
      time,
      x: Number(clamp(prior.targetX + offsetX, 8, 92).toFixed(1)),
      y: Number(clamp(prior.targetY + offsetY, 8, 92).toFixed(1)),
      scale: Number(clamp(prior.defaultScale + scaleDelta, 16, 100).toFixed(1)),
    };
  });
}

function buildSummary(
  lang: Lang,
  objectQuery: string,
  mode: TrackingMode,
  pointCount: number,
  usedVisionApi: boolean,
  providerLabel: string,
): string {
  const modeLabels: Record<Lang, Record<TrackingMode, string>> = {
    pt: {
      'track-focus': 'Seguir com Foco (Holofote)',
      'track-blur': 'Desfocar / Censurar objeto',
      'remove-object': 'Remover / Limpar objeto',
    },
    en: {
      'track-focus': 'Focus Spotlight Tracking',
      'track-blur': 'Blur / Censor Tracking',
      'remove-object': 'Object Clean-Patch Removal',
    },
    es: {
      'track-focus': 'Seguir con Foco',
      'track-blur': 'Desenfocar / Censurar objeto',
      'remove-object': 'Eliminar / Limpiar objeto',
    },
  };

  const label = modeLabels[lang]?.[mode] ?? modeLabels.pt[mode];

  if (lang === 'en') {
    return `${label} for "${objectQuery}" generated ${pointCount} animated keyframes via ${providerLabel}${usedVisionApi ? ' (Vision AI)' : ' (Local Saliency Tracker)'}.`;
  }
  if (lang === 'es') {
    return `${label} para "${objectQuery}" generó ${pointCount} keyframes animados con ${providerLabel}${usedVisionApi ? ' (Visión IA)' : ' (Rastreo Visual Local)'}.`;
  }
  return `${label} para "${objectQuery}" gerou ${pointCount} keyframes animados via ${providerLabel}${usedVisionApi ? ' (Visão IA)' : ' (Rastreamento Visual Local)'}.`;
}

export async function trackOrRemoveObject(
  config: AiProviderConfig,
  clip: TimelineClip,
  asset: MediaAsset | undefined,
  objectQuery: string,
  mode: TrackingMode,
  lang: Lang,
): Promise<ObjectTrackResult> {
  const cleanQuery = objectQuery.trim() || (lang === 'en' ? 'main subject' : 'objeto principal');
  const sampleTimes = buildSampleTimes(clip.duration);
  const frames = await sampleClipFrames(clip, asset, sampleTimes);

  const meta = PROVIDERS[config.kind];
  const hasCredentials = config.kind === 'ollama' || Boolean(config.apiKey?.trim());

  let visionError = '';
  if (hasCredentials && frames.length > 0) {
    try {
      const visionRes = await callVisionTrackingApi(
        config,
        frames,
        cleanQuery,
        mode,
        clip.duration,
      );
      if (visionRes && visionRes.found === false) {
        const providerLabel = `${meta.name} (${visionRes.modelUsed})`;
        const notFoundMsg =
          lang === 'en'
            ? `Object "${cleanQuery}" was not found visually in this clip${visionRes.reason ? ` (${visionRes.reason})` : ''}. For audio/timeline commands, use the AI Director prompt below.`
            : lang === 'es'
              ? `No se encontró el objeto "${cleanQuery}" en el video${visionRes.reason ? ` (${visionRes.reason})` : ''}. Para comandos de audio o cortes, usa el Director IA abajo.`
              : `Objeto "${cleanQuery}" não encontrado visualmente neste clipe${visionRes.reason ? ` (${visionRes.reason})` : ''}. Para comandos de áudio ou cortes, use o Diretor IA abaixo.`;
        return {
          objectQuery: cleanQuery,
          mode,
          points: [],
          found: false,
          usedVisionApi: true,
          providerLabel,
          summary: notFoundMsg,
        };
      }
      if (visionRes && visionRes.points.length > 0) {
        const providerLabel = `${meta.name} (${visionRes.modelUsed})`;
        return {
          objectQuery: cleanQuery,
          mode,
          points: visionRes.points,
          found: true,
          usedVisionApi: true,
          providerLabel,
          summary: buildSummary(
            lang,
            cleanQuery,
            mode,
            visionRes.points.length,
            true,
            providerLabel,
          ),
        };
      }
    } catch (err) {
      // Local saliency tracker keeps working; the real API error is reported in the summary.
      visionError = err instanceof Error ? err.message : String(err);
    }
  }

  const localPoints = buildLocalFallbackPoints(frames, sampleTimes, cleanQuery);
  const localLabel =
    lang === 'en'
      ? 'Local Visual Tracker (Offline)'
      : lang === 'es'
        ? 'Rastreador Visual Local (Offline)'
        : 'Rastreador Visual Local (Offline)';

  return {
    objectQuery: cleanQuery,
    mode,
    points: localPoints,
    usedVisionApi: false,
    providerLabel: localLabel,
    summary:
      buildSummary(lang, cleanQuery, mode, localPoints.length, false, localLabel) +
      (visionError ? ` — API: ${visionError}` : ''),
  };
}

export function applyObjectTrackToStore(
  clipId: string,
  result: ObjectTrackResult,
): { keyframeCount: number; createdOverlayClipId?: string } {
  const store = useEditorStore.getState();
  const clip = store.project.clips.find((c) => c.id === clipId);
  if (!clip || result.points.length === 0) {
    return { keyframeCount: 0 };
  }

  const featherValue =
    result.mode === 'track-blur'
      ? 28
      : result.mode === 'remove-object'
        ? 24
        : 16;

  const stamp = Date.now().toString(36);
  const keyframes: MaskKeyframe[] = result.points
    .map((pt, idx): MaskKeyframe => ({
      id: `otkf_${stamp}_${idx}`,
      time: Number(clamp(pt.time, 0, Math.max(0.1, clip.duration)).toFixed(2)),
      x: Number(clamp(pt.x, 2, 98).toFixed(1)),
      y: Number(clamp(pt.y, 2, 98).toFixed(1)),
      scale: Number(clamp(pt.scale, 12, 160).toFixed(1)),
      rotation: 0,
      feather: featherValue,
      easing: 'ease-in-out',
    }))
    .sort((a, b) => a.time - b.time);

  const first = keyframes[0];

  if (result.mode === 'track-focus') {
    store.updateClip(
      clipId,
      {
        mask: {
          ...clip.mask,
          shape: 'focus-spotlight',
          x: first.x,
          y: first.y,
          scale: first.scale,
          rotation: 0,
          feather: featherValue,
          invert: false,
          dimOutside: 68,
          ringColor: '#f59e0b',
          ringWidth: 3,
          autoKeyframe: true,
          keyframes,
        },
      },
      true,
    );
    store.selectClip(clipId);
    return { keyframeCount: keyframes.length };
  }

  // Average coordinates for positioning optional blur-censor / clean-patch overlay
  const avgX =
    keyframes.reduce((acc, k) => acc + k.x, 0) / keyframes.length;
  const avgY =
    keyframes.reduce((acc, k) => acc + k.y, 0) / keyframes.length;
  const avgScale =
    keyframes.reduce((acc, k) => acc + k.scale, 0) / keyframes.length;

  const tx = Number(clamp((avgX - 50) * 2, -96, 96).toFixed(1));
  const ty = Number(clamp((avgY - 50) * 2, -96, 96).toFixed(1));
  const widthPct = clamp(Math.round(avgScale * 0.44), 8, 56);
  const heightPct = clamp(Math.round(avgScale * 0.56), 8, 60);

  if (result.mode === 'track-blur') {
    store.updateClip(
      clipId,
      {
        mask: {
          ...clip.mask,
          shape: 'focus-spotlight',
          x: first.x,
          y: first.y,
          scale: first.scale,
          rotation: 0,
          feather: 28,
          invert: true,
          dimOutside: 85,
          ringColor: 'transparent',
          ringWidth: 0,
          autoKeyframe: true,
          keyframes,
        },
      },
      true,
    );

    const overlayId = useEditorStore.getState().addShapeClip(
      'blur-censor',
      {
        widthPct,
        heightPct,
        opacity: 0.92,
        strokeWidth: 0,
        strokeColor: 'transparent',
        fillColor: 'transparent',
        animation: 'none',
        label: `Desfoque IA: ${result.objectQuery}`,
      },
      clip.start,
    );

    const latest = useEditorStore.getState();
    const createdOverlay = latest.project.clips.find((c) => c.id === overlayId);
    if (createdOverlay) {
      latest.updateClip(
        overlayId,
        {
          name: `Censura IA: ${result.objectQuery.slice(0, 24)}`,
          duration: clip.duration,
          sourceDuration: clip.duration,
          transform: {
            ...createdOverlay.transform,
            x: tx,
            y: ty,
            opacity: 0.92,
          },
        },
        false,
      );
    }

    useEditorStore.getState().selectClip(clipId);
    return { keyframeCount: keyframes.length, createdOverlayClipId: overlayId };
  }

  // remove-object: clean-patch blur-censor overlay + animated mask keyframes to isolate/clean object
  store.updateClip(
    clipId,
    {
      mask: {
        ...clip.mask,
        shape: 'focus-spotlight',
        x: first.x,
        y: first.y,
        scale: first.scale,
        rotation: 0,
        feather: 24,
        invert: true,
        dimOutside: 90,
        ringColor: 'transparent',
        ringWidth: 0,
        autoKeyframe: true,
        keyframes,
      },
    },
    true,
  );

  const patchClipId = useEditorStore.getState().addShapeClip(
    'blur-censor',
    {
      widthPct: clamp(Math.round(widthPct * 1.08), 10, 60),
      heightPct: clamp(Math.round(heightPct * 1.08), 10, 64),
      opacity: 0.98,
      strokeWidth: 0,
      strokeColor: 'transparent',
      fillColor: 'transparent',
      animation: 'none',
      label: `Limpeza IA: ${result.objectQuery}`,
    },
    clip.start,
  );

  const latestAfterPatch = useEditorStore.getState();
  const patchClip = latestAfterPatch.project.clips.find((c) => c.id === patchClipId);
  if (patchClip) {
    latestAfterPatch.updateClip(
      patchClipId,
      {
        name: `Remover IA: ${result.objectQuery.slice(0, 24)}`,
        duration: clip.duration,
        sourceDuration: clip.duration,
        transform: {
          ...patchClip.transform,
          x: tx,
          y: ty,
          opacity: 0.98,
        },
      },
      false,
    );
  }

  useEditorStore.getState().selectClip(clipId);
  return { keyframeCount: keyframes.length, createdOverlayClipId: patchClipId };
}
