import React, { useState } from 'react';
import { DownloadCloud, Gauge, MemoryStick, MonitorCog, RefreshCw } from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { toast } from '../store/uiStore';
import { isAndroid, isTauri } from '../lib/platform';
import { computeAutoTune } from '../lib/hardwareTuning';

/** RAM/GPU cards, automatic optimization switch and one-click FFmpeg installer. */
export const HardwareExtras: React.FC = () => {
  const hw = useEditorStore((s) => s.hardwareDetected);
  const hardware = useEditorStore((s) => s.settings.hardware);
  const updateHardwareSettings = useEditorStore((s) => s.updateHardwareSettings);
  const detectHardware = useEditorStore((s) => s.detectHardware);
  const [installing, setInstalling] = useState(false);
  const [installPct, setInstallPct] = useState(0);
  const [detecting, setDetecting] = useState(false);

  const canInstall = isTauri() && !isAndroid() && !hw.ffmpegAvailable;

  const handleInstall = async () => {
    setInstalling(true);
    setInstallPct(0);
    try {
      const [{ invoke }, { listen }] = await Promise.all([
        import('@tauri-apps/api/core'),
        import('@tauri-apps/api/event'),
      ]);
      const unlisten = await listen<{ received: number; total: number; stage: string }>(
        'ffmpeg-install-progress',
        (ev) => {
          const { received, total } = ev.payload;
          setInstallPct(total > 0 ? Math.round((received / total) * 100) : 0);
        },
      );
      try {
        await invoke<string>('install_ffmpeg');
      } finally {
        unlisten();
      }
      await detectHardware();
      toast('FFmpeg instalado: exportação acelerada e suporte a todos os formatos ativados.', 'ok');
    } catch (err) {
      toast(`Não foi possível instalar o FFmpeg: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setInstalling(false);
    }
  };

  const handleRedetect = async () => {
    setDetecting(true);
    try {
      await detectHardware();
      toast('Hardware detectado novamente.', 'ok');
    } finally {
      setDetecting(false);
    }
  };

  const card: React.CSSProperties = {
    padding: 10,
    borderRadius: 9,
    background: 'var(--panel)',
    border: '1px solid var(--border)',
  };

  return (
    <div className="prop-group">
      <div className="prop-group-title">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Gauge size={13} color="var(--accent)" /> Otimização automática de GPU e RAM
        </span>
        <button className="btn sm" onClick={() => void handleRedetect()} disabled={detecting}>
          <RefreshCw size={12} className={detecting ? 'spin' : ''} /> Detectar
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 8 }}>
        <div style={card}>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', gap: 5, alignItems: 'center' }}>
            <MemoryStick size={12} /> Memória RAM
          </div>
          <strong style={{ fontSize: 15, fontFamily: "'JetBrains Mono', monospace" }}>
            {hw.totalRamMb ? `${(hw.totalRamMb / 1024).toFixed(1)} GB` : '—'}
          </strong>
        </div>
        <div style={card}>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', gap: 5, alignItems: 'center' }}>
            <MonitorCog size={12} /> Placa de vídeo
          </div>
          <strong style={{ fontSize: 12, lineHeight: 1.3 }}>{hw.gpuName || '—'}</strong>
        </div>
      </div>

      <label
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, cursor: 'pointer' }}
      >
        <span style={{ fontSize: 12.5 }}>
          Ajustar automaticamente qualidade do preview, cache de RAM e proxies ao hardware
        </span>
        <input
          type="checkbox"
          checked={hardware.autoTune !== false}
          onChange={(e) => {
            const on = e.target.checked;
            updateHardwareSettings({ autoTune: on });
            if (on) {
              updateHardwareSettings(computeAutoTune({ ...hw, isAndroid: isAndroid() }));
              toast('Configurações ajustadas ao seu hardware.', 'ok');
            }
          }}
        />
      </label>

      {canInstall && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            padding: '8px 10px',
            borderRadius: 9,
            background: 'color-mix(in srgb, var(--gold) 12%, var(--bg))',
            border: '1px solid color-mix(in srgb, var(--gold) 40%, transparent)',
            fontSize: 12,
          }}
        >
          <span>
            FFmpeg não encontrado: instale para exportar com GPU e abrir qualquer formato (HEVC, ProRes, AVI, WMV,
            MTS, FLV...).
          </span>
          <button className="btn sm gold" disabled={installing} onClick={() => void handleInstall()}>
            <DownloadCloud size={13} /> {installing ? `Instalando ${installPct}%` : 'Instalar FFmpeg'}
          </button>
        </div>
      )}
    </div>
  );
};
