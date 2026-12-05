import type {
  AiModelInfo,
  AiProviderConfig,
  AiProviderId,
  Lang,
} from '../types/editor';

export interface AiProviderMeta {
  id: AiProviderId;
  name: string;
  baseUrl: string;
  keyUrl: string;
  needsKey: boolean;
  keyHint: string;
  supportsAudioTranscription: boolean;
  defaultModel: string;
}

export interface TestProviderResult {
  ok: boolean;
  models: AiModelInfo[];
  selectedModel: string;
  bestCostBenefit: string;
  latencyMs: number;
  error?: string;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export const PROVIDERS: Record<AiProviderId, AiProviderMeta> = {
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    needsKey: true,
    keyHint: 'sk-ant-api03-...',
    supportsAudioTranscription: false,
    defaultModel: 'claude-sonnet-4-20250514',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    needsKey: true,
    keyHint: 'sk-proj-...',
    supportsAudioTranscription: true,
    defaultModel: 'gpt-4o-mini',
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyUrl: 'https://aistudio.google.com/apikey',
    needsKey: true,
    keyHint: 'AIzaSy...',
    supportsAudioTranscription: true,
    defaultModel: 'gemini-2.5-flash',
  },
  groq: {
    id: 'groq',
    name: 'Groq Cloud',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    needsKey: true,
    keyHint: 'gsk_...',
    supportsAudioTranscription: true,
    defaultModel: 'llama-3.3-70b-versatile',
  },
  mistral: {
    id: 'mistral',
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys',
    needsKey: true,
    keyHint: 'mistral-api-key',
    supportsAudioTranscription: false,
    defaultModel: 'mistral-small-latest',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    needsKey: true,
    keyHint: 'sk-...',
    supportsAudioTranscription: false,
    defaultModel: 'deepseek-chat',
  },
  xai: {
    id: 'xai',
    name: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    keyUrl: 'https://console.x.ai/',
    needsKey: true,
    keyHint: 'xai-...',
    supportsAudioTranscription: false,
    defaultModel: 'grok-3-mini',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    needsKey: true,
    keyHint: 'sk-or-v1-...',
    supportsAudioTranscription: false,
    defaultModel: 'google/gemini-2.5-flash',
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (Local)',
    baseUrl: 'http://127.0.0.1:11434',
    keyUrl: 'https://ollama.com/download',
    needsKey: false,
    keyHint: 'local (no key needed)',
    supportsAudioTranscription: false,
    defaultModel: 'llama3.2',
  },
  custom: {
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    baseUrl: 'http://127.0.0.1:1234/v1',
    keyUrl: '',
    needsKey: false,
    keyHint: 'Optional Bearer token',
    supportsAudioTranscription: false,
    defaultModel: 'default',
  },
};

const clamp = (val: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, val));

function trimTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/**
 * Automatically detects the AI provider from an API key prefix.
 */
export function detectProviderFromKey(key: string): AiProviderId | null {
  const trimmed = (key || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('sk-ant-')) return 'anthropic';
  if (trimmed.startsWith('AIza')) return 'gemini';
  if (trimmed.startsWith('gsk_')) return 'groq';
  if (trimmed.startsWith('sk-or-')) return 'openrouter';
  if (trimmed.startsWith('xai-')) return 'xai';
  if (
    trimmed.startsWith('sk-proj-') ||
    trimmed.startsWith('sk-svcacct-') ||
    trimmed.startsWith('sk-admin-')
  ) {
    return 'openai';
  }
  // Plain "sk-..." is ambiguous (OpenAI legacy keys and DeepSeek keys share it):
  // the caller keeps the provider the user already chose.
  return null;
}

/**
 * Uses Tauri's HTTP plugin inside Tauri runtimes (bypassing browser CORS),
 * falling back seamlessly to standard `fetch` in browsers and test environments.
 */
