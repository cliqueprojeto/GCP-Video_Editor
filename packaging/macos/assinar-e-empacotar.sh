#!/usr/bin/env bash
# Assina o .app com identidade estável e gera o .dmg.
#
# Uso: packaging/macos/assinar-e-empacotar.sh <App.app> <Entitlements.plist> <saida.dmg>
#
# Sem certificado pago, a assinatura ad hoc identifica o app pelo hash do binário, que muda a cada
# versão: o macOS trataria cada atualização como outro programa e as permissões se perderiam.
# O requisito fixo pelo identificador mantém microfone e câmera liberados depois de atualizar.
set -euo pipefail

app="${1:?informe o .app}"
entitlements="${2:?informe o Entitlements.plist}"
dmg="${3:?informe o .dmg de saída}"
aqui="$(cd "$(dirname "$0")" && pwd)"
id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")"
nome="$(basename "$app" .app)"

xattr -cr "$app"
codesign --force --sign - --options runtime --entitlements "$entitlements" \
  --identifier "$id" -r="designated => identifier \"$id\"" "$app"
"$aqui/conferir-permissoes.sh" "$app"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
ditto "$app" "$tmp/$nome.app"
ln -s /Applications "$tmp/Applications"
mkdir -p "$(dirname "$dmg")"
rm -f "$dmg"
# O hdiutil falha de vez em quando com "Resource busy" nos runners.
for tentativa in 1 2 3 4; do
  hdiutil create -volname "$nome" -srcfolder "$tmp" -ov -format UDZO "$dmg" && break
  test "$tentativa" -lt 4 || exit 1
  sleep $((tentativa * 10))
done
echo "Pronto: $dmg"
