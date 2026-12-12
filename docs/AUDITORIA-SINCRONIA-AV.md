# Auditoria de tempo (clock/PTS) — prévia, WebView e FFmpeg nativo

Versão auditada: 1.13.2 → correção na 1.13.3.

## 1. Tabela comparativa

| Pipeline | Quem manda no tempo | Unidade / timebase | FPS | Origem do tempo 0 do arquivo |
|---|---|---|---|---|
| **Prévia nativa (padrão)** — imagem | Agulha (`playhead`, segundos `f64`) → `frameIndex = floor(t·rate + 1e-3)` | Inteiro de quadros em `rate = round(project.fps)` | **CFR forçado** pelo filtro `fps=` (VFR vira CFR por PTS, sem acumular erro) | 1º quadro de **vídeo** (`setpts=PTS-STARTPTS`, `-ss origin + (v_start − fmt_start)`) — `media.rs::exact_frame_args` |
| **Prévia nativa** — som | `<audio>.currentTime` da cópia M4A (`prepare_audio`) é o **relógio mestre** (`usePlaybackEngine.ts::advanceFromAudio`) | Segundos `f64` do player; saída com latência de sink | — | **1º sample de áudio** (ffmpeg desloca o contêiner por `−fmt_start`) |
| **WebView** (compatibilidade) | `<video>` decodifica imagem e som juntos; `requestVideoFrameCallback.mediaTime` ou `currentTime` | Segundos `f64` | VFR nativo, quadro apresentado quando decodificado | Definido pelo próprio WebKit/GStreamer |
| **Exportação FFmpeg** | Grade fixa: quadro `i` = `start + i/fps` | Inteiros: quadros; áudio em `adelay` ms + `atrim` s | CFR | Vídeo: `export_decoder_*` (mesma `exact_frame_args`); áudio: `atrim=start=trimStart` no arquivo original |

## 2. Cortes e offsets

| Item | Prévia nativa | WebView | Exportação |
|---|---|---|---|
| `start_time` do vídeo | Compensado (`video_start_offset`) | Interno do player | Compensado (mesma função) |
| `start_time` do áudio / priming AAC | **Não compensado na cópia de áudio** (defeito) | Interno do player | `atrim` no arquivo original: ok |
| Trim / in-out | `mediaTimeFor = trimStart + (t − start)·speed` | idem | `mediaTime()` + `atrim` | 
| Seek | Decoder reinicia 3–12 quadros antes e descarta até o índice exato (preciso) | `currentTime = alvo + 1 ms` | Decoder sequencial exato |
| Latência de saída de áudio | **Não descontada** no caminho sem DSP (`delay = 0`) | Interna | n/a |
| Tolerância de deriva das trilhas secundárias | 90 ms | 85 ms | n/a |

## 3. Causa raiz

1. **Origem de tempo diferente entre imagem e som (determinístico).** A imagem usa como zero o 1º quadro de vídeo; a cópia de áudio usa como zero o 1º sample de áudio. Em `usePlaybackEngine.ts` o áudio é buscado em `mediaTimeFor(clip, t)` sem somar a diferença `audio_start − video_start`. Medido com flash+bipe simultâneos no FFmpeg: erro de **+21 ms** (priming AAC em MKV comum), **−154 ms** (vídeo iniciando depois do áudio) e **+76 ms** (áudio iniciando depois). Arquivos de gravadores de tela/OBS e celulares têm essa diferença.
   - Onde diverge: `media.rs::prepare_audio` (não alinhava) × `media.rs::exact_frame_args` (alinhava só o vídeo).
2. **Relógio mestre sem latência de saída.** `advanceFromAudio` leva a agulha a `audio.currentTime`, que é a posição *decodificada*, adiantada em relação ao som ouvido pelo atraso do sink (PipeWire/Pulse/Bluetooth: 40–200 ms). A imagem aparece adiantada. Só o caminho com DSP usava `audioEngine.getOutputDelay`.
3. **Tolerância larga (90 ms)** nas trilhas secundárias: deriva visível sem correção.

Não são causa: o `fps=` (segue PTS, não acumula), nem o cálculo de índice (`floor(t·rate)`), verificados por testes existentes (`output_frame_j_is_source_frame_origin_plus_j`).

## 4. Fonte única da verdade

Regra: **o tempo 0 de qualquer mídia é o primeiro quadro de vídeo** (e o primeiro sample, em áudio puro). Todo pipeline converte para isso na entrada.

- Imagem: já seguia a regra.
- Cópia de áudio (1.13.3): `prepare_audio` aplica `audio_align_filter(audio_start − video_start)` — `adelay` (silêncio) se o áudio começa depois, `atrim` se começa antes, sempre terminando em `asetpts=PTS-STARTPTS`. A cópia passa a ter a mesma origem do vídeo e o cache é invalidado (`audio-v3`).
- Latência de saída: ajuste `Configurações › GPU & Memória › Latência do áudio` (0–400 ms) somado ao do grafo DSP.
- Deriva das trilhas secundárias: mantida em 90 ms (a redução para 45 ms foi desfeita por não ter sido comprovada e poder gerar buscas repetidas de áudio).

