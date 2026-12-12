# Avisos de Terceiros — GCP-Video Editor

O **GCP-Video Editor** é distribuído sob a licença **GNU General Public License v3.0 ou posterior (GPL-3.0-or-later)** por **Bruno Albertini | Gestão Cultural Pro** (`https://www.gestaoculturalpro.com.br`).

Este software utiliza os seguintes componentes de código aberto:

| Componente | Licença | Projeto |
|---|---|---|
| **Tauri v2** | MIT / Apache-2.0 | https://v2.tauri.app |
| **React & React DOM** | MIT | https://react.dev |
| **Vite** | MIT | https://vite.dev |
| **Zustand** | MIT | https://github.com/pmndrs/zustand |
| **Lucide Icons (`lucide-react`)** | ISC | https://lucide.dev |
| **node-qrcode (`qrcode`)** | MIT | https://github.com/soldair/node-qrcode |
| **FFmpeg / FFprobe 9.1** (embutido nos instaladores de Windows e macOS; no Linux, o do sistema) | GPL-3.0-or-later (compilações com bibliotecas GPL) | https://ffmpeg.org |
| **Serde / Reqwest / SHA-2 (Rust)** | MIT / Apache-2.0 | https://crates.io |

### FFmpeg embutido

Os instaladores de Windows e macOS trazem os executáveis `ffmpeg` e `ffprobe` 9.1 na pasta `ffmpeg/` do aplicativo, com a licença em `LICENSE-FFmpeg.txt`. As compilações vêm de [Gyan.dev](https://www.gyan.dev/ffmpeg/builds/) (Windows, `full_build-shared`) e de [Martin Riedl](https://ffmpeg.martin-riedl.de) (macOS arm64 e x86_64), em versões fixas conferidas por SHA-256 em `packaging/ffmpeg/baixar-ffmpeg.sh`. O código-fonte do FFmpeg está em https://ffmpeg.org/download.html.

Todas as marcas citadas na documentação e nos templates de exportação (YouTube, Instagram, TikTok, WhatsApp, Discord, LinkedIn, X, Android, Windows, macOS, Arch Linux, BigLinux etc.) pertencem aos seus respectivos titulares e aparecem exclusivamente como referência de compatibilidade.
