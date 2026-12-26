#!/usr/bin/env bash
# Confere se um .app está pronto para pedir (e manter) microfone e câmera no macOS.
#
# Uso: packaging/macos/conferir-permissoes.sh "/Applications/GCP-Video Editor.app"
set -uo pipefail

app="${1:?informe o .app}"
info="$app/Contents/Info.plist"
falhas=0
ok() { echo "ok     $1"; }
falha() { echo "FALHA  $1"; falhas=$((falhas + 1)); }

id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$info")" || exit 2
echo "$app ($id)"

for chave in NSMicrophoneUsageDescription NSCameraUsageDescription; do
  if [ -n "$(/usr/libexec/PlistBuddy -c "Print :$chave" "$info" 2>/dev/null)" ]; then ok "$chave"
  else falha "$chave ausente: o macOS nega sem perguntar"; fi
done

if codesign --verify --deep --strict "$app" 2>/dev/null; then ok "assinatura íntegra"
else falha "assinatura inválida"; fi

# Com hardened runtime, microfone e câmera exigem entitlements próprios.
detalhes="$(codesign -dv "$app" 2>&1)"
if grep -q 'flags=.*runtime' <<<"$detalhes"; then
  direitos="$(codesign -d --entitlements - --xml "$app" 2>/dev/null)"
  for direito in com.apple.security.device.audio-input com.apple.security.device.camera; do
    if grep -q "<key>$direito</key><true/>" <<<"$(tr -d '\n\t ' <<<"$direitos")"; then ok "$direito"
    else falha "$direito ausente: hardened runtime bloqueia o acesso"; fi
  done
else
  ok "sem hardened runtime (entitlements dispensados)"
fi

requisito="$(codesign -d -r- "$app" 2>&1 | sed -n 's/^.*designated => //p')"
case "$requisito" in
  *cdhash*) falha "identidade presa ao hash: cada atualização perde as permissões" ;;
  *"identifier \"$id\""*) ok "identidade estável entre versões" ;;
  *) falha "requisito inesperado: $requisito" ;;
esac

[ "$falhas" -eq 0 ] || { echo "$falhas problema(s)."; exit 1; }
