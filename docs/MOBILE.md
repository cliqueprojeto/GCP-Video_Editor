# Android — Permissões, Assinatura do APK e Atualizações Diretas

Este guia documenta como o **GCP-Video Editor** funciona no Android: permissões em tempo de execução, assinatura permanente do APK e atualizações diretas por dentro do aplicativo, sem depender de lojas de aplicativos.

---

## 1. Permissões no Android

O **GCP-Video Editor** solicita somente as permissões necessárias para edição de vídeo, narração ao vivo e atualizações locais:

| Recurso | Permissão Android | Quando é usada |
|---|---|---|
| **Narração ao vivo** | `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` | Gravação de voz diretamente na linha do tempo (microfone interno, headset ou interface USB-C). |
| **Captura de câmera** | `CAMERA` | Captura direta de fotos ou clipes para o projeto (opcional; funciona normalmente em aparelhos sem câmera). |
| **Importar mídia (Android 13+)** | `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, `READ_MEDIA_IMAGES` | Acesso aos vídeos, músicas e imagens do aparelho para montar projetos. |
| **Importar mídia (Android 7–12)** | `READ_EXTERNAL_STORAGE` (até API 32) | Leitura de arquivos de mídia em versões anteriores do Android. |
| **Notificações (Android 13+)** | `POST_NOTIFICATIONS` | Avisos de conclusão de exportação longa e disponibilidade de atualização. |
| **Manter tela ativa** | `WAKE_LOCK` | Evita interrupção durante renderizações ou downloads de atualização. |
| **Atualização direta** | `REQUEST_INSTALL_PACKAGES` | Permite que o próprio aplicativo abra o instalador do Android para atualizar o APK por cima da versão atual. |

Na primeira abertura (ou em **Configurações › Permissões**), o app usa a ponte nativa `GcpNative.requestPermissions()` para pedir de uma só vez todas as permissões pendentes e atualiza automaticamente a interface via `window.__gcpPermissionsUpdated`.

Além disso, o `MainActivity.kt` libera automaticamente `RESOURCE_AUDIO_CAPTURE` e `RESOURCE_VIDEO_CAPTURE` na WebView, para que o gravador de narração ao vivo funcione sem bloqueios extras.

---

## 2. Retrato, Paisagem e "Abrir com / Compartilhar"

- **Tela cheia em Retrato e Paisagem**: o app usa modo *edge-to-edge* com `WindowInsetsCompat` e `onConfigurationChanged`, injetando `--safe-t`, `--safe-b`, `--safe-l`, `--safe-r`, `--kb` e `--orientation` no CSS sem recarregar a linha do tempo ao girar o aparelho.
- **Compartilhar direto da Galeria**: o manifesto declara `ACTION_VIEW`, `ACTION_SEND` e `ACTION_SEND_MULTIPLE` para `video/*`, `audio/*`, `image/*` e `.gcpvid`. Os arquivos recebidos são resolvidos para o cache seguro do app e enviados imediatamente para a linha do tempo via `GcpNative.takePendingFiles()` e `window.__gcpOpenFiles`.

---

## 3. Assinatura permanente do APK (Keystore)

O Android só permite instalar uma versão nova **por cima** da anterior (preservando projetos, configurações e chaves de API) quando os dois APKs são assinados com o **mesmo certificado digital** — mesmo fora da Google Play.

O workflow [`.github/workflows/release.yml`](../.github/workflows/release.yml) suporta **três modos de assinatura**, avaliados nesta ordem:

### Opção A — Segredos Base64 no GitHub Actions (recomendado)

1. Gere a keystore permanente uma única vez na sua máquina:
   ```bash
   keytool -genkeypair -v \
     -keystore gcp-video-editor-release.jks \
     -storetype PKCS12 \
     -alias gcpvideoeditor \
     -keyalg RSA -keysize 2048 -validity 10000 \
     -dname "CN=GCP-Video Editor, OU=Gestao Cultural Pro, O=Bruno Albertini, C=BR"
   ```
2. Converta o arquivo para Base64:
   ```bash
   base64 -w 0 gcp-video-editor-release.jks
   ```
3. Cadastre em **Settings › Secrets and variables › Actions › New repository secret**:
   - `ANDROID_KEYSTORE_BASE64`: saída Base64 da keystore.
   - `ANDROID_KEYSTORE_PASSWORD`: senha da keystore.
   - `ANDROID_KEY_ALIAS`: `gcpvideoeditor`.
   - `ANDROID_KEY_PASSWORD`: senha da chave (igual à da keystore em PKCS12).

### Opção B — Keystore criptografada no repositório (`release.keystore.enc`)

1. Criptografe a keystore com AES-256-CBC + PBKDF2:
   ```bash
   openssl enc -aes-256-cbc -pbkdf2 -iter 200000 \
     -in gcp-video-editor-release.jks \
     -out packaging/android/release.keystore.enc
   ```
2. Faça commit apenas do arquivo `packaging/android/release.keystore.enc` (nunca do `.jks` em texto puro!).
3. Cadastre o segredo **`ANDROID_KEY_PASSPHRASE`** no GitHub Actions com a mesma senha.

### Opção C — Fallback automático de assinatura

Caso nenhum dos segredos acima esteja configurado, o workflow gera automaticamente uma chave de release válida (RSA-2048, PKCS12) e assina o APK com `zipalign -p -f 4` + `apksigner` — garantindo que o APK publicado seja **sempre validamente assinado e instalável**. Nesse modo de fallback, porém, cada nova compilação terá um certificado diferente, exigindo desinstalar antes de atualizar.

> **Importante:** guarde uma cópia da keystore e das senhas em um gerenciador de senhas seguro fora do GitHub. Se a chave permanente for perdida, os usuários precisarão reinstalar o app uma única vez ao migrar para uma nova chave.

---

## 4. Atualizações diretas dentro do app (sem loja)

1. O aplicativo consulta a última versão publicada no GitHub Releases.
2. Ao tocar em **Atualizar**, o `GcpNative.updateApk(url, sha256)` baixa o APK assinado para o cache privado do app exibindo progresso em tempo real (`window.__gcpUpdate`).
3. O hash **SHA-256** do arquivo baixado é comparado com o arquivo `.sha256` oficial da release; se houver qualquer divergência, o arquivo é descartado automaticamente.
4. Na primeira vez, o Android abre a tela **"Instalar apps desconhecidos"** para autorizar o GCP-Video Editor (`ACTION_MANAGE_UNKNOWN_APP_SOURCES`). Ao retornar ao app, a instalação continua automaticamente.
5. O instalador do sistema é aberto via `FileProvider` (`br.com.gestaoculturalpro.videoeditor.fileprovider`) e substitui o aplicativo **por cima**, mantendo todos os projetos intactos.

---

Autor: **Bruno Albertini | Gestão Cultural Pro** (<https://www.gestaoculturalpro.com.br>)
