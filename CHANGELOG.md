# Histórico de Versões — GCP-Video Editor

Todas as alterações relevantes do **GCP-Video Editor** são documentadas neste arquivo.
O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e [Versionamento Semântico](https://semver.org/lang/pt-BR/).

---

## [1.0.0] — 2026-12-05

### Lançamento inicial
- **Editor multipista completo** com modos **Simples** e **Pro**, faixas de Vídeo, Sobreposição, Legendas, Áudio e Narração ao Vivo, cortes na agulha, *ripple delete*, marcadores, pontos *In/Out*, velocidade (`0.1x`–`16x`), reverso, congelamento de quadro e 23 atalhos de teclado personalizáveis.
- **Visual e composição**: 20 transições, 17 efeitos visuais (VFX), 12 controles de Color Grading + presets, 9 formatos de máscara com suavização/inversão, 7 modos de mesclagem e 5 proporções (`16:9`, `9:16`, `1:1`, `4:5`, `21:9`).
- **Títulos, legendas e gráficos**: 12 animações de texto (incluindo *Karaokê* e *Typewriter*), 10 formas vetoriais, banco de ícones customizáveis, stickers e ferramenta de desenho livre em tela (caneta, marca-texto, neon e borracha).
- **Estúdio de áudio e narração ao vivo**: gravação direta na timeline (inclusive com microfones USB e interfaces externas), redução de ruído, isolamento de voz, EQ de 5 bandas com presets, 5 tipos de reverb, compressor, eco/delay, *auto-ducking*, normalização LUFS, pitch e waveforms em tempo real.
- **AI Studio opcional**: integração com 10 provedores (Anthropic, OpenAI, Gemini, Groq, Mistral, DeepSeek, xAI, OpenRouter, Ollama local e APIs compatíveis com OpenAI) com seleção automática do melhor modelo e teste de conexão.
- **Aceleração por GPU e exportação inteligente**: suporte a NVENC, VA-API, Quick Sync, VideoToolbox e fallback CPU, proxies automáticos para 4K e templates de exportação (`MP4`, `WebM`, `MOV`, `GIF`, `MP3`, `WAV`, `FLAC`) com compactador por tamanho alvo em MB.
- **Integração e empacotamento multiplataforma**:
  - **BigLinux / Arch Linux / Manjaro**: pacote oficial `gcp-video-editor-bin` (`.pkg.tar.zst`) para instalação em 2 cliques.
  - **Debian / Ubuntu / Mint** (`.deb`), **Fedora / openSUSE** (`.rpm`) e **Linux Universal** (`.tar.gz` com instalador 2 cliques `install-linux.sh` e registro MIME para Dolphin/Nautilus/Thunar).
  - **Android (APK assinado universal)**: interface responsiva em Retrato e Paisagem (*edge-to-edge*), ponte completa de permissões, recebimento de vídeos via Compartilhar/Abrir com e atualização direta dentro do app via SHA-256 + `FileProvider`.
  - **Windows** (`.exe` NSIS) e **macOS** (`.dmg` Apple Silicon e Intel).
  - **Integração direta** com o [GCP Capture Studio](https://github.com/cliqueprojeto/GCP-Capture-Studio-Desktop) e atualizações automáticas verificadas por SHA-256.
  - **9 temas visuais** e idiomas **Português (BR)**, **English** e **Español**.

---

Autor: **Bruno Albertini | Gestão Cultural Pro** (<https://www.gestaoculturalpro.com.br>) · Licença **GNU GPL v3.0**.