export async function universalFetch(
  input: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<Response> {
  const timeoutMs = init?.timeoutMs ?? 90000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const mergedInit: RequestInit = {
    ...init,
    signal: init?.signal ?? controller.signal,
  };

  try {
    const isTauri =
      typeof window !== 'undefined' &&
      ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);

    if (isTauri) {
      let mod: typeof import('@tauri-apps/plugin-http') | null = null;
      try {
        mod = await import('@tauri-apps/plugin-http');
      } catch {
        mod = null;
      }
      if (mod && typeof mod.fetch === 'function') {
        // Errors from the native HTTP client (DNS, TLS, timeout) are real failures:
        // never fall back to the CORS-restricted browser fetch, which would hide them.
        return await mod.fetch(input, mergedInit);
      }
    }

    return await fetch(input, mergedInit);
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(`Tempo limite excedido (${Math.round(timeoutMs / 1000)}s) ao contactar ${safeHost(input)}.`);
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Falha de rede ao contactar ${safeHost(input)}: ${msg}`);
  } finally {
    clearTimeout(timer);
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'o provedor';
  }
}

/** Gemini 2.5+/3 "thinking" models spend output tokens on reasoning: keep it small for editor tasks. */
export function geminiGenerationConfig(
  model: string,
  maxTokens: number,
  temperature = 0.35
): Record<string, unknown> {
  const lower = model.toLowerCase();
  const cfg: Record<string, unknown> = { maxOutputTokens: maxTokens, temperature };
  if (/gemini-(2\.5|3)/.test(lower)) {
    cfg.maxOutputTokens = Math.max(maxTokens, 4096);
    // Flash/Lite can disable thinking; Pro requires a minimum budget.
    cfg.thinkingConfig = { thinkingBudget: /pro/.test(lower) ? 512 : 0 };
  }
  return cfg;
}

/** True for OpenAI reasoning families that use max_completion_tokens and reject temperature. */
export function isOpenAiReasoningModel(model: string): boolean {
  return /^(o1|o3|o4|gpt-5)/i.test(model.replace(/^openai\//i, ''));
}

/* -------------------------------------------------------------------------- */
/* Model Filtering, Scoring & Cost-Benefit Ranking                            */
/* -------------------------------------------------------------------------- */

const NON_CHAT_PATTERNS = [
  /embed/i,
  /whisper/i,
  /\btts\b/i,
  /dall-e/i,
  /imagen/i,
  /veo/i,
  /moderation/i,
  /transcribe/i,
  /realtime/i,
  /audio-preview/i,
  /sora/i,
  /babbage/i,
  /davinci/i,
  /curie/i,
  /ada(?!pt)/i,
  /rerank/i,
  /guard/i,
  /aqa/i,
  /bisheng/i,
  /text-search/i,
  /text-similarity/i,
  /code-search/i,
  /computer-use/i,
  /image-gen/i,
  /flux/i,
  /stable-diffusion/i,
];

function isChatCapableModel(id: string): boolean {
  if (!id || id.length < 2) return false;
  return !NON_CHAT_PATTERNS.some((re) => re.test(id));
}

function formatModelDisplayName(id: string): string {
  const stripped = id.replace(/^models\//, '');
  const parts = stripped.split('/');
  const leaf = parts[parts.length - 1];
  return leaf
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function estimateModelMetrics(
  kind: AiProviderId,
  rawId: string
): Omit<AiModelInfo, 'isBestCostBenefit' | 'isBestQuality'> {
  const id = rawId.replace(/^models\//, '');
  const lower = id.toLowerCase();

  let quality = 68;
  let cost = 70; // higher = cheaper
  let tier: AiModelInfo['tier'] = kind === 'ollama' ? 'local' : 'balanced';

  // Vision & Audio capability heuristics
  const supportsVision =
    /(gpt-4o|gpt-4\.1|gpt-5|claude-3|claude-4|claude-sonnet|claude-opus|claude-haiku|gemini|pixtral|llama-4|llava|vision|grok-2-vision|grok-3|qwen.*vl)/i.test(
      lower
    );
  const supportsAudio = /(gemini-2|gemini-1\.5|gpt-4o-audio)/i.test(lower);

  // Anthropic Claude
  if (lower.includes('claude')) {
    if (lower.includes('opus')) {
      quality = lower.includes('4') ? 98 : 90;
      cost = 25;
      tier = 'flagship';
    } else if (lower.includes('sonnet')) {
      quality = lower.includes('4') ? 95 : lower.includes('3-7') || lower.includes('3.7') ? 93 : 90;
      cost = 66;
      tier = 'balanced';
    } else if (lower.includes('haiku')) {
      quality = lower.includes('4') || lower.includes('3-5') || lower.includes('3.5') ? 82 : 74;
      cost = 92;
      tier = 'fast';
    }
  }
  // OpenAI GPT / o-series
  else if (lower.includes('gpt-5') || lower.includes('o3') || lower.includes('o4')) {
    if (lower.includes('mini') || lower.includes('nano')) {
      quality = lower.includes('nano') ? 82 : 89;
      cost = lower.includes('nano') ? 95 : 86;
      tier = 'fast';
    } else {
      quality = 97;
      cost = 38;
      tier = 'flagship';
    }
  } else if (lower.includes('gpt-4.1') || lower.includes('gpt-4o')) {
    if (lower.includes('mini') || lower.includes('nano')) {
      quality = lower.includes('nano') ? 80 : 87;
      cost = lower.includes('nano') ? 96 : 90;
      tier = 'fast';
    } else {
      quality = lower.includes('4.1') ? 94 : 92;
      cost = 60;
      tier = 'balanced';
    }
  } else if (lower.includes('o1')) {
    quality = lower.includes('mini') ? 86 : 93;
    cost = lower.includes('mini') ? 62 : 28;
    tier = lower.includes('mini') ? 'balanced' : 'flagship';
  } else if (lower.includes('gpt-4')) {
    quality = 84;
    cost = 40;
    tier = 'flagship';
  } else if (lower.includes('gpt-3.5')) {
    quality = 64;
    cost = 92;
    tier = 'fast';
  }
  // Google Gemini
  else if (lower.includes('gemini')) {
    if (lower.includes('2.5-pro') || lower.includes('3-pro') || lower.includes('ultra')) {
      quality = 96;
      cost = 56;
      tier = 'flagship';
    } else if (lower.includes('2.5-flash-lite') || lower.includes('flash-8b') || lower.includes('lite')) {
      quality = 81;
      cost = 97;
      tier = 'fast';
    } else if (lower.includes('2.5-flash') || lower.includes('2.0-flash')) {
      quality = lower.includes('2.5') ? 91 : 86;
      cost = 93;
      tier = 'balanced';
    } else if (lower.includes('1.5-pro')) {
      quality = 87;
      cost = 64;
      tier = 'balanced';
    } else if (lower.includes('flash')) {
      quality = 83;
      cost = 92;
      tier = 'fast';
    } else {
      quality = 80;
      cost = 78;
      tier = 'balanced';
    }
  }
  // DeepSeek
  else if (lower.includes('deepseek')) {
    if (lower.includes('reasoner') || lower.includes('r1')) {
      quality = 93;
      cost = 84;
      tier = 'flagship';
    } else {
      quality = 90;
      cost = 93;
      tier = 'balanced';
    }
  }
  // xAI Grok
  else if (lower.includes('grok')) {
    if (lower.includes('mini') || lower.includes('fast')) {
      quality = 84;
      cost = 88;
      tier = 'fast';
    } else if (lower.includes('3') || lower.includes('4')) {
      quality = 94;
      cost = 54;
      tier = 'flagship';
    } else {
      quality = 86;
      cost = 68;
      tier = 'balanced';
    }
  }
  // Mistral
  else if (lower.includes('mistral') || lower.includes('mixtral') || lower.includes('codestral') || lower.includes('ministral') || lower.includes('pixtral')) {
    if (lower.includes('large')) {
      quality = 90;
      cost = 62;
      tier = 'flagship';
    } else if (lower.includes('medium')) {
      quality = 85;
      cost = 76;
      tier = 'balanced';
    } else if (lower.includes('small') || lower.includes('ministral') || lower.includes('nemo')) {
      quality = 81;
      cost = 91;
      tier = 'fast';
    } else {
      quality = 82;
      cost = 82;
      tier = 'balanced';
    }
  }
  // Llama / Qwen / Gemma (Groq, OpenRouter, Ollama)
  else if (lower.includes('llama')) {
    if (lower.includes('405b') || lower.includes('maverick') || lower.includes('scout')) {
      quality = 90;
      cost = 78;
      tier = 'flagship';
    } else if (lower.includes('70b')) {
      quality = 88;
      cost = 90;
      tier = 'balanced';
    } else if (lower.includes('8b') || lower.includes('3b') || lower.includes('1b')) {
      quality = 75;
      cost = 97;
      tier = 'fast';
    } else {
      quality = 80;
      cost = 90;
      tier = 'balanced';
    }
  } else if (lower.includes('qwen')) {
    if (lower.includes('72b') || lower.includes('max') || lower.includes('qwq') || lower.includes('235b')) {
      quality = 90;
      cost = 86;
      tier = 'balanced';
    } else if (lower.includes('32b')) {
      quality = 86;
      cost = 90;
      tier = 'balanced';
    } else {
      quality = 78;
      cost = 95;
      tier = 'fast';
    }
  } else if (lower.includes('gemma')) {
    quality = lower.includes('27b') ? 83 : 75;
    cost = 95;
    tier = 'fast';
  }

  // Modifiers for OpenRouter `:free` or local Ollama models
  if (kind === 'ollama') {
    cost = 100;
    tier = 'local';
  } else if (lower.endsWith(':free')) {
    cost = 99;
  }

  // Slight penalty for legacy/preview/experimental snapshots when a stable alias exists
  if (/(exp|preview|alpha|beta|deprecated)/i.test(lower)) {
    quality = Math.max(40, quality - 3);
  }

  quality = clamp(Math.round(quality), 10, 100);
  cost = clamp(Math.round(cost), 10, 100);

  // Weighted quality × cost-efficiency score so balanced high-IQ economical models win
  const weightedLinear = quality * 0.62 + cost * 0.38;
  const harmonic = (2 * quality * cost) / Math.max(1, quality + cost);
  const costBenefitScore = clamp(
    Math.round(weightedLinear * 0.65 + harmonic * 0.35),
    1,
    100
  );

  return {
    id,
    name: formatModelDisplayName(id),
    qualityScore: quality,
    costScore: cost,
    costBenefitScore,
    tier,
    supportsVision,
    supportsAudio,
  };
}

/**
 * Filters non-chat models, calculates quality/cost/cost-benefit scores, marks
 * `isBestQuality` and `isBestCostBenefit`, and sorts intelligently.
 */
export function scoreAndRankModels(
  kind: AiProviderId,
  rawIds: string[]
): AiModelInfo[] {
  const seen = new Set<string>();
  const filtered: string[] = [];

  for (const raw of rawIds) {
    const clean = (raw || '').trim().replace(/^models\//, '');
    if (!clean || seen.has(clean)) continue;
    if (!isChatCapableModel(clean)) continue;
    seen.add(clean);
    filtered.push(clean);
  }

  if (filtered.length === 0) return [];

  const models: AiModelInfo[] = filtered.map((id) => ({
    ...estimateModelMetrics(kind, id),
    isBestCostBenefit: false,
    isBestQuality: false,
  }));

  models.sort((a, b) => {
    if (b.costBenefitScore !== a.costBenefitScore) {
      return b.costBenefitScore - a.costBenefitScore;
    }
    if (b.qualityScore !== a.qualityScore) {
      return b.qualityScore - a.qualityScore;
    }
    return a.id.localeCompare(b.id);
  });

  // Mark Best Cost-Benefit
  models[0].isBestCostBenefit = true;

  // Mark Best Quality
  let bestQ = models[0];
  for (const m of models) {
    if (
      m.qualityScore > bestQ.qualityScore ||
      (m.qualityScore === bestQ.qualityScore && m.costBenefitScore > bestQ.costBenefitScore)
    ) {
      bestQ = m;
    }
  }
  bestQ.isBestQuality = true;

  return models;
}

/* -------------------------------------------------------------------------- */
/* Live Model Discovery Across All 10 Providers                               */
/* -------------------------------------------------------------------------- */

async function extractErrorText(resp: Response): Promise<string> {
  const text = await resp.text().catch(() => '');
  if (!text) return `HTTP ${resp.status} ${resp.statusText}`;
  try {
    const parsed = JSON.parse(text) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string') return parsed.error;
    if (parsed.error?.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
  } catch {
    // raw text
  }
  return text.slice(0, 240);
}

/**
 * Fetches all live models from the configured provider API and ranks them.
 */
export async function fetchProviderModels(
  config: AiProviderConfig
): Promise<AiModelInfo[]> {
  const meta = PROVIDERS[config.kind];
  const baseUrl = trimTrailingSlash(config.baseUrl || meta.baseUrl);
  const apiKey = (config.apiKey || '').trim();

  if (meta.needsKey && !apiKey) {
    throw new Error(`API key is required for ${meta.name}.`);
  }

  let rawIds: string[] = [];

  if (config.kind === 'anthropic') {
    const resp = await universalFetch(`${baseUrl}/models?limit=100`, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    });
    if (!resp.ok) throw new Error(await extractErrorText(resp));
    const json = (await resp.json()) as { data?: Array<{ id?: string }> };
    rawIds = (json.data ?? []).map((m) => m.id ?? '').filter(Boolean);
  } else if (config.kind === 'gemini') {
    const resp = await universalFetch(
      `${baseUrl}/models?key=${encodeURIComponent(apiKey)}&pageSize=100`,
      { method: 'GET' }
    );
    if (!resp.ok) throw new Error(await extractErrorText(resp));
    const json = (await resp.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    rawIds = (json.models ?? [])
      .filter(
        (m) =>
          !m.supportedGenerationMethods ||
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => (m.name ?? '').replace(/^models\//, ''))
      .filter(Boolean);
  } else if (config.kind === 'ollama') {
    const resp = await universalFetch(`${baseUrl}/api/tags`, { method: 'GET' });
    if (!resp.ok) throw new Error(await extractErrorText(resp));
    const json = (await resp.json()) as {
      models?: Array<{ name?: string; model?: string }>;
    };
    rawIds = (json.models ?? [])
      .map((m) => m.name || m.model || '')
      .filter(Boolean);
  } else {
    // OpenAI, Groq, Mistral, DeepSeek, xAI, OpenRouter, Custom OpenAI-compatible
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (config.kind === 'openrouter') {
      headers['HTTP-Referer'] = 'https://gcp-video-editor.app';
      headers['X-Title'] = 'GCP-Video Editor';
    }
    const resp = await universalFetch(`${baseUrl}/models`, {
      method: 'GET',
      headers,
    });
    if (!resp.ok) throw new Error(await extractErrorText(resp));
    const json = (await resp.json()) as {
      data?: Array<{ id?: string }>;
      models?: Array<{ id?: string; name?: string }>;
    };
    if (Array.isArray(json.data)) {
      rawIds = json.data.map((m) => m.id ?? '').filter(Boolean);
    } else if (Array.isArray(json.models)) {
      rawIds = json.models.map((m) => m.id || m.name || '').filter(Boolean);
    }
  }

  return scoreAndRankModels(config.kind, rawIds);
}

/* -------------------------------------------------------------------------- */
/* Unified Chat Completion Across All 10 Providers                            */
/* -------------------------------------------------------------------------- */

async function callProviderChatRaw(
  config: AiProviderConfig,
  modelId: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 2048
): Promise<string> {
  const meta = PROVIDERS[config.kind];
  const baseUrl = trimTrailingSlash(config.baseUrl || meta.baseUrl);
  const apiKey = (config.apiKey || '').trim();
  const model = (modelId || config.selectedModel || meta.defaultModel).trim();

  if (meta.needsKey && !apiKey) {
    throw new Error(`API key is required for ${meta.name}.`);
  }

  if (config.kind === 'anthropic') {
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
        max_tokens: maxTokens,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!resp.ok) throw new Error(await extractErrorText(resp));
    const json = (await resp.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    return (json.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('\n')
      .trim();
  }

  if (config.kind === 'gemini') {
    const cleanModel = model.replace(/^models\//, '');
    const url = `${baseUrl}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await universalFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        system_instruction: systemPrompt
          ? { parts: [{ text: systemPrompt }] }
          : undefined,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: geminiGenerationConfig(cleanModel, maxTokens),
      }),
    });
    if (!resp.ok) throw new Error(await extractErrorText(resp));
    const json = (await resp.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        finishReason?: string;
      }>;
      promptFeedback?: { blockReason?: string };
    };
    if (json.promptFeedback?.blockReason) {
      throw new Error(`Gemini bloqueou a solicitação (${json.promptFeedback.blockReason}).`);
    }
    const parts = json.candidates?.[0]?.content?.parts ?? [];
    return parts
      .filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('\n')
      .trim();
  }

  if (config.kind === 'ollama') {
    const resp = await universalFetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          { role: 'user', content: userPrompt },
        ],
        options: {
          num_predict: maxTokens,
        },
      }),
    });
    if (!resp.ok) throw new Error(await extractErrorText(resp));
    const json = (await resp.json()) as {
      message?: { content?: string };
      response?: string;
    };
    return (json.message?.content ?? json.response ?? '').trim();
  }

  // OpenAI-compatible: openai, groq, mistral, deepseek, xai, openrouter, custom
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (config.kind === 'openrouter') {
    headers['HTTP-Referer'] = 'https://gcp-video-editor.app';
    headers['X-Title'] = 'GCP-Video Editor';
  }

  const isReasoningOSeries = isOpenAiReasoningModel(model);
  const payload: Record<string, unknown> = {
    model,
    messages: [
      ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
      { role: 'user', content: userPrompt },
    ],
  };
  if (isReasoningOSeries) {
    // Reasoning tokens count against the limit: leave room for the visible answer.
    payload.max_completion_tokens = Math.max(maxTokens, 4096);
    if (config.kind === 'openai') payload.reasoning_effort = 'low';
  } else {
    payload.max_tokens = maxTokens;
    payload.temperature = 0.35;
  }

  const resp = await universalFetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await extractErrorText(resp));
  const json = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return (json.choices?.[0]?.message?.content ?? '').trim();
}

