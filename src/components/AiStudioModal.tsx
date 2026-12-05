import React, { useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Layers,
  Loader2,
  Palette,
  Scissors,
  Search,
  BrainCircuit,
  Send,
  Settings2,
  Subtitles,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type { AiModelInfo, AiProviderId } from '../types/editor';
import {
  detectProviderFromKey,
  PROVIDERS,
  testAndSelectBestModel,
} from '../ai/providers';
import {
  generateVideoDescription,
  runAiDirector,
  type AiDirectorMode,
  type AiDirectorResult,
  type AiTimelineAction,
} from '../ai/actions';
import { copyText, openUrl } from '../lib/platform';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore } from '../store/uiStore';
import { useT } from '../i18n';

const PROVIDER_ORDER: AiProviderId[] = [
  'anthropic',
  'openai',
  'gemini',
  'groq',
  'mistral',
  'deepseek',
  'xai',
  'openrouter',
  'ollama',
  'custom',
];

function describeAction(action: AiTimelineAction): { badge: string; detail: string; color: string } {
  switch (action.type) {
    case 'add_text':
      return {
        badge: 'TEXTO',
        detail: `"${action.text.slice(0, 56)}" (${action.start.toFixed(1)}s • ${action.duration.toFixed(1)}s)`,
        color: '#a855f7',
      };
    case 'add_subtitle':
      return {
        badge: 'LEGENDA',
        detail: `"${action.text.slice(0, 56)}" (${action.start.toFixed(1)}s • ${action.duration.toFixed(1)}s)`,
        color: '#f59e0b',
      };
    case 'add_sticker':
      return {
        badge: 'STICKER',
        detail: `${action.emoji} em ${action.start.toFixed(1)}s (${action.duration.toFixed(1)}s)`,
        color: '#ec4899',
      };
    case 'add_icon':
      return {
        badge: 'ÍCONE',
        detail: `${action.iconName} em ${action.start.toFixed(1)}s (${action.duration.toFixed(1)}s)`,
        color: '#38bdf8',
      };
    case 'add_shape':
      return {
        badge: 'FORMA',
        detail: `${action.shape} em ${action.start.toFixed(1)}s (${action.duration.toFixed(1)}s)`,
        color: '#22d3ee',
      };
    case 'add_drawing':
      return {
        badge: 'DESENHO',
        detail: `${action.strokes.length} traço(s) em ${action.start.toFixed(1)}s`,
        color: '#f97316',
      };
    case 'split_clip':
      return {
        badge: 'CORTE',
        detail: `Dividir clipe em ${action.atTime.toFixed(2)}s`,
        color: '#f43f5e',
      };
    case 'trim_clip':
      return {
        badge: 'APARAR',
        detail: `Ajustar clipe (${action.duration ? `${action.duration.toFixed(1)}s` : 'trim'})`,
        color: '#fb7185',
      };
    case 'apply_filter':
      return {
        badge: 'COR',
        detail: `Color grading (${Object.keys(action.color).join(', ') || 'cinema'})`,
        color: '#10b981',
      };
    case 'apply_vfx':
      return {
        badge: 'VFX',
        detail: `Efeito ${action.vfxType} (${action.intensity ?? 55}%)`,
        color: '#818cf8',
      };
    case 'apply_transition':
      return {
        badge: 'TRANSIÇÃO',
        detail: `${action.transitionType} (${action.edge ?? 'in'}, ${(action.duration ?? 0.6).toFixed(2)}s)`,
        color: '#6366f1',
      };
    case 'apply_audio_dsp':
      return {
        badge: 'ÁUDIO DSP',
        detail: `Mixagem de estúdio (${Object.keys(action.audio).join(', ') || 'voz'})`,
        color: '#14b8a6',
      };
    case 'add_marker':
      return {
        badge: 'MARCADOR',
        detail: `${action.time.toFixed(1)}s — ${action.label}`,
        color: '#f5b942',
      };
    case 'set_metadata':
      return {
        badge: 'METADADOS',
        detail: action.title ? `Título: ${action.title}` : 'Descrição, capítulos e hashtags',
        color: '#34d399',
      };
  }
}

