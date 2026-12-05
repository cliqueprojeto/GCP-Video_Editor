<div align="center">

<img src="assets/branding/logo.svg" width="128" alt="GCP-Video Editor" />

# GCP-Video Editor

**Editor de vídeo completo e premium com aceleração por GPU, AI Studio integrado, estúdio de áudio com narração ao vivo e exportação inteligente.**

Livre · Gratuito · Sem marca d'água · Sem cadastro · Linux, Android, Windows e macOS

[![Última versão](https://img.shields.io/github/v/release/cliqueprojeto/GCP-Video_Editor?label=vers%C3%A3o&color=0d9488)](https://github.com/cliqueprojeto/GCP-Video_Editor/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/cliqueprojeto/GCP-Video_Editor/total?color=38bdf8)](https://github.com/cliqueprojeto/GCP-Video_Editor/releases)
[![Licença](https://img.shields.io/badge/licen%C3%A7a-GPL--3.0-10b981)](LICENSE)
![Plataformas](https://img.shields.io/badge/BigLinux%20%C2%B7%20Linux%20%C2%B7%20Android%20%C2%B7%20Windows%20%C2%B7%20macOS-0d3b46)

**[⬇️ Baixar](#-download-e-instalação)** · **[✨ Recursos](#-recursos)** · **[🤖 AI Studio](#-ai-studio)** · **[🎥 GCP Capture Studio](#-integração-com-gcp-capture-studio)** · **[📱 Android](docs/MOBILE.md)** · **[📜 Versões](CHANGELOG.md)** · **[❤️ Apoie](#️-apoie-o-projeto)**

🇧🇷 Português · [🇺🇸 English](#-english) · [🇪🇸 Español](#-español)

</div>

---

## Sobre

O **GCP-Video Editor** faz parte da série de aplicativos livres **GCP** da **[Gestão Cultural Pro](https://www.gestaoculturalpro.com.br)**, idealizado e desenvolvido por **Bruno Albertini**.

Foi criado para produtores culturais, professores, criadores de conteúdo e equipes que precisam de um editor **rápido, intuitivo e poderoso** — capaz de cortar aulas e vídeos em 4K com suavidade, narrar por cima com qualidade de estúdio, legendar, aplicar efeitos cinematográficos e exportar no tamanho exato para qualquer plataforma, mantendo **100% dos seus arquivos sob seu controle**, sem nuvem obrigatória, sem assinaturas e sem marca d'água.

---

## ⬇️ Download e Instalação

Baixe o instalador da sua plataforma na **[página da última versão (Releases)](https://github.com/cliqueprojeto/GCP-Video_Editor/releases/latest)**. Todos os arquivos possuem verificação **SHA-256** (`SHA256SUMS.txt`).

| Prioridade / Sistema | Pacote | Como instalar |
|---|---|---|
| 🐧 **BigLinux / Arch Linux / Manjaro** *(Recomendado)* | `gcp-video-editor-bin-X.Y.Z-1-x86_64.pkg.tar.zst` | **2 cliques** no arquivo (Central de Aplicativos / Pamac) ou:<br>`sudo pacman -U gcp-video-editor-bin-*-x86_64.pkg.tar.zst` |
| 🐧 **Debian / Ubuntu / Linux Mint / Pop!_OS** | `gcp-video-editor_X.Y.Z_amd64.deb` | **2 cliques** no arquivo ou:<br>`sudo apt install ./gcp-video-editor_*_amd64.deb` |
| 🐧 **Fedora / openSUSE / RHEL** | `gcp-video-editor-X.Y.Z-1.x86_64.rpm` | **2 cliques** no arquivo ou:<br>`sudo dnf install ./gcp-video-editor-*.rpm` |
| 🐧 **Linux Universal (Portátil x86_64)** | `gcp-video-editor-X.Y.Z-linux-x86_64.tar.gz` | Extraia e dê **2 cliques em `install-linux.sh`** (instala binário, ícones, atalho no menu e **"Abrir com GCP-Video Editor"** no Dolphin, Nautilus e Thunar). |
| 📱 **Android (APK Assinado — Retrato & Paisagem)** | `GCP-Video-Editor-X.Y.Z-Android.apk` | Baixe e toque para instalar (`arm64-v8a`, `armeabi-v7a` e `x86_64`). Atualizações futuras são instaladas **por dentro do próprio app**, por cima, sem desinstalar. |
| 🪟 **Windows 10 / 11 (64-bit)** | `GCP-Video-Editor-X.Y.Z-Windows-x64-Setup.exe` | Execute o instalador assistido em português, inglês ou espanhol. |
| 🍎 **macOS Apple Silicon (M1–M4)** | `GCP-Video-Editor-X.Y.Z-macOS-arm64.dmg` | Abra o `.dmg` e arraste o app para **Aplicativos**. |
| 🍎 **macOS Intel (x86_64)** | `GCP-Video-Editor-X.Y.Z-macOS-x86_64.dmg` | Abra o `.dmg` e arraste o app para **Aplicativos**. |

> **Dica Linux:** o pacote `.pkg.tar.zst` já traz `ffmpeg` como dependência automática. Em outras distribuições, certifique-se de ter o `ffmpeg` instalado para liberar toda a aceleração de vídeo por GPU (NVIDIA NVENC / Intel & AMD VA-API).

---

## ✨ Recursos

### 🎬 Linha do Tempo Multipista & Fluxo Ágil
| | Recurso | Detalhes |
|---|---|---|
| 🎚️ | **Modos Simples e Pro** | Alterne com 1 clique entre uma interface limpa para cortes rápidos e o estúdio completo multipista. |
| ✂️ | **Edição precisa** | Corte instantâneo na agulha, *ripple delete*, duplicação, marcadores coloridos, faixa de exportação (*In/Out*), velocidade (`0.1x` a `16x`), reverso e congelamento de quadro. |
| 📐 | **5 proporções nativas** | `16:9` (YouTube/Widescreen), `9:16` (Reels/Shorts/TikTok), `1:1` (Quadrado), `4:5` (Feed Vertical) e `21:9` (Ultrawide Cinema). |
| ⌨️ | **23 atalhos personalizáveis** | Edite rapidamente no teclado e personalize cada atalho ao seu estilo de trabalho. |

### 🎨 Efeitos Visuais, Cor, Transições & Máscaras
| | Recurso | Detalhes |
|---|---|---|
| 🔀 | **20 transições** | *Cross Dissolve*, *Dip Black/White*, *Slides*, *Wipes*, *Zoom In/Out*, *Whip Pan*, *Spin*, *Iris Circle*, *Glitch Cut*, *Flash*, *Blur Dissolve* e *Film Burn*. |
| ✨ | **17 efeitos VFX** | *Glitch RGB*, *VHS Retrô*, *Film Grain*, *Chromatic*, *Camera Shake*, *Ken Burns*, *Neon Glow*, *Spotlight*, *Bokeh*, *Neve*, *Chuva*, *Pixelate*, *Mirror Split*, *Kaleidoscope* e *Halftone*. |
| 🌈 | **Color Grading profissional** | 12 controles finos (Exposição, Contraste, Saturação, Temperatura, Matiz, Realces, Sombras, Vibrance, Vinheta, Nitidez, Tonalidade e Granulação) + presets cinematográficos. |
| 🎭 | **Máscaras e Mesclagem** | 9 formas de máscara (*Circle*, *Oval*, *Rounded*, *Star*, *Heart*, *Split H/V*, *Diagonal*, *Filmstrip*) com suavização e inversão + 7 modos de mesclagem (*Screen*, *Multiply*, *Overlay*, *Soft Light*, etc.). |

### 📝 Legendas, Ícones, Stickers & Desenho em Tela
- **Legendas e títulos animados**: 12 animações incluindo **Karaokê**, **Máquina de Escrever**, *Bounce*, *Pop*, *Slide* e *Glitch*, com controle total de fonte, contorno, fundo e sombra.
- **Formas vetoriais e destaques**: 10 formas prontas (setas retas e curvas, caixas de destaque, balões de fala, **censura por desfoque** e barra de progresso animada).
- **Banco de ícones customizáveis e stickers**: escolha cor, contorno, fundo e brilho neon para ilustrar tutoriais e aulas.
- **Desenho livre em tela**: caneta, marca-texto, pincel neon e borracha diretamente sobre o vídeo.

### 🎙️ Estúdio de Áudio & Narração ao Vivo
- **Narração ao vivo na linha do tempo**: grave sua voz assistindo ao vídeo em tempo real, com suporte a microfones integrados, headsets e **interfaces externas de áudio USB**.
- **Processamento DSP completo**:
  - **Redutor de ruído** com limiar configurável e **Isolamento de Voz**;
  - **Equalizador paramétrico de 5 bandas** (`60 Hz`, `230 Hz`, `910 Hz`, `3.6 kHz`, `14 kHz`) com presets prontos;
  - **Reverb de estúdio** (*Room*, *Studio*, *Hall*, *Plate*, *Cathedral*), **Compressor**, **Eco/Delay** e controle de tom (*Pitch* ±12 semitons);
  - **Auto-Ducking** (reduz automaticamente o volume da trilha musical quando a narração entra), **Normalização LUFS** e formas de onda em tempo real.

### ⚡ Aceleração por GPU, Proxies 4K & Exportação Inteligente
- **Aceleração de hardware automática**: detecta e utiliza **NVIDIA NVENC**, **Intel/AMD VA-API**, **Intel Quick Sync** e **Apple VideoToolbox**, com fallback automático em CPU (`libx264`).
- **Proxies automáticos para 4K**: gera versões leves (`540p`, `720p` ou `1080p`) para edição fluida em qualquer computador e exporta usando o arquivo original em máxima qualidade.
- **Templates prontos e Compactador por Tamanho (MB)**: exporte para YouTube, Reels/Shorts, WhatsApp, Telegram, Cinema, Web ou Somente Áudio (`MP4`, `WebM`, `MOV`, `GIF`, `MP3`, `WAV`, `FLAC`) — definindo inclusive um **limite exato em MB** para envio rápido.

### 🎨 Temas, Idiomas & Atualizações Automáticas
- **9 temas visuais**: *Midnight Studio*, *Obsidian Pro*, *Emerald GCP*, *iMovie Clean*, *Dracula Cinema*, *Nordic Frost*, *Catppuccin Mocha*, *Solar Paper* e *Seguir o Sistema* + cor de destaque personalizada.
- **Multilíngue**: Português (BR), English e Español.
- **Atualizações diretas e seguras**: verifica novas versões no GitHub Releases, valida o checksum **SHA-256** e instala por cima sem desinstalar nem perder projetos (no Linux via `pkexec`/pacman/apt/dnf, no Windows, no macOS e no Android).

---

## 🤖 AI Studio

O **AI Studio** integrado é **100% opcional** e pensado para acelerar roteiros, sugestões de cortes, legendas, títulos, descrições e ideias criativas diretamente dentro do editor:

- **10 provedores suportados**: **Anthropic (Claude)**, **OpenAI**, **Google Gemini**, **Groq**, **Mistral**, **DeepSeek**, **xAI**, **OpenRouter**, **Ollama (local e offline)** ou qualquer endpoint compatível com OpenAI.
- **Seleção inteligente de modelos**: classifica modelos por **melhor custo-benefício** ou **máxima qualidade**, identificando suporte a visão e áudio automaticamente.
- **Teste de API em 1 clique** e chaves salvas apenas localmente no seu dispositivo.

---

## 🎥 Integração com GCP Capture Studio

O **GCP-Video Editor** foi projetado para trabalhar lado a lado com o **[GCP Capture Studio](https://github.com/cliqueprojeto/GCP-Capture-Studio-Desktop)** (gravador de tela com anotações ao vivo, lupa e zoom inteligente):

1. Grave sua aula, tutorial ou apresentação no **GCP Capture Studio**.
2. Ao encerrar a gravação, o vídeo é enviado diretamente para o **GCP-Video Editor** já pronto na linha do tempo.
3. No Linux (Dolphin, Nautilus, Thunar), Windows, macOS e Android (Galeria / Compartilhar), você também pode clicar em qualquer vídeo, áudio, imagem ou projeto `.gcpvid` e escolher **"Abrir com GCP-Video Editor"**.

---

## 📱 Android (Retrato & Paisagem)

- Interface adaptativa **de ponta a ponta** que funciona perfeitamente tanto na **vertical (Retrato)** quanto na **horizontal (Paisagem)**, respeitando entalhes, barras de gestos e teclado virtual sem recarregar seu projeto.
- **APK sempre assinado** e compatível com `aarch64`, `armv7` e `x86_64`.
- **Atualização direta sem loja**: o próprio app baixa, confere o SHA-256 e instala a nova versão por cima.
- Veja detalhes técnicos de permissões e assinatura em **[docs/MOBILE.md](docs/MOBILE.md)**.

---

## 🛠️ Compilar a partir do código-fonte

Requisitos: **Node.js 22+**, **Rust 1.77+**, **FFmpeg** e (no Linux) `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `librsvg2-dev`, `libssl-dev`.

```bash
git clone https://github.com/cliqueprojeto/GCP-Video_Editor.git
cd GCP-Video_Editor
npm ci
npm run typecheck
npm test
npm run tauri dev    # executar em desenvolvimento
npm run tauri build  # gerar instaladores nativos
```

---

## ❤️ Apoie o projeto

O **GCP-Video Editor** é software livre e gratuito, sem anúncios e sem recursos bloqueados. Sua contribuição ajuda a manter toda a série **GCP** aberta e em constante evolução. Você também pode apoiar pelo botão ❤️ dentro do aplicativo.

<table>
<tr>
<td align="center" width="50%">

**PIX · Brasil**

Contribua instantaneamente usando o código PIX copia e cola:

<details><summary>Ver código PIX copia e cola</summary>

```
00020126850014br.gov.bcb.pix0136e474b71b-7491-4eac-992f-632652e5a4eb0223DEV GESTAO CULTURAL PRO5204000053039865802BR5915BRUNO ALBERTINI6006BRASIL62200516ChromeExtensions63042B27
```

</details>

</td>
<td align="center" width="50%">

**Stripe · Internacional**

Contribua com qualquer valor pelo checkout seguro do Stripe.

**[💜 Contribuir via Stripe](https://donate.stripe.com/fZu4gzeBSfhbd7451F6Ri00)**

</td>
</tr>
</table>

---

## 📄 Licença

Este projeto é distribuído sob a licença **[GNU General Public License v3.0 (GPL-3.0-or-later)](LICENSE)**.

---

## 🇺🇸 English

**GCP-Video Editor** is a free, open-source, watermark-free multiplatform video editor for **Linux** (BigLinux/Arch `.pkg.tar.zst`, Debian/Ubuntu `.deb`, Fedora/openSUSE `.rpm`, universal `.tar.gz`), **Android** (signed APK with Portrait & Landscape edge-to-edge UI and direct in-app updates), **Windows**, and **macOS**.

- **Multi-track timeline** (Simple & Pro modes) with precision splitting, ripple delete, markers, In/Out range, `0.1x`–`16x` speed, reverse, freeze frame, and 23 customizable shortcuts.
- **Visual Studio**: 20 transitions, 17 VFX effects, 12-slider color grading, 9 mask shapes, 7 blend modes, animated subtitles/titles (including Karaoke & Typewriter), vector shapes, customizable icon bank, stickers, and on-screen drawing.
- **Audio Studio & Live Voiceover**: record narration directly to the timeline (including USB audio interfaces), noise reduction, voice isolation, 5-band EQ, reverb, compressor, echo, auto-ducking, and LUFS normalization.
- **GPU Acceleration & Smart Export**: NVENC, VA-API, Quick Sync, VideoToolbox, automatic 4K proxies, social/cinema/web/audio presets, and target file-size compression (MB).
- **Optional AI Studio**: Anthropic, OpenAI, Gemini, Groq, Mistral, DeepSeek, xAI, OpenRouter, local Ollama, or any OpenAI-compatible API with automatic best-model selection.
- **Ecosystem integration**: opens recordings directly from [GCP Capture Studio](https://github.com/cliqueprojeto/GCP-Capture-Studio-Desktop) and system "Open with" / Android Share actions.

**Download:** grab your installer from the [latest release](https://github.com/cliqueprojeto/GCP-Video_Editor/releases/latest).

---

## 🇪🇸 Español

**GCP-Video Editor** es un editor de video libre, gratuito y sin marcas de agua para **Linux** (BigLinux/Arch `.pkg.tar.zst`, Debian/Ubuntu `.deb`, Fedora/openSUSE `.rpm`, `.tar.gz` universal), **Android** (APK firmado con soporte Vertical/Horizontal y actualizaciones directas dentro de la app), **Windows** y **macOS**.

- **Línea de tiempo multipista** (modos Simple y Pro) con cortes precisos, *ripple delete*, marcadores, velocidad (`0.1x`–`16x`), reversa, congelado de fotograma y 23 atajos personalizables.
- **Estudio visual**: 20 transiciones, 17 efectos VFX, etalonaje de color de 12 controles, 9 máscaras, 7 modos de fusión, títulos y subtítulos animados (Karaoke, máquina de escribir, etc.), formas vectoriales, banco de iconos, stickers y dibujo en pantalla.
- **Estudio de audio y narración en vivo**: grabación directa (compatible con interfaces de audio USB), reducción de ruido, aislamiento de voz, ecualizador de 5 bandas, reverb, compresor, eco, *auto-ducking* y normalización LUFS.
- **Aceleración por GPU y exportación inteligente**: NVENC, VA-API, Quick Sync, VideoToolbox, proxies automáticos para 4K y plantillas con compactador por tamaño objetivo en MB.
- **AI Studio opcional**: Anthropic, OpenAI, Gemini, Groq, Mistral, DeepSeek, xAI, OpenRouter, Ollama local o cualquier API compatible con OpenAI.
- **Integración directa** con [GCP Capture Studio](https://github.com/cliqueprojeto/GCP-Capture-Studio-Desktop) y menús "Abrir con" / Compartir en Android.

**Descargar:** obtén tu instalador en la [última versión](https://github.com/cliqueprojeto/GCP-Video_Editor/releases/latest).

---

<div align="center">

Desenvolvido por **[Bruno Albertini | Gestão Cultural Pro](https://www.gestaoculturalpro.com.br)**

<sub>Série GCP · <a href="https://github.com/cliqueprojeto">github.com/cliqueprojeto</a></sub>

</div>