/**
 * Unified chat request across all 10 providers.
 */
export async function chatWithAi(
  config: AiProviderConfig,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 6144
): Promise<string> {
  const modelId =
    config.selectedModel ||
    config.models.find((m) => m.isBestCostBenefit)?.id ||
    PROVIDERS[config.kind].defaultModel;
  try {
    const out = await callProviderChatRaw(config, modelId, systemPrompt, userPrompt, maxTokens);
    if (out) return out;
    throw new Error('O modelo respondeu vazio.');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Stale/retired model id (common after provider updates): discover live models and retry once.
    if (!isModelUnavailableError(msg)) throw err;
    const live = await fetchProviderModels(config);
    const fallback = live.find((m) => m.id !== modelId && m.isBestCostBenefit) ??
      live.find((m) => m.id !== modelId);
    if (!fallback) throw err;
    return callProviderChatRaw(config, fallback.id, systemPrompt, userPrompt, maxTokens);
  }
}

export function isModelUnavailableError(message: string): boolean {
  return /(model|modelo).*(not.?found|does not exist|deprecated|retired|decommission|not supported|no longer|unavailable|invalid)|not.?found.*model|404|respondeu vazio/i.test(
    message
  );
}

/**
 * Discovers live models, pings the best cost-benefit model (falling back down
 * ranked models if a tier is restricted), and returns verified connectivity info.
 */