export const AiStudioModal: React.FC = () => {
  const { t, lang } = useT();
  const open = useUiStore((s) => s.aiOpen);
  const close = () => useUiStore.getState().openModal('ai', false);

  const project = useEditorStore((s) => s.project);
  const aiConfig = useEditorStore((s) => s.settings.ai);
  const updateAiSettings = useEditorStore((s) => s.updateAiSettings);
  const applyAiActions = useEditorStore((s) => s.applyAiActions);

  const [activeTab, setActiveTab] = useState<'director' | 'config'>('director');
  const [showKey, setShowKey] = useState(false);
  const [detectedProvider, setDetectedProvider] = useState<AiProviderId | null>(null);
  const [testingApi, setTestingApi] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [modelFilter, setModelFilter] = useState('');

  const [prompt, setPrompt] = useState('');
  const [runningMode, setRunningMode] = useState<AiDirectorMode | null>(null);
  const [directorResult, setDirectorResult] = useState<AiDirectorResult | null>(null);
  const [descPlatform, setDescPlatform] = useState<'youtube' | 'instagram' | 'tiktok'>('youtube');
  const [appliedCount, setAppliedCount] = useState<number | null>(null);

  const meta = PROVIDERS[aiConfig.kind];
  const hasCredentials = !meta.needsKey || Boolean(aiConfig.apiKey.trim());

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return aiConfig.models;
    return aiConfig.models.filter(
      (m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q),
    );
  }, [aiConfig.models, modelFilter]);

  if (!open) return null;

  const handleProviderChange = (nextKind: AiProviderId) => {
    const nextMeta = PROVIDERS[nextKind];
    setDetectedProvider(null);
    setLatencyMs(null);
    updateAiSettings({
      kind: nextKind,
      baseUrl: nextMeta.baseUrl,
      selectedModel: nextMeta.defaultModel,
      models: [],
      lastStatus: undefined,
      lastError: undefined,
    });
  };

  const handleApiKeyChange = (value: string) => {
    const detected = detectProviderFromKey(value);
    if (detected) {
      setDetectedProvider(detected);
      const nextMeta = PROVIDERS[detected];
      if (detected !== aiConfig.kind) {
        updateAiSettings({
          kind: detected,
          apiKey: value,
          baseUrl: nextMeta.baseUrl,
          selectedModel: nextMeta.defaultModel,
          lastError: undefined,
        });
        return;
      }
    } else if (!value.trim()) {
      setDetectedProvider(null);
    }
    updateAiSettings({ apiKey: value, lastError: undefined });
  };

  const handleTestApi = async () => {
    setTestingApi(true);
    setLatencyMs(null);
    try {
      const res = await testAndSelectBestModel(aiConfig);
      setLatencyMs(res.latencyMs);
      if (res.ok) {
        updateAiSettings({
          models: res.models,
          selectedModel: res.selectedModel,
          lastTestedAt: Date.now(),
          lastStatus: 'ok',
          lastError: undefined,
        });
        toast(t('ai.connected', { count: res.models.length }), 'ok');
      } else {
        updateAiSettings({
          models: res.models,
          selectedModel: res.selectedModel,
          lastTestedAt: Date.now(),
          lastStatus: 'error',
          lastError: res.error,
        });
        toast(t('ai.failed', { error: res.error || 'Erro desconhecido' }), 'error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      updateAiSettings({
        lastTestedAt: Date.now(),
        lastStatus: 'error',
        lastError: msg,
      });
      toast(t('ai.failed', { error: msg }), 'error');
    } finally {
      setTestingApi(false);
    }
  };

  const handleSelectModel = (model: AiModelInfo) => {
    updateAiSettings({
      selectedModel: model.id,
      autoSelectBest: false,
    });
  };

  const handleRunDirector = async (mode: AiDirectorMode, customPrompt?: string) => {
    setRunningMode(mode);
    setAppliedCount(null);
    try {
      const effectivePrompt = customPrompt !== undefined ? customPrompt : prompt;
      const result = await runAiDirector(aiConfig, project, effectivePrompt, mode, lang);
      // Ensure descriptionPack is always available for video-description mode
      if (mode === 'video-description' && !result.descriptionPack) {
        result.descriptionPack = generateVideoDescription(project, lang);
      }
      setDirectorResult(result);
    } catch (err) {
      toast(
        t('toast.errorGeneric', {
          error: err instanceof Error ? err.message : String(err),
        }),
        'error',
      );
    } finally {
      setRunningMode(null);
    }
  };

  const handleApplyToTimeline = () => {
    if (!directorResult || directorResult.actions.length === 0) return;
    const count = applyAiActions(directorResult.actions);
    setAppliedCount(count);
    toast(t('toast.aiApplied'), 'ok');
  };

  const activeDescriptionText = directorResult?.descriptionPack
    ? descPlatform === 'youtube'
      ? directorResult.descriptionPack.youtubeFormatted
      : descPlatform === 'instagram'
        ? directorResult.descriptionPack.instagramFormatted
        : directorResult.descriptionPack.tiktokFormatted
    : '';

  const quickActions: Array<{
    mode: AiDirectorMode;
    title: string;
    desc: string;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      mode: 'auto-subtitles',
      title: 'Legendas Automáticas',
      desc: 'Gera legendas sincronizadas em estilo karaokê direto na pista de legendas.',
      icon: <Subtitles size={18} />,
      accent: '#f59e0b',
    },
    {
      mode: 'auto-cut',
      title: 'Cortes Automáticos & Ritmo',
      desc: 'Analisa clipes, sugere cortes dinâmicos, transições e marcadores de ritmo.',
      icon: <Scissors size={18} />,
      accent: '#f43f5e',
    },
    {
      mode: 'create-visuals',
      title: 'Criar Visuais (Textos, Desenhos, Stickers & Ícones)',
      desc: 'Cria aberturas, setas animadas, stickers, ícones e desenhos neon na tela.',
      icon: <Layers size={18} />,
      accent: '#38bdf8',
    },
    {
      mode: 'color-audio-fix',
      title: 'Melhorar Cor & Áudio',
      desc: 'Aplica color grading cinematográfico + clareza de voz e redução de ruído.',
      icon: <Palette size={18} />,
      accent: '#10b981',
    },
    {
      mode: 'video-description',
      title: 'Criar Descrição, Títulos, Capítulos & Hashtags',
      desc: 'Gera pacote pronto para copiar no YouTube, Instagram e TikTok com timestamps.',
      icon: <FileText size={18} />,
      accent: '#a855f7',
    },
  ];

  const tierLabel = (tier: AiModelInfo['tier']) => {
    if (tier === 'flagship') return t('ai.tierFlagship');
    if (tier === 'balanced') return t('ai.tierBalanced');
    if (tier === 'fast') return t('ai.tierFast');
    return t('ai.tierLocal');
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        className="modal-card wide"
        style={{ maxWidth: 960 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h2>
              <BrainCircuit size={18} color="var(--gold)" /> {t('ai.title')}
            </h2>
            <span
              className="gpu-chip"
              style={
                hasCredentials && aiConfig.lastStatus === 'ok'
                  ? undefined
                  : {
                      background: 'color-mix(in srgb, var(--gold) 14%, var(--panel))',
                      borderColor: 'color-mix(in srgb, var(--gold) 38%, transparent)',
                      color: 'var(--gold)',
                    }
              }
            >
              <Cpu size={11} />
              {hasCredentials
                ? `${meta.name} • ${aiConfig.selectedModel || meta.defaultModel}`
                : 'Diretor Local Inteligente (Offline)'}
            </span>
          </div>
          <button className="icon-btn" onClick={close} aria-label={t('common.close')}>
            <X size={16} />
          </button>
        </div>

        {/* Studio Sub-tabs */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '10px 18px',
            background: 'var(--panel-2)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div className="segmented">
            <button
              className={activeTab === 'director' ? 'active' : ''}
              onClick={() => setActiveTab('director')}
            >
              <Wand2 size={13} /> Diretor IA (Ações)
            </button>
            <button
              className={activeTab === 'config' ? 'active' : ''}
              onClick={() => setActiveTab('config')}
            >
              <Settings2 size={13} /> Configurar API & Modelos
            </button>
          </div>

          {!hasCredentials && activeTab === 'director' && (
            <button
              className="btn sm ai-glow"
              onClick={() => setActiveTab('config')}
            >
              <KeyRound size={12} /> Conectar API Key
            </button>
          )}
        </div>

        <div
          className="modal-content"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          {activeTab === 'director' ? (
            <>
              {/* Quick Action Cards */}
              <div>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--text-muted)',
                    marginBottom: 8,
                  }}
                >
                  {t('ai.actionsTitle')}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
                    gap: 10,
                  }}
                >
                  {quickActions.map((card) => {
                    const isBusy = runningMode === card.mode;
                    return (
                      <button
                        key={card.mode}
                        disabled={runningMode !== null}
                        onClick={() => void handleRunDirector(card.mode, '')}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'flex-start',
                          gap: 6,
                          padding: 12,
                          borderRadius: 12,
                          background: 'var(--bg-elev)',
                          border: '1px solid var(--border)',
                          textAlign: 'left',
                          transition: 'border-color 0.15s, transform 0.15s',
                          opacity: runningMode !== null && !isBusy ? 0.55 : 1,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            width: '100%',
                          }}
                        >
                          <span
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 9,
                              display: 'grid',
                              placeItems: 'center',
                              background: `color-mix(in srgb, ${card.accent} 18%, var(--panel-2))`,
                              color: card.accent,
                            }}
                          >
                            {isBusy ? (
                              <Loader2
                                size={17}
                                style={{ animation: 'vfxSpinSlow 1s linear infinite' }}
                              />
                            ) : (
                              card.icon
                            )}
                          </span>
                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: 700,
                              color: card.accent,
                            }}
                          >
                            {isBusy ? t('ai.running') : 'Executar →'}
                          </span>
                        </div>
                        <strong style={{ fontSize: 13 }}>{card.title}</strong>
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          {card.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Free-form Interactive Prompt Box */}
              <div className="prop-group">
                <div className="prop-group-title">
                  <span>Comando Livre para o Diretor IA</span>
                  <span style={{ fontWeight: 500, textTransform: 'none' }}>
                    Ctrl+Enter para executar
                  </span>
                </div>
                <textarea
                  className="textarea"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && prompt.trim()) {
                      e.preventDefault();
                      void handleRunDirector('free-prompt', prompt);
                    }
                  }}
                  placeholder="Peça qualquer edição: ex. 'Crie uma abertura cinematográfica com título dourado, seta animada e filtro cinema'"
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <small style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                    {hasCredentials
                      ? `Usando ${meta.name} (${aiConfig.selectedModel || meta.defaultModel})`
                      : 'Sem chave configurada: o Diretor Local inteligente executará ações instantaneamente offline.'}
                  </small>
                  <button
                    className="btn primary"
                    disabled={runningMode !== null || !prompt.trim()}
                    onClick={() => void handleRunDirector('free-prompt', prompt)}
                  >
                    {runningMode === 'free-prompt' ? (
                      <>
                        <Loader2
                          size={14}
                          style={{ animation: 'vfxSpinSlow 1s linear infinite' }}
                        />{' '}
                        {t('ai.running')}
                      </>
                    ) : (
                      <>
                        <Send size={14} /> {t('ai.runAction')}
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Structured Preview of AI Result */}
              {directorResult && (
                <div
                  className="prop-group"
                  style={{
                    borderColor: 'color-mix(in srgb, var(--accent) 45%, var(--border))',
                    gap: 12,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <BrainCircuit size={15} color="var(--gold)" />
                      <strong>{t('ai.result')}</strong>
                      {directorResult.usedLocalFallback && (
                        <span
                          style={{
                            fontSize: 10.5,
                            padding: '2px 7px',
                            borderRadius: 99,
                            background: 'var(--panel-2)',
                            color: 'var(--text-muted)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          Diretor Local
                        </span>
                      )}
                    </div>
                    <button
                      className="btn sm"
                      onClick={() => {
                        setDirectorResult(null);
                        setAppliedCount(null);
                      }}
                    >
                      {t('ai.clearResult')}
                    </button>
                  </div>

                  <p style={{ margin: 0, fontSize: 13 }}>{directorResult.summary}</p>

                  {/* Generated Video Description Pack */}
                  {directorResult.descriptionPack && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        padding: 12,
                        borderRadius: 10,
                        background: 'var(--bg)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div className="segmented">
                          <button
                            className={descPlatform === 'youtube' ? 'active' : ''}
                            onClick={() => setDescPlatform('youtube')}
                          >
                            YouTube
                          </button>
                          <button
                            className={descPlatform === 'instagram' ? 'active' : ''}
                            onClick={() => setDescPlatform('instagram')}
                          >
                            Instagram
                          </button>
                          <button
                            className={descPlatform === 'tiktok' ? 'active' : ''}
                            onClick={() => setDescPlatform('tiktok')}
                          >
                            TikTok
                          </button>
                        </div>

                        <button
                          className="btn sm primary"
                          onClick={async () => {
                            await copyText(activeDescriptionText);
                            toast(t('toast.copied'), 'ok');
                          }}
                        >
                          <Copy size={13} /> {t('ai.copyResult')}
                        </button>
                      </div>

                      <textarea
                        className="textarea"
                        rows={7}
                        readOnly
                        value={activeDescriptionText}
                        style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11.5 }}
                      />

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {directorResult.descriptionPack.hashtags.map((tag) => (
                          <span
                            key={tag}
                            style={{
                              fontSize: 11,
                              padding: '2px 8px',
                              borderRadius: 99,
                              background: 'color-mix(in srgb, var(--accent) 14%, var(--panel))',
                              color: 'var(--accent)',
                            }}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Executable Timeline Actions List */}
                  {directorResult.actions.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: 'var(--text-muted)',
                        }}
                      >
                        Ações prontas para a Linha do Tempo ({directorResult.actions.length})
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 5,
                          maxHeight: 200,
                          overflowY: 'auto',
                        }}
                      >
                        {directorResult.actions.map((act, idx) => {
                          const info = describeAction(act);
                          return (
                            <div
                              key={`${act.type}_${idx}`}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                padding: '6px 9px',
                                borderRadius: 8,
                                background: 'var(--panel)',
                                border: '1px solid var(--border)',
                                fontSize: 12,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 800,
                                  padding: '2px 7px',
                                  borderRadius: 6,
                                  background: `color-mix(in srgb, ${info.color} 20%, var(--bg))`,
                                  color: info.color,
                                  flexShrink: 0,
                                }}
                              >
                                {info.badge}
                              </span>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {info.detail}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'flex-end',
                          gap: 10,
                          marginTop: 4,
                        }}
                      >
                        {appliedCount !== null && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              color: 'var(--ok)',
                              fontSize: 12,
                              fontWeight: 700,
                            }}
                          >
                            <CheckCircle2 size={14} /> {appliedCount} ação(ões) aplicada(s)!
                          </span>
                        )}
                        <button
                          className="btn primary"
                          onClick={handleApplyToTimeline}
                        >
                          <Check size={15} /> Aplicar na Linha do Tempo
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            /* TAB 2: Configurar API & Modelos */
            <>
              <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12.5 }}>
                {t('ai.subtitle')}
              </p>

              <div className="prop-group">
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: 12,
                  }}
                >
                  {/* Provider Select */}
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t('ai.provider')}</label>
                    <select
                      className="select"
                      value={aiConfig.kind}
                      onChange={(e) => handleProviderChange(e.target.value as AiProviderId)}
                    >
                      {PROVIDER_ORDER.map((pid) => (
                        <option key={pid} value={pid}>
                          {PROVIDERS[pid].name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Base URL */}
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t('ai.baseUrl')}</label>
                    <input
                      className="input"
                      type="text"
                      value={aiConfig.baseUrl}
                      onChange={(e) => updateAiSettings({ baseUrl: e.target.value })}
                      placeholder={meta.baseUrl}
                    />
                  </div>
                </div>

                {/* API Key Input with Live Auto-Detection */}
                <div className="field" style={{ marginBottom: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <label>{t('ai.apiKey')}</label>
                    {meta.keyUrl && (
                      <button
                        className="link-btn"
                        type="button"
                        onClick={() => void openUrl(meta.keyUrl)}
                      >
                        Obter chave {meta.name} <ExternalLink size={11} />
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input"
                      type={showKey ? 'text' : 'password'}
                      value={aiConfig.apiKey}
                      onChange={(e) => handleApiKeyChange(e.target.value)}
                      placeholder={meta.needsKey ? t('ai.apiKeyPlaceholder') : meta.keyHint}
                    />
                    <button
                      className="icon-btn"
                      type="button"
                      style={{ flexShrink: 0, width: 36, height: 36 }}
                      onClick={() => setShowKey((v) => !v)}
                      aria-label="Toggle API Key visibility"
                    >
                      {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>

                  {detectedProvider && (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        marginTop: 4,
                        padding: '4px 10px',
                        borderRadius: 99,
                        width: 'fit-content',
                        background: 'color-mix(in srgb, var(--ok) 15%, var(--bg))',
                        border: '1px solid color-mix(in srgb, var(--ok) 45%, transparent)',
                        color: 'var(--ok)',
                        fontSize: 11.5,
                        fontWeight: 700,
                      }}
                    >
                      <Zap size={12} /> Provedor detectado automaticamente:{' '}
                      {PROVIDERS[detectedProvider].name}
                    </div>
                  )}

                  {aiConfig.kind === 'ollama' && (
                    <small style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
                      {t('ai.localOllamaHint')}
                    </small>
                  )}
                </div>

                {/* Auto-select toggle & Test button */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                    paddingTop: 4,
                  }}
                >
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={aiConfig.autoSelectBest}
                      onChange={(e) =>
                        updateAiSettings({ autoSelectBest: e.target.checked })
                      }
                    />
                    {t('ai.autoSelectBest')}
                  </label>

                  <button
                    className="btn primary"
                    disabled={testingApi}
                    onClick={() => void handleTestApi()}
                  >
                    {testingApi ? (
                      <>
                        <Loader2
                          size={14}
                          style={{ animation: 'vfxSpinSlow 1s linear infinite' }}
                        />{' '}
                        {t('ai.testing')}
                      </>
                    ) : (
                      <>
                        <Zap size={14} /> Testar API e Selecionar Melhor
                      </>
                    )}
                  </button>
                </div>

                {/* Connection Test Status & Latency */}
                {(aiConfig.lastStatus || latencyMs !== null) && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 11px',
                      borderRadius: 9,
                      background:
                        aiConfig.lastStatus === 'ok'
                          ? 'color-mix(in srgb, var(--ok) 13%, var(--bg))'
                          : 'color-mix(in srgb, var(--danger) 14%, var(--bg))',
                      border: `1px solid ${
                        aiConfig.lastStatus === 'ok'
                          ? 'color-mix(in srgb, var(--ok) 40%, transparent)'
                          : 'color-mix(in srgb, var(--danger) 45%, transparent)'
                      }`,
                      fontSize: 12,
                    }}
                  >
                    <span>
                      {aiConfig.lastStatus === 'ok'
                        ? t('ai.connected', { count: aiConfig.models.length })
                        : t('ai.failed', { error: aiConfig.lastError || 'Erro' })}
                    </span>
                    {latencyMs !== null && (
                      <strong
                        style={{
                          fontFamily: "'JetBrains Mono', monospace",
                          color: aiConfig.lastStatus === 'ok' ? 'var(--ok)' : '#fda4af',
                        }}
                      >
                        {latencyMs} ms
                      </strong>
                    )}
                  </div>
                )}
              </div>

              {/* Compatible Models List */}
              <div className="prop-group">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div className="prop-group-title" style={{ margin: 0 }}>
                    {t('ai.model')}: {aiConfig.selectedModel || meta.defaultModel} (
                    {aiConfig.models.length})
                  </div>
                  {aiConfig.models.length > 6 && (
                    <div
                      className="search-box"
                      style={{ margin: 0, width: 220, padding: '4px 8px' }}
                    >
                      <Search size={13} color="var(--text-muted)" />
                      <input
                        type="text"
                        value={modelFilter}
                        onChange={(e) => setModelFilter(e.target.value)}
                        placeholder={t('common.search')}
                      />
                    </div>
                  )}
                </div>

                {aiConfig.models.length === 0 ? (
                  <div
                    style={{
                      padding: '16px 12px',
                      textAlign: 'center',
                      color: 'var(--text-muted)',
                      fontSize: 12,
                      background: 'var(--bg)',
                      borderRadius: 9,
                      border: '1px dashed var(--border)',
                    }}
                  >
                    Clique em <strong>"Testar API e Selecionar Melhor"</strong> para listar todos os modelos compatíveis com pontuação de qualidade e custo-benefício.
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                      gap: 8,
                      maxHeight: 280,
                      overflowY: 'auto',
                      paddingRight: 2,
                    }}
                  >
                    {filteredModels.map((m) => {
                      const isSelected = aiConfig.selectedModel === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleSelectModel(m)}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                            padding: 10,
                            borderRadius: 10,
                            textAlign: 'left',
                            background: isSelected
                              ? 'color-mix(in srgb, var(--accent) 14%, var(--panel))'
                              : 'var(--panel)',
                            border: isSelected
                              ? '1.5px solid var(--accent)'
                              : '1px solid var(--border)',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 6,
                            }}
                          >
                            <strong
                              style={{
                                fontSize: 12.5,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={m.id}
                            >
                              {m.name}
                            </strong>
                            <span
                              style={{
                                fontSize: 9.5,
                                fontWeight: 700,
                                padding: '2px 6px',
                                borderRadius: 99,
                                background: 'var(--panel-2)',
                                color: 'var(--text-muted)',
                                flexShrink: 0,
                              }}
                            >
                              {tierLabel(m.tier)}
                            </span>
                          </div>

                          <div
                            style={{
                              fontSize: 10.5,
                              fontFamily: "'JetBrains Mono', monospace",
                              color: 'var(--text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {m.id}
                          </div>

                          {/* Badges */}
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {m.isBestCostBenefit && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                  fontSize: 10,
                                  fontWeight: 800,
                                  padding: '2px 7px',
                                  borderRadius: 99,
                                  background: 'color-mix(in srgb, var(--gold) 22%, var(--bg))',
                                  color: 'var(--gold)',
                                  border: '1px solid color-mix(in srgb, var(--gold) 50%, transparent)',
                                }}
                              >
                                <Award size={10} /> Melhor Custo × Benefício
                              </span>
                            )}
                            {m.isBestQuality && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                  fontSize: 10,
                                  fontWeight: 800,
                                  padding: '2px 7px',
                                  borderRadius: 99,
                                  background: 'rgba(34, 211, 238, 0.16)',
                                  color: '#22d3ee',
                                  border: '1px solid rgba(34, 211, 238, 0.45)',
                                }}
                              >
                                <Award size={10} /> Melhor Qualidade
                              </span>
                            )}
                            {m.verified && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                  fontSize: 10,
                                  fontWeight: 700,
                                  padding: '2px 6px',
                                  borderRadius: 99,
                                  background: 'color-mix(in srgb, var(--ok) 15%, var(--bg))',
                                  color: 'var(--ok)',
                                }}
                              >
                                <CheckCircle2 size={10} /> {t('ai.verified')}
                              </span>
                            )}
                          </div>

                          {/* Quality & Cost Efficiency Bars */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5 }}>
                              <span style={{ width: 64, color: 'var(--text-muted)' }}>Qualidade</span>
                              <div
                                style={{
                                  flex: 1,
                                  height: 5,
                                  borderRadius: 99,
                                  background: 'var(--bg)',
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  style={{
                                    width: `${m.qualityScore}%`,
                                    height: '100%',
                                    background: 'linear-gradient(90deg, #38bdf8, #818cf8)',
                                  }}
                                />
                              </div>
                              <span style={{ width: 26, textAlign: 'right', fontFamily: "'JetBrains Mono', monospace" }}>
                                {m.qualityScore}
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5 }}>
                              <span style={{ width: 64, color: 'var(--text-muted)' }}>Economia</span>
                              <div
                                style={{
                                  flex: 1,
                                  height: 5,
                                  borderRadius: 99,
                                  background: 'var(--bg)',
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  style={{
                                    width: `${m.costScore}%`,
                                    height: '100%',
                                    background: 'linear-gradient(90deg, #10b981, #f5b942)',
                                  }}
                                />
                              </div>
                              <span style={{ width: 26, textAlign: 'right', fontFamily: "'JetBrains Mono', monospace" }}>
                                {m.costScore}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={close}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
};
