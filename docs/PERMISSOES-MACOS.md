# Permissões do macOS nos aplicativos GCP (Intel e Apple Silicon)

Guia para fazer microfone, câmera e outras permissões funcionarem de forma direta em qualquer programa: Tauri, Electron, Python (PyInstaller) ou Swift. Foi escrito a partir do problema corrigido no GCP-Video Editor 1.15.0 e vale igual para Macs Intel e Apple Silicon.

## O problema

Sintomas comuns:

- o app nunca pergunta pelo microfone ou pela câmera;
- o app não aparece em *Ajustes do Sistema → Privacidade e Segurança*, então não há chave para ligar;
- a permissão é dada, mas some a cada atualização.

São quatro causas independentes. Se uma delas ficar de fora, o problema continua.

| # | Causa | Efeito |
|---|---|---|
| 1 | Falta o texto de uso no `Info.plist` | O macOS nega sem perguntar, ou encerra o app quando ele pede acesso |
| 2 | *Hardened runtime* ligado sem os *entitlements* | O macOS nega mesmo com o texto de uso |
| 3 | Identidade presa ao hash (`cdhash`) na assinatura ad hoc | Cada versão é vista como outro programa e perde as permissões |
| 4 | O app não pede pela API nativa, ou não trata a recusa | A pessoa fica sem saber onde liberar |

## Diagnóstico em um comando

O script [`packaging/macos/conferir-permissoes.sh`](../packaging/macos/conferir-permissoes.sh) serve para qualquer `.app`:

```bash
packaging/macos/conferir-permissoes.sh "/Applications/Nome do App.app"
```

Resultado na versão 1.14.0 do GCP-Video Editor, antes da correção:

```text
FALHA  NSMicrophoneUsageDescription ausente: o macOS nega sem perguntar
FALHA  NSCameraUsageDescription ausente: o macOS nega sem perguntar
ok     assinatura íntegra
FALHA  com.apple.security.device.audio-input ausente: hardened runtime bloqueia o acesso
FALHA  com.apple.security.device.camera ausente: hardened runtime bloqueia o acesso
FALHA  identidade presa ao hash: cada atualização perde as permissões
```

O script exige microfone e câmera. Se o seu app usa só um dos dois, retire o outro das duas listas do script.

## Passo 1: textos de uso no Info.plist

Declare só o que o app usa. O texto aparece na pergunta do macOS, então diga para que serve.

```xml
<key>NSMicrophoneUsageDescription</key>
<string>O NOME DO APP usa o microfone para gravar a sua voz.</string>
<key>NSCameraUsageDescription</key>
<string>O NOME DO APP usa a câmera para gravar vídeos.</string>
```

| Recurso | Chave |
|---|---|
| Microfone | `NSMicrophoneUsageDescription` |
| Câmera | `NSCameraUsageDescription` |
| Som do sistema | `NSAudioCaptureUsageDescription` |
| Controlar outros apps (AppleScript) | `NSAppleEventsUsageDescription` |
| Mesa, Documentos, Downloads | `NSDesktopFolderUsageDescription`, `NSDocumentsFolderUsageDescription`, `NSDownloadsFolderUsageDescription` |
| Discos externos e de rede | `NSRemovableVolumesUsageDescription`, `NSNetworkVolumesUsageDescription` |

Gravação de tela, Acessibilidade e Monitoramento de Entrada são liberados nos Ajustes e não dependem de texto de uso.

Onde colocar:

| Tecnologia | Lugar |
|---|---|
| Tauri 2 | `src-tauri/Info.plist` (mesclado sozinho ao app) |
| Electron (electron-builder) | `mac.extendInfo` |
| PyInstaller | `info_plist={...}` dentro de `BUNDLE(...)` no `.spec` |
| Swift / Xcode | `Info.plist` do alvo |

## Passo 2: entitlements

São necessários quando o app é assinado com *hardened runtime* (`codesign --options runtime`). **Tauri e electron-builder ligam essa opção por padrão.**

