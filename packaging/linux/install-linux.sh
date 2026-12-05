#!/usr/bin/env bash
# ==============================================================================
# GCP-Video Editor — Instalador Universal para Linux (2 cliques ou terminal)
# Autor: Bruno Albertini | Gestão Cultural Pro (https://www.gestaoculturalpro.com.br)
# Licença: GNU GPL v3.0
#
# Compatível com BigLinux, Arch Linux, Manjaro, Ubuntu, Debian, Linux Mint,
# Pop!_OS, Fedora, openSUSE, Elementary OS e demais distribuições Linux x86_64.
#
# Uso:
#   ./install-linux.sh              Instala (usuário local ou sistema se root)
#   ./install-linux.sh --uninstall  Remove completamente a instalação
# ==============================================================================
set -euo pipefail

APP_ID="gcp-video-editor"
APP_NAME="GCP-Video Editor"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ "${EUID:-$(id -u)}" -eq 0 ]; then
  BIN_DIR="/usr/local/bin"
  SHARE_DIR="/usr/share"
  SCOPE="sistema (/usr/local)"
else
  BIN_DIR="${XDG_BIN_HOME:-$HOME/.local/bin}"
  SHARE_DIR="${XDG_DATA_HOME:-$HOME/.local/share}"
  SCOPE="usuário ($HOME/.local)"
fi

APP_DIR="$SHARE_DIR/applications"
ICON_BASE="$SHARE_DIR/icons/hicolor"
MIME_DIR="$SHARE_DIR/mime/packages"

notify_user() {
  local title="$1"
  local msg="$2"
  echo ""
  echo "============================================================"
  echo "  $title"
  echo "============================================================"
  echo "$msg"
  echo ""
  if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    if command -v notify-send >/dev/null 2>&1; then
      notify-send -a "$APP_NAME" -i "$APP_ID" "$title" "$msg" 2>/dev/null || true
    fi
    if [ ! -t 0 ]; then
      if command -v kdialog >/dev/null 2>&1; then
        kdialog --title "$title" --msgbox "$msg" 2>/dev/null || true
      elif command -v zenity >/dev/null 2>&1; then
        zenity --info --title="$title" --text="$msg" --width=420 2>/dev/null || true
      fi
    fi
  fi
}

refresh_desktop_caches() {
  if command -v update-mime-database >/dev/null 2>&1; then
    update-mime-database "$SHARE_DIR/mime" 2>/dev/null || true
  fi
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APP_DIR" 2>/dev/null || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "$ICON_BASE" 2>/dev/null || true
  fi
  if command -v kbuildsycoca6 >/dev/null 2>&1; then
    kbuildsycoca6 --noincremental 2>/dev/null || true
  elif command -v kbuildsycoca5 >/dev/null 2>&1; then
    kbuildsycoca5 --noincremental 2>/dev/null || true
  fi
}

uninstall_app() {
  echo "Removendo $APP_NAME ($SCOPE)..."
  rm -f "$BIN_DIR/$APP_ID"
  rm -f "$APP_DIR/$APP_ID.desktop"
  rm -f "$MIME_DIR/$APP_ID.xml"
  for size in 32x32 64x64 128x128 256x256 512x512; do
    rm -f "$ICON_BASE/$size/apps/$APP_ID.png"
  done
  rm -f "$ICON_BASE/scalable/apps/$APP_ID.svg"
  refresh_desktop_caches
  notify_user "$APP_NAME desinstalado" "Os arquivos do aplicativo foram removidos de $SCOPE.\nSeus projetos e vídeos pessoais permanecem intactos."
  exit 0
}

if [ "${1:-}" = "--uninstall" ] || [ "${1:-}" = "-u" ]; then
  uninstall_app
fi

# Localiza o binário no pacote extraído (suporta layout portátil e árvore do repositório)
BIN_SRC=""
for candidate in \
  "$SCRIPT_DIR/$APP_ID" \
  "$SCRIPT_DIR/bin/$APP_ID" \
  "$SCRIPT_DIR/usr/bin/$APP_ID" \
  "$SCRIPT_DIR/../../src-tauri/target/release/$APP_ID"; do
  if [ -f "$candidate" ]; then
    BIN_SRC="$candidate"
    break
  fi
done

if [ -z "$BIN_SRC" ]; then
  notify_user "Erro na instalação — $APP_NAME" "Binário '$APP_ID' não encontrado em $SCRIPT_DIR.\nExtraia o arquivo .tar.gz completo antes de executar o instalador."
  exit 1
fi

echo "Instalando $APP_NAME em $SCOPE..."
mkdir -p "$BIN_DIR" "$APP_DIR" "$MIME_DIR"

# 1. Instala o binário principal
install -m 755 "$BIN_SRC" "$BIN_DIR/$APP_ID"
echo "  [OK] Binário instalado em $BIN_DIR/$APP_ID"

# 2. Instala ícones em hicolor (PNG em múltiplos tamanhos + SVG escalável)
install_icon() {
  local src="$1"
  local dest="$2"
  if [ -f "$src" ]; then
    mkdir -p "$(dirname "$dest")"
    install -m 644 "$src" "$dest"
  fi
}