Próximos passos sugeridos (não incluídos): guardar os tempos em ticks inteiros (`i64` em 1/90000 s) no modelo do projeto e no IPC, para eliminar o `f64` nas comparações de `landedOn`/`frameIndex`; medir a latência de saída automaticamente.

## 5. Como medir (reproduzível)

Gere um arquivo com flash e bipe no mesmo instante, passe a cópia de áudio e compare a posição do bipe com a do flash (script no histórico da correção 1.13.3: erro 0 ms nos três casos acima).

## 6. Testes no app real (Xvfb + WebDriver, áudio como relógio mestre)

Timeline com MKV 30 fps, MP4 25 fps, MP4 60 fps VFR e MKV 29,97 fps, otimização "Sempre":
cortes entre arquivos diferentes, saltos da agulha com play, pausa/retomada, clipe subindo para
outra track e voltando — imagem do clipe correto em ambos os motores; após um salto, a imagem
anterior permanece por ~1 quadro de desenho (até ~100 ms) antes da nova. A tela preta relatada
no BigLinux (AMD/VA-API, PipeWire) não se reproduziu aqui: use `GCP_DEBUG=1` para coletar o registro.

## 7. Mixer nativo da prévia (modelo filmCraft/Drift)

O `<audio>` deixou de ser o relógio no modo nativo. O som da timeline é mixado pelo FFmpeg com o mesmo grafo da exportação (`build_audio_graph_mode`), a partir da agulha, e tocado pela placa via `cpal` (`src-tauri/src/preview_audio.rs`).

- **Relógio:** quadros entregues à placa menos a latência informada pelo driver (`OutputCallbackInfo`: playback − callback, média móvel). O frontend (`src/lib/previewMixer.ts`) extrapola com `performance.now()`, corrige 10% do erro por quadro, salta se o erro passa de 0,25 s e nunca volta atrás.
- **Falta de dados:** se o FFmpeg atrasar, a placa toca silêncio e o mesmo trecho é descartado depois, então o relógio não escorrega.
- **Pré-rolagem:** play e saltos preparam o som com `hold` e só liberam (`preview_audio_go`) quando o quadro da posição está pronto (até 0,5 s; sem som em 1,5 s, segue no relógio de parede).
- **Edição durante o play:** a mixagem recomeça da agulha 150 ms depois da última mudança, sem parar o relógio.
- **Achados ao testar:** o `alimiter` final atrasava 5 ms (agora `latency=1`), e no FFmpeg 6 o `adelay` solta o silêncio inicial sem PTS, o que deixava o `amix` sem fim. Na prévia, o atraso vem do carimbo de tempo, com `aresample` preenchendo o silêncio.
- **Teste:** `preview_mix_starts_at_the_needle_with_the_beep_on_time` coloca o bipe de um MKV com vídeo 0,133 s atrasado e áudio com priming AAC (−0,021 s). Com trim 0,5 ele cai em 0,367 s e com início 0,25 em 0,917 s, ambos com erro abaixo de 1 ms.
- **No app (Xvfb + PulseAudio):** latência medida estável em 76–81 ms. A agulha nunca volta, a pausa preserva a posição exata, e saltos e cortes C→D→E ficam corretos, salvo o quadro anterior mantido durante a pré-rolagem.

## 8. Revisão 1.14.0 — áudio separado, formatos misturados e exportação direta

Medido no app real (WebKitGTK, AMD/VA-API, PipeWire) com `tests/desktop/bench.mjs`:

- **Prévia** (`GCP_BENCH_SCRIPT=av-sync.js`): MP4 H.264 30 fps, MKV AV1 24 fps, MP4 vertical 25 fps com áudio deslocado no contêiner, MKV HEVC 60 fps/Opus e MKV AV1 4K, com play contínuo, pausa e retomada, saltos para frente e para trás com play, arrasto leve da agulha e reprodução do início ao fim.
  - **Defeito encontrado:** o clipe de áudio separado (*Separar áudio*) tocava o arquivo de vídeo num segundo `<video>`. Cada busca decodificava imagem; em AV1/4K/MKV a busca durava mais que o clipe, e o som ficava mudo ou até 2,9 s atrasado.
  - **Correção:** o som separado toca da cópia só de áudio (`audioPath`, já alinhada ao primeiro quadro), preparada no momento em que o áudio é separado; até ela existir, um `<audio>` do próprio arquivo.
  - **Depois:** A/V do áudio separado em 3 ms de média (p95 30 ms; atravessando corte 0 ms, após pausa 6 ms, após arrasto −9 ms).
- **Exportação** (`GCP_BENCH_SCRIPT=export-formats.js` + `tests/desktop/av-offsets.py`): os mesmos formatos com flash e bipe simultâneos, exportados pelo caminho direto, sob um título (compositor) e com áudio separado. Som − imagem = 0 ms em todos os flashes, nos três modos; o deslocamento real de 80 ms do arquivo vertical é preservado.
- **Busca exata do FFmpeg** (`exact_frame_args`): o tempo passa a ser contado a partir do instante pedido, e não do primeiro quadro depois da busca, mantendo a cadência de uma leitura contínua. Teste: `starting_mid_clip_matches_a_continuous_read`.