`Entitlements.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.security.device.audio-input</key>
	<true/>
	<key>com.apple.security.device.camera</key>
	<true/>
</dict>
</plist>
```

- **Tauri:** em `tauri.conf.json`, `"bundle": { "macOS": { "signingIdentity": "-", "entitlements": "Entitlements.plist" } }`.
- **Electron:** `mac.entitlements` e `mac.entitlementsInherit`. O Electron precisa também de `com.apple.security.cs.allow-jit` e, com assinatura ad hoc, de `com.apple.security.cs.disable-library-validation`.
- **PyInstaller:** o GCP Capture Studio assina sem *hardened runtime* e por isso dispensa este passo. Se ligar a opção, inclua `com.apple.security.cs.disable-library-validation` para carregar as bibliotecas do Python.

## Passo 3: assinatura com identidade estável

Sem certificado Apple, a assinatura ad hoc (`-`) identifica o app pelo hash do executável. Como o hash muda a cada versão, a permissão concedida não vale para a versão seguinte. A solução é fixar o requisito no identificador do app, como **última** etapa antes de gerar o `.dmg`:

```bash
APP="dist/Nome do App.app"
ID="br.com.gestaoculturalpro.nomedoapp"
codesign --force --sign - --options runtime --entitlements Entitlements.plist \
  --identifier "$ID" -r="designated => identifier \"$ID\"" "$APP"
codesign -d -r- "$APP"
```

O último comando deve mostrar `designated => identifier "br.com..."`, sem `cdhash`.

Cuidados:

- Assine antes os executáveis internos (FFmpeg, bibliotecas) e por último o `.app`.
- Não altere nada dentro do `.app` depois de assinar.
- **Nunca mude o identificador do app** entre versões: para o macOS, seria outro programa.
- O [`assinar-e-empacotar.sh`](../packaging/macos/assinar-e-empacotar.sh) faz a assinatura, a conferência e o `.dmg`. No Tauri, compile com `--bundles app` e rode o script depois, porque o `.dmg` do Tauri sai com a identidade presa ao hash.

**Limite desta solução:** um requisito só pelo identificador não prova quem fez o app. Outro programa instalado no mesmo Mac que use o mesmo identificador herdaria as permissões. O caminho mais seguro é o certificado *Developer ID* da Apple (conta paga), que também elimina o aviso de segurança no primeiro uso. Com ele, use a identidade do certificado em `--sign` e retire o `-r=`.

## Passo 4: pedir pela API nativa

| Estado | O que o botão faz |
|---|---|
| Ainda não perguntado | **Permitir**: chama a API nativa e o macOS mostra a pergunta |
| Recusado | **Abrir Ajustes**: abre a tela exata, porque o macOS não pergunta duas vezes |
| Permitido | Mostra "Permitido", sem botão |

Regras que fazem diferença:

1. **Pergunte antes de abrir os Ajustes.** O app só entra na lista de Microfone ou Câmera depois do primeiro pedido.
2. **Leia o estado do sistema**, nunca uma resposta guardada pelo app. Consulte a cada 1 a 2 segundos enquanto a janela estiver aberta.
3. **Confira se o texto de uso existe antes de pedir.** Sem ele, o macOS encerra o processo.
4. Peça no momento do uso (ao abrir a gravação) e também numa janela inicial.
5. O pedido de **notificações** é um aviso pequeno no canto da tela, que some em poucos segundos e conta como recusa. Diga à pessoa onde olhar antes de pedir.
6. No Tauri, o microfone só chega à página com a janela em foco. Em segundo plano, o pedido fica pendente até a pessoa voltar ao app.
7. Gravação de tela costuma valer só depois de reabrir o app. Ofereça um botão para isso.

### Rust / Tauri

O módulo pronto é [`src-tauri/src/permissions.rs`](../src-tauri/src/permissions.rs) (crates `objc2`, `block2` e `objc2-foundation`). Copie o arquivo, registre os comandos no `invoke_handler` e chame:

