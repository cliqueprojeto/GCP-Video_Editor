#!/usr/bin/env bash
# Gera gcp-video-editor-bin-<VERSION>-1-x86_64.pkg.tar.zst a partir do .deb oficial,
# dentro de um contêiner archlinux:base-devel (BigLinux / Arch / Manjaro).
# Autor: Bruno Albertini | Gestão Cultural Pro (https://www.gestaoculturalpro.com.br)
set -euo pipefail

: "${VERSION:?defina VERSION (ex.: VERSION=1.0.0)}"

pacman -Syu --noconfirm --needed libarchive >/dev/null
id -u builder >/dev/null 2>&1 || useradd -m builder

WORK=/tmp/pkg
rm -rf "$WORK"
mkdir -p "$WORK"

cp "/work/dist/gcp-video-editor_${VERSION}_amd64.deb" "$WORK/"
if [ -f "/work/packaging/linux/gcp-video-editor.desktop" ]; then
  cp "/work/packaging/linux/gcp-video-editor.desktop" "$WORK/"
fi
sed "s/@VERSION@/${VERSION}/" /work/packaging/arch/PKGBUILD > "$WORK/PKGBUILD"

chown -R builder:builder "$WORK"
cd "$WORK"
su builder -c "makepkg --nodeps --skipchecksums --noconfirm"

cp gcp-video-editor-bin-*.pkg.tar.zst /work/dist/
ls -la /work/dist
