#!/usr/bin/env bash
# Baixa o FFmpeg embutido nos instaladores de Windows e macOS, confere o SHA-256 e o deixa pronto
# em <destino>: ffmpeg e ffprobe (com as DLLs no Windows) mais a licença.
#
# Uso: packaging/ffmpeg/baixar-ffmpeg.sh <windows-x64|macos-arm64|macos-x86_64> <destino>
#
# As URLs apontam para versões fixas (nunca "latest"): a mesma versão do app gera sempre o mesmo
# instalador, e uma troca de arquivo na origem faz a compilação falhar no SHA-256.
set -euo pipefail

alvo="${1:?informe windows-x64, macos-arm64 ou macos-x86_64}"
destino="${2:?informe a pasta de destino}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

baixar() { # url sha256 arquivo
  local url="$1" sha="$2" out="$tmp/$3"
  for tentativa in 1 2 3; do
    curl -fsSL --retry 3 -o "$out" "$url" && break
    test "$tentativa" -lt 3 || { echo "Falha ao baixar $url" >&2; exit 1; }
    sleep $((tentativa * 10))
  done
  local got
  if command -v sha256sum >/dev/null 2>&1; then got="$(sha256sum "$out" | cut -d' ' -f1)"
  else got="$(shasum -a 256 "$out" | cut -d' ' -f1)"; fi
  if [ "$got" != "$sha" ]; then
    echo "SHA-256 inesperado para $url: $got (esperado $sha)" >&2
    exit 1
  fi
}

extrair() { # zip pasta — o Git Bash dos runners de Windows não tem unzip
  if command -v unzip >/dev/null 2>&1; then unzip -q -o "$1" -d "$2"
  elif command -v 7z >/dev/null 2>&1; then 7z x -y -o"$2" "$1" >/dev/null
  else python3 -m zipfile -e "$1" "$2" 2>/dev/null || python -m zipfile -e "$1" "$2"
  fi
}

rm -rf "$destino"
mkdir -p "$destino"
case "$alvo" in
  windows-x64)
    # Gyan.dev, compilação "full shared" da versão 9.1 (GPL). ffplay não é usado.
    baixar https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-full_build-shared.zip \
      d010a19b78d5eae62dca8d4c7f195acd56dae8ed6fb85f72821edd9437da2898 ffmpeg.zip
    extrair "$tmp/ffmpeg.zip" "$tmp/x"
    base="$(find "$tmp/x" -maxdepth 1 -mindepth 1 -type d | head -1)"
    cp "$base"/bin/ffmpeg.exe "$base"/bin/ffprobe.exe "$base"/bin/*.dll "$destino/"
    cp "$base/LICENSE" "$destino/LICENSE-FFmpeg.txt"
    ;;
  macos-arm64 | macos-x86_64)
    # Martin Riedl, compilações estáticas nativas da versão 9.1 (GPL), uma por arquitetura.
    if [ "$alvo" = macos-arm64 ]; then
      baixar https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffmpeg.zip \
        1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1 ffmpeg.zip
      baixar https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffprobe.zip \
        6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd ffprobe.zip
    else
      baixar https://ffmpeg.martin-riedl.de/download/macos/amd64/1795212433_9.1/ffmpeg.zip \
        35b3d82cccc2c1d644d49d15f5e57eb913a08ef68f798042c90eecec62c51f1e ffmpeg.zip
      baixar https://ffmpeg.martin-riedl.de/download/macos/amd64/1795212433_9.1/ffprobe.zip \
        41ca7b7cba7992e33f1da3f1bf54db8ec103a4d387b1bfac3162062e8b1074ad ffprobe.zip
    fi
    extrair "$tmp/ffmpeg.zip" "$destino"
    extrair "$tmp/ffprobe.zip" "$destino"
    chmod 755 "$destino/ffmpeg" "$destino/ffprobe"
    # O macOS só executa binários arm64 assinados; a assinatura ad hoc basta dentro do app.
    if command -v codesign >/dev/null 2>&1; then
      codesign --force --sign - "$destino/ffmpeg" "$destino/ffprobe"
    fi
    cat > "$destino/LICENSE-FFmpeg.txt" <<'TXT'
FFmpeg 9.1 — https://ffmpeg.org — distribuído sob a GNU GPL versão 3 ou posterior.
Código-fonte: https://ffmpeg.org/download.html — compilação: https://ffmpeg.martin-riedl.de
TXT
    ;;
  *)
    echo "Alvo desconhecido: $alvo" >&2
    exit 2
    ;;
esac

ls -la "$destino"