export async function testAndSelectBestModel(
  config: AiProviderConfig
): Promise<TestProviderResult> {
  const startedAt = performance.now();
  try {
    const models = await fetchProviderModels(config);
    if (models.length === 0) {
      return {
        ok: false,
        models: [],
        selectedModel: config.selectedModel || PROVIDERS[config.kind].defaultModel,
        bestCostBenefit: '',
        latencyMs: Math.round(performance.now() - startedAt),
        error: 'No compatible chat models were returned by this provider.',
      };
    }

    const bestModel = models.find((m) => m.isBestCostBenefit) ?? models[0];
    const candidateIds: string[] = [];

    if (!config.autoSelectBest && config.selectedModel) {
      const exists = models.find((m) => m.id === config.selectedModel);
      if (exists) candidateIds.push(exists.id);
    }
    if (!candidateIds.includes(bestModel.id)) {
      candidateIds.push(bestModel.id);
    }
    for (const m of models) {
      if (candidateIds.length >= 4) break;
      if (!candidateIds.includes(m.id)) {
        candidateIds.push(m.id);
      }
    }

    let lastError = '';
    for (const candidateId of candidateIds) {
      try {
        await callProviderChatRaw(
          config,
          candidateId,
          'You are a connectivity check.',
          'Reply with OK.',
          64
        );
        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        const verifiedModels = models.map((m) =>
          m.id === candidateId ? { ...m, verified: true } : m
        );
        return {
          ok: true,
          models: verifiedModels,
          selectedModel: candidateId,
          bestCostBenefit: bestModel.id,
          latencyMs,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    return {
      ok: false,
      models,
      selectedModel: bestModel.id,
      bestCostBenefit: bestModel.id,
      latencyMs: Math.round(performance.now() - startedAt),
      error: lastError || 'Model verification ping failed.',
    };
  } catch (err) {
    return {
      ok: false,
      models: config.models ?? [],
      selectedModel: config.selectedModel || PROVIDERS[config.kind].defaultModel,
      bestCostBenefit: '',
      latencyMs: Math.round(performance.now() - startedAt),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Audio Transcription (OpenAI Whisper, Groq Whisper, Gemini Multimodal)      */
/* -------------------------------------------------------------------------- */

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read audio blob.'));
    reader.readAsDataURL(blob);
  });
}

function splitPlainTranscriptIntoSegments(
  text: string,
  totalDurationEstimate = 12
): TranscriptSegment[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return [];
  const step = Math.max(2, totalDurationEstimate / sentences.length);
  return sentences.map((sentence, idx) => ({
    start: Number((idx * step).toFixed(2)),
    end: Number(((idx + 1) * step).toFixed(2)),
    text: sentence,
  }));
}

function getUnsupportedAudioFallbackMessage(
  providerName: string,
  lang: Lang
): string {
  if (lang === 'pt') {
    return `[${providerName}] não suporta envio direto de áudio para transcrição. Use OpenAI (Whisper), Groq (Whisper) ou Google Gemini para legendar áudio automaticamente.`;
  }
  if (lang === 'es') {
    return `[${providerName}] no admite carga directa de audio para transcripción. Usa OpenAI (Whisper), Groq (Whisper) o Google Gemini para subtítulos automáticos.`;
  }
  return `[${providerName}] does not support direct audio upload for transcription. Switch to OpenAI (Whisper), Groq (Whisper), or Google Gemini for automatic speech subtitles.`;
}

/**
 * Transcribes an audio Blob into timestamped subtitle segments using OpenAI Whisper,
 * Groq Whisper, or Gemini Multimodal, with a clear localized fallback if unsupported.
 */
export async function transcribeAudioWithAi(
  config: AiProviderConfig,
  audioBlob: Blob,
  lang: Lang
): Promise<TranscriptSegment[]> {
  const meta = PROVIDERS[config.kind];
  const baseUrl = trimTrailingSlash(config.baseUrl || meta.baseUrl);
  const apiKey = (config.apiKey || '').trim();

  if (!meta.supportsAudioTranscription) {
    return [
      {
        start: 0,
        end: 4.5,
        text: getUnsupportedAudioFallbackMessage(meta.name, lang),
      },
    ];
  }

  if (meta.needsKey && !apiKey) {
    throw new Error(`API key is required for ${meta.name} transcription.`);
  }

  if (config.kind === 'openai' || config.kind === 'groq') {
    const ext = audioBlob.type.includes('mp4')
      ? 'm4a'
      : audioBlob.type.includes('wav')
        ? 'wav'
        : audioBlob.type.includes('ogg')
          ? 'ogg'
          : 'webm';
    const form = new FormData();
    form.append('file', audioBlob, `audio.${ext}`);
    form.append(
      'model',
      config.kind === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1'
    );
    form.append('response_format', 'verbose_json');
    form.append('language', lang);

    const resp = await universalFetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      timeoutMs: 60000,
    });
    if (!resp.ok) throw new Error(await extractErrorText(resp));

    const json = (await resp.json()) as {
      text?: string;
      duration?: number;
      segments?: Array<{ start?: number; end?: number; text?: string }>;
    };

    if (Array.isArray(json.segments) && json.segments.length > 0) {
      return json.segments
        .map((s) => ({
          start: Number((s.start ?? 0).toFixed(2)),
          end: Number((s.end ?? (s.start ?? 0) + 2.5).toFixed(2)),
          text: (s.text ?? '').trim(),
        }))
        .filter((s) => s.text.length > 0);
    }

    if (json.text) {
      return splitPlainTranscriptIntoSegments(json.text, json.duration || 10);
    }
    return [];
  }

  // Gemini Multimodal Audio Transcription
  if (config.kind === 'gemini') {
    const base64Audio = await blobToBase64(audioBlob);
    const mimeType = audioBlob.type || 'audio/webm';
    const model = (config.selectedModel || 'gemini-2.5-flash').replace(
      /^models\//,
      ''
    );
    const langLabel =
      lang === 'pt' ? 'Portuguese' : lang === 'es' ? 'Spanish' : 'English';

    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await universalFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Audio,
                },
              },
              {
                text: `Transcribe this audio accurately in ${langLabel}. Return ONLY a valid JSON array of objects with numeric "start" (seconds), numeric "end" (seconds), and string "text" fields. Keep each subtitle segment concise (1-2 lines).`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
        },
      }),
      timeoutMs: 60000,
    });
    if (!resp.ok) throw new Error(await extractErrorText(resp));
    const json = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = (json.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join('\n')
      .trim();

    const jsonMatch = raw.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      try {
        const arr = JSON.parse(jsonMatch[0]) as Array<{
          start?: number;
          end?: number;
          text?: string;
        }>;
        const cleaned = arr
          .map((item, idx) => ({
            start: Number(
              (typeof item.start === 'number' ? item.start : idx * 3).toFixed(2)
            ),
            end: Number(
              (
                typeof item.end === 'number'
                  ? item.end
                  : (typeof item.start === 'number' ? item.start : idx * 3) + 2.8
              ).toFixed(2)
            ),
            text: String(item.text ?? '').trim(),
          }))
          .filter((s) => s.text.length > 0);
        if (cleaned.length > 0) return cleaned;
      } catch {
        // fall through to plain split
      }
    }

    return splitPlainTranscriptIntoSegments(raw, 12);
  }

  return [];
}