install_icon "$SCRIPT_DIR/icons/32x32.png" "$ICON_BASE/32x32/apps/$APP_ID.png"
install_icon "$SCRIPT_DIR/icons/64x64.png" "$ICON_BASE/64x64/apps/$APP_ID.png"
install_icon "$SCRIPT_DIR/icons/128x128.png" "$ICON_BASE/128x128/apps/$APP_ID.png"
install_icon "$SCRIPT_DIR/icons/256x256.png" "$ICON_BASE/256x256/apps/$APP_ID.png"
install_icon "$SCRIPT_DIR/icons/128x128@2x.png" "$ICON_BASE/256x256/apps/$APP_ID.png"
install_icon "$SCRIPT_DIR/icons/icon.png" "$ICON_BASE/512x512/apps/$APP_ID.png"
install_icon "$SCRIPT_DIR/icons/$APP_ID.svg" "$ICON_BASE/scalable/apps/$APP_ID.svg"
install_icon "$SCRIPT_DIR/logo.svg" "$ICON_BASE/scalable/apps/$APP_ID.svg"
echo "  [OK] Ícones instalados em $ICON_BASE"

# 3. Registra o tipo MIME personalizado para projetos .gcpvid
cat > "$MIME_DIR/$APP_ID.xml" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/x-gcp-video-project">
    <comment>GCP-Video Editor Project</comment>
    <comment xml:lang="pt">Projeto do GCP-Video Editor</comment>
    <comment xml:lang="pt_BR">Projeto do GCP-Video Editor</comment>
    <comment xml:lang="es">Proyecto de GCP-Video Editor</comment>
    <glob pattern="*.gcpvid"/>
    <icon name="gcp-video-editor"/>
  </mime-type>
</mime-info>
EOF
echo "  [OK] Associação MIME .gcpvid registrada"

# 4. Instala o atalho .desktop (habilita menu Iniciar e "Abrir com GCP-Video Editor")
DESKTOP_SRC=""
for candidate in \
  "$SCRIPT_DIR/$APP_ID.desktop" \
  "$SCRIPT_DIR/share/applications/$APP_ID.desktop"; do
  if [ -f "$candidate" ]; then
    DESKTOP_SRC="$candidate"
    break
  fi
done

DESKTOP_DEST="$APP_DIR/$APP_ID.desktop"
if [ -n "$DESKTOP_SRC" ]; then
  install -m 644 "$DESKTOP_SRC" "$DESKTOP_DEST"
else
  cat > "$DESKTOP_DEST" <<'EOF'
[Desktop Entry]
Type=Application
Name=GCP-Video Editor
GenericName=Video Editor
GenericName[pt]=Editor de Vídeo
GenericName[pt_BR]=Editor de Vídeo
GenericName[es]=Editor de Video
Comment=Complete multiplatform video editor with GPU acceleration, AI Studio, audio studio and live narration
Comment[pt]=Editor de vídeo completo e premium com aceleração de GPU, IA integrada, estúdio de áudio e narração ao vivo
Comment[pt_BR]=Editor de vídeo completo e premium com aceleração de GPU, IA integrada, estúdio de áudio e narração ao vivo
Comment[es]=Editor de video completo con aceleración por GPU, IA integrada, estudio de audio y narración en vivo
Exec=gcp-video-editor %F
Icon=gcp-video-editor
Terminal=false
Categories=AudioVideo;Video;AudioVideoEditing;
MimeType=application/x-gcp-video-project;video/mp4;video/x-matroska;video/webm;video/quicktime;video/x-msvideo;video/mpeg;video/ogg;audio/mpeg;audio/wav;audio/ogg;audio/flac;audio/mp4;image/png;image/jpeg;image/webp;
StartupWMClass=gcp-video-editor
StartupNotify=true
Keywords=video;editor;timeline;ffmpeg;gpu;ia;audio;legendas;narracao;gcp;
EOF
fi

# Garante que o atalho funcione mesmo se ~/.local/bin ainda não estiver no $PATH da sessão gráfica
if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  sed -i "s|^Exec=gcp-video-editor %F$|Exec=$BIN_DIR/$APP_ID %F|" "$DESKTOP_DEST"
fi
chmod 644 "$DESKTOP_DEST"
echo "  [OK] Atalho de menu instalado em $DESKTOP_DEST"

# 5. Atualiza caches MIME, desktop e ícones (Dolphin, Nautilus, Thunar, Nemo)
refresh_desktop_caches
echo "  [OK] Banco de menus, ícones e MIME atualizado"

# Verifica FFmpeg (recomendado para renderização nativa e aceleração por GPU)
FFMPEG_NOTE=""
if ! command -v ffmpeg >/dev/null 2>&1; then
  FFMPEG_NOTE="\nDica: instale o pacote 'ffmpeg' na sua distribuição para habilitar exportação nativa com aceleração de GPU."
fi

PATH_NOTE=""
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) PATH_NOTE="\nPara executar pelo terminal, adicione '$BIN_DIR' ao seu PATH." ;;
esac

notify_user \
  "$APP_NAME instalado com sucesso!" \
  "Instalado em: $BIN_DIR/$APP_ID\n\nVocê já pode abrir o $APP_NAME pelo menu de aplicativos ou clicar com o botão direito em qualquer vídeo no Dolphin, Nautilus ou Thunar → 'Abrir com GCP-Video Editor'.$FFMPEG_NOTE$PATH_NOTE"