```ts
const estado = await invoke('permission_status');
await invoke('permission_request', { kind: 'mic' });
await invoke('permission_open_settings', { kind: 'mic' });
```

A janela pronta em React é [`src/components/PermissionRows.tsx`](../src/components/PermissionRows.tsx), com a lógica em [`src/lib/permissions.ts`](../src/lib/permissions.ts).

### Swift

```swift
import AVFoundation

switch AVCaptureDevice.authorizationStatus(for: .audio) {   // .video para a câmera
case .authorized: break
case .notDetermined: AVCaptureDevice.requestAccess(for: .audio) { ok in /* atualizar a janela */ }
default: break   // recusado: abrir os Ajustes
}
```

### Python

Com `pyobjc-framework-AVFoundation`:

```python
from AVFoundation import AVCaptureDevice, AVMediaTypeAudio

estado = AVCaptureDevice.authorizationStatusForMediaType_(AVMediaTypeAudio)  # 0 perguntar, 2 recusado, 3 permitido
if estado == 0:
    AVCaptureDevice.requestAccessForMediaType_completionHandler_(AVMediaTypeAudio, lambda ok: None)
```

### Electron

```js
const { systemPreferences } = require('electron');

systemPreferences.getMediaAccessStatus('microphone');      // 'not-determined' | 'granted' | 'denied'
await systemPreferences.askForMediaAccess('microphone');   // ou 'camera'
```

### Endereços das telas dos Ajustes

Abra com `open "<endereço>"`. O começo é sempre `x-apple.systempreferences:com.apple.preference.security?`.

| Permissão | Final |
|---|---|
| Microfone | `Privacy_Microphone` |
| Câmera | `Privacy_Camera` |
| Gravação de tela | `Privacy_ScreenCapture` |
| Acessibilidade | `Privacy_Accessibility` |
| Monitoramento de entrada | `Privacy_ListenEvent` |
| Arquivos e pastas | `Privacy_FilesAndFolders` |

Notificações, no macOS 13 ou mais novo: `x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=IDENTIFICADOR`.

## Passo 5: testar

Teste o `.app` instalado em Aplicativos. Um executável aberto pelo Terminal ou pelo editor de código usa as permissões **do Terminal**, e o resultado engana.

Para repetir o teste como se fosse a primeira vez, zere as respostas **só do seu app**:

```bash
tccutil reset Microphone br.com.gestaoculturalpro.nomedoapp
```

```bash
tccutil reset Camera br.com.gestaoculturalpro.nomedoapp
```

Nunca use `tccutil reset` sem o identificador: ele apaga a permissão de todos os programas do Mac.

Roteiro:

1. Clicar em **Permitir** mostra a pergunta do macOS, com o texto do Passo 1.
2. Aceitar muda o estado para "Permitido" sem reabrir o app.
3. Recusar troca o botão para **Abrir Ajustes**, e a tela aberta lista o app.
4. Instalar uma versão nova por cima mantém as permissões.

## Quem já tinha uma versão com o problema

A primeira versão corrigida tem outra identidade, então o macOS pergunta uma vez. Daí em diante, as atualizações mantêm a resposta. Se a chave aparece ligada nos Ajustes e o app continua sem acesso, o registro é da assinatura antiga: rode o `tccutil reset` do app e permita de novo.

## Lista de conferência

- [ ] Textos de uso no `Info.plist`, só do que o app usa
- [ ] Entitlements de microfone e câmera, se houver *hardened runtime*
- [ ] Assinatura com `designated => identifier "..."`, feita por último
- [ ] Identificador igual ao das versões anteriores
- [ ] Pedido pela API nativa e botão para os Ajustes depois de uma recusa
- [ ] `conferir-permissoes.sh` aprovado nos instaladores Intel e Apple Silicon

---

**Autor:** Bruno Albertini | Gestão Cultural Pro — [www.gestaoculturalpro.com.br](https://www.gestaoculturalpro.com.br)
