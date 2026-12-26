# Histórico de Versões — GCP-Video Editor

Todas as alterações relevantes do **GCP-Video Editor** são documentadas neste arquivo.
O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e [Versionamento Semântico](https://semver.org/lang/pt-BR/).

---

## [1.15.0]

- **Permissões diretas no macOS (Intel e Apple Silicon):** janela na primeira abertura e em *Configurações → Permissões* com um botão **Permitir** para microfone, câmera e notificações. O primeiro clique mostra a pergunta do macOS; depois de uma recusa, o botão abre a tela certa dos Ajustes do Sistema. O estado é lido do sistema e se atualiza sozinho.
- **Causa corrigida:** o app não declarava os textos de uso nem os *entitlements* de microfone e câmera, então o macOS negava o acesso sem perguntar.
- **Permissões mantidas entre versões:** a assinatura do app para macOS passou a ter identidade estável, conferida em cada compilação por `packaging/macos/conferir-permissoes.sh`.
- **Narração ao vivo no Mac:** pede o microfone ao abrir e, se ele estiver bloqueado, mostra o botão para liberar e continua sozinha depois.
- **Avisos do sistema** (Linux, Windows e macOS) quando há versão nova e quando a exportação pelo FFmpeg termina.
- **Windows:** o botão das permissões abre a página correspondente das Configurações.
- Guia para reaproveitar a solução em outros aplicativos: `docs/PERMISSOES-MACOS.md`.

## [1.14.0]

- **Exportação até 4× mais rápida:** trechos sem efeitos vão do decodificador direto ao codificador (FFmpeg), sem passar pela prévia; só os quadros com textos, transições, máscaras, cor, animações ou efeitos usam o compositor. 20 s em 1080p: de 18,4 s para 4,6 s.
- **Tempo estimado na exportação**, regressivo ou progressivo, com horário de término e velocidade em relação ao tempo real.
- **FFmpeg embutido nos instaladores de Windows e macOS** (nativo para Apple Silicon e Intel), testado no CI no mesmo lugar em que o instalador o coloca. O instalador sob demanda do macOS passou a baixar a versão nativa.
- **Transições nos dois lados:** mover para o outro lado (⇄), aplicar nos dois lados (⇔) ou arrastar até a outra borda, direto na timeline; troca de lado quando as duas bordas já têm transição.
- **Camadas de efeitos:** aba **Camadas** no inspetor e bloco no botão direito (toque longo no Android) com transições, VFX, cor, máscara, chroma key, animações, pan & zoom, keyframes, fundo desfocado e efeitos de áudio; editar, ocultar sem perder os ajustes, remover, ocultar ou remover todos.
- **Áudio separado sincronizado na prévia:** o som separado toca da cópia leve de áudio, preparada ao separar (antes, em AV1/4K/MKV, a busca no arquivo de vídeo podia deixar o som segundos atrasado ou mudo).
- **Leitura de quadro exata em qualquer ponto:** a busca do FFmpeg mantém a cadência de uma leitura contínua (24 → 30, 25 → 30, 29,97 → 24…), na exportação e na prévia nativa.
- Testes locais reproduzíveis: `tests/desktop/bench.mjs` (exportação, sincronia A/V da prévia e formatos misturados) e `tests/desktop/av-offsets.py` (flash e bipe no arquivo exportado).

## [1.13.3]

- **Prévia WebView como padrão** (migração automática ao atualizar); motor nativo FFmpeg segue como opção experimental.
- **Timeline acompanha a agulha** durante a reprodução, com margem de visualização.
- **Latência de áudio ajustável** em Configurações › GPU & Memória.
- **Áudio e imagem alinhados desde o primeiro quadro** (corrige 20–150 ms de atraso em arquivos de OBS, gravadores de tela e celulares).
- **Exportação:** trim de áudio contado a partir do primeiro quadro de vídeo e limitador sem atraso.
- **Clipes com FPS diferentes** ajustados ao projeto em cortes, troca de track, pausa e retomada.
- **Motor nativo experimental:** mixer de som próprio pela placa, pré-rolagem em play e saltos e troca automática para o WebView quando o FFmpeg falha.
- **Modo diagnóstico da prévia** (`GCP_DEBUG=1`).
- Auditoria em `docs/AUDITORIA-SINCRONIA-AV.md`.

## [1.13.2]

- A prévia destacada exibe os quadros do compositor do editor. O áudio e o transporte continuam no editor ao destacar ou recolher a janela.
- Na prévia nativa, o transporte acompanha o áudio quando sua posição está disponível. A decodificação de vídeo busca os quadros dessa posição e recupera atrasos sem interromper o áudio.

## [1.13.1]

- **Motor nativo de prévia estável:** pedidos antecipados de quadros ancorados na agulha (sem reiniciar o FFmpeg em loop), JPEG mais leve, decodificação limitada em telas HiDPI e compatibilidade com FFmpeg 4–8.
- **Cortes entre vídeos diferentes sem pulos:** preparação do próximo clipe 4,5 s antes com vários quadros, primeiro quadro sem `ffprobe` extra e recuperação automática se um quadro atrasar.
- **Áudio sincronizado:** clipes sem efeitos tocam direto pelo leitor do sistema, imagem nativa presa ao áudio em reprodução, remoção do desvio fixo de áudio e tolerância de ~90 ms nas trilhas secundárias.
- **Agulha precisa:** arraste da régua e da agulha com acompanhamento global do ponteiro e buscas encadeadas concluídas na posição final.
- **Mídia local no Linux:** servidor responde a `HEAD`/`OPTIONS` com CORS e intervalos, aceita discos montados e links simbólicos.

## [1.13.0]

- **Narração ao vivo com visualização do vídeo + barra estratégica:** painel flutuante não-bloqueante para configurar microfone/interface USB e barra suspensa destacada ao gravar com **Pausar / Retomar** (sincronizado com a prévia), **Parar**, medidor VU ao vivo e descarte rápido.
- **Filtros e Efeitos (VFX) fiéis em todos os sistemas:** novo motor de color grading por pixel independente do `ctx.filter` garantindo fidelidade total nos 24 filtros (Noir P&B, Sépia, Teal & Orange, Cyberpunk, Bleach Bypass, Matte etc.) e VFX (aberração cromática real, neon bloom, halftone, VHS e efeitos premium) no Linux, Windows, macOS e Android.
- **Texto escrito à mão (Giz, Pincel, Caneta, Marca-Texto) + 20 novos Textos Animados Temáticos:** animação progressiva estilo aula educativa com ferramenta animada acompanhando a escrita e controle de velocidade, além de modelos prontos para Jornalístico, Esportivo, Festas, Aberturas, Educativo e Redes Sociais.
- **18 Frames & Molduras de Vídeo:** molduras prontas e editáveis para Redes Sociais (Reels/TikTok/Shorts, Feed, YouTube/Podcast, Live), Jornalístico (Plantão com ticker, Telejornal), Esportivo (Placar, Streamer/Gamer), Festas (Balada Neon, Casamento Dourado, Aniversário), Educativo (Quadro Negro, Quadro Branco, Corporativo) e Cinema (2.39:1, Visor REC 4K, Polaroid, PiP).
- **12 Botões Animados (Like, Dislike, Inscreva-se, Sininho & Combo Creator) + Cores + Captura de Atalhos + Desenho Progressivo nas Formas + Áudio Contextual:** botões com cores e paletas personalizáveis, captura ao vivo de teclas pelo teclado, opção de animar formas desenhando aos poucos na tela com controle de velocidade e 7 novos efeitos sonoros contextuais inseridos automaticamente em sincronia.
- **Sincronizar Áudio, Separar Áudio e Marcadores:** alinhamento A/V por correlação normalizada de espectro (inclusive em clipes curtos e áudio separado do mesmo vídeo), remoção da onda/espectro do clipe de vídeo ao separar o áudio e faixa dedicada para rótulos de marcadores acima das trilhas.
- **Auto-Ducking e Normalizar Volume (-14 LUFS) ativos no preview e na exportação FFmpeg.**
- **Estúdio de IA aprimorado + Corte de Silêncio separado na trilha de áudio:** novo painel dedicado para remover silêncios somente na trilha de Áudio/Narração (mantendo o vídeo intacto) ou em Vídeo + Áudio preservando vídeos sem som/separados, comandos de sincronização/separação de áudio e rastreamento de objetos com extração nativa FFmpeg e detecção honesta de objetos ausentes.

## [1.12.0]

- Prévia sem tela preta quando o decodificador atrasa; prévia encaixada e janela destacada ao mesmo tempo, com decodificadores separados por janela; cópia de edição automática para vídeos acima de 1080p ou 30 fps.
- Troca de proporção com reenquadramento automático: Inteligente (centraliza no assunto), Preencher, Encaixar, Fundo desfocado ou Manter.
- Guias verticais de alinhamento e magnetismo por pixels entre bordas de clipes, agulha, marcadores e pontos de entrada e saída, também ao aparar (Alt desativa).
- Grade da timeline (sem grade, normal, fina, por quadro) e formatos de tempo (mm:ss:ff, hh:mm:ss:ff, segundos, quadros).
- Marcadores com nome e cor editáveis e navegação da agulha entre marcadores (Alt + ← / →).

## [1.11.0]

- Novo motor de prévia nativo: um decodificador FFmpeg por vídeo, cada um em sua própria thread, entrega o quadro exato da agulha no tamanho da prévia. Arrastar com o play rodando, voltar e atravessar cortes entre arquivos diferentes não congela mais a imagem, com qualquer quantidade de clipes.
- O primeiro quadro do próximo corte é preparado antes da passagem, e decodificadores fora de cena são liberados automaticamente.
- Busca pausada exata, inclusive em vídeos com poucos quadros-chave.
- Áudio do play a partir de uma cópia leve preparada em segundo plano, sincronizado ao relógio da prévia com correção contínua.
- Cópia de edição automática em segundo plano para HEVC, ProRes, MKV com quadros-chave espaçados e formatos pesados.
- Exportação: corrigida a duplicação do primeiro quadro (e o atraso de um quadro) em MKV e MP4 com áudio AAC.
- Configurações › Hardware › Motor da prévia permite voltar ao motor de compatibilidade (WebView).

## [1.10.0]

- Na abertura, escolha um projeto recente, abra um arquivo `.gcpvid` ou crie um projeto. Se houver alterações pendentes ao fechar, escolha **Salvar**, **Descartar alterações** ou **Cancelar**. Sessões interrompidas aparecem como recuperação.

- A prévia avança pelos cortes enquanto prepara o próximo arquivo. O transporte percorre o projeto inteiro e usa os pontos de entrada e saída para delimitar exportações.
- A agulha interpola entre quadros durante a reprodução e retoma o play depois de um arraste preciso.
- O botão direito oferece etiquetas de cor para distinguir clipes e abre os ajustes de cor da imagem.
- A régua tem marcadores com guias verticais. Adicione com **M** ou pelo menu e remova com **Delete** no marcador em foco ou pelo botão direito.
- As ondas de áudio mostram o trecho correspondente a cada corte. Ajuste o zoom vertical pelo controle da timeline ou com **Alt + ↑/↓**.

## [1.9.0]

- A timeline renderiza a região visível e consolida os eventos de arraste e trim por quadro. A prévia consulta apenas os clipes ativos ou próximos.
- Durante a reprodução, uma camada de vídeo secundária pode entrar assim que carrega, enquanto as camadas prontas continuam. A recuperação de uma busca pausada exige um quadro no tempo solicitado.
- Formas, ícones e stickers ganham seleção, arraste, alças de escala e rotação e inversão horizontal e vertical diretamente na prévia.
- O editor aciona a tela cheia pela janela nativa no desktop e pela API do navegador na web. Saia com Esc ou pelo botão na prévia.
- As configurações mostram as placas detectadas, o renderizador WebGL e os encoders do FFmpeg verificados por codificação. O VA-API testa vários dispositivos em máquinas híbridas.
- O atualizador distingue instalações avulsas dos pacotes de distribuição no Linux e reabre o aplicativo depois de substituir a cópia portátil. A compilação Android verifica o certificado de assinatura do canal oficial.

## [1.8.0] — 2026-12-07

- **Exportação corrigida:** no desktop, o vídeo podia sair preto, só com efeitos, máscaras e textos. Agora cada clipe é lido pelo FFmpeg direto do arquivo original, com qualidade total. No macOS, os vídeos do protocolo local voltam a abrir na exportação.
- **Exportação muito mais rápida no desktop:** o FFmpeg lê cada clipe em sequência, já no tamanho final, e prepara os próximos quadros enquanto o atual é montado, sem uma busca por quadro. O próximo clipe começa a ser lido antes do corte, vários quadros são compactados ao mesmo tempo e o x264/x265 usa uma predefinição mais rápida.
- **Exportar o projeto inteiro ou só a seleção:** a janela de exportação oferece **Projeto inteiro** (padrão), **Seleção** e **Entrada → Saída**. Na seleção, os trechos dos clipes selecionados são unidos em sequência.
- Botão direito no clipe: **Exportar este trecho** / **Exportar seleção**. Botão direito na régua ou na trilha: **Exportar clipes selecionados** e **Exportar trecho entrada → saída**.

## [1.7.3] — 2026-12-06

- A reprodução segue de um vídeo para o próximo na linha do tempo, mesmo quando são arquivos diferentes. Antes, a prévia podia parar em tela preta no início do clipe seguinte e só continuava depois de pausar e dar play de novo.
- Vídeos inteiros em sequência: ao chegar ao fim de um arquivo, a prévia segue para o próximo clipe em vez de recomeçar o mesmo vídeo escondido com a agulha parada no último quadro (macOS).
- O próximo vídeo é preparado antes do corte e já começa a tocar ao chegar nele, também no Linux (WebKitGTK/GStreamer).
- Se um vídeo demorar para entregar o primeiro quadro, a prévia o reinicia sozinha e a agulha não congela.
- A agulha da linha do tempo para sempre em um quadro exato do projeto, ao arrastar, clicar ou avançar quadro a quadro (← / →), sem acumular desvio.
- Segure **Shift** enquanto arrasta a agulha para o ajuste fino: o movimento fica 8 vezes mais lento e preciso.
- O zoom da linha do tempo vai até o nível de quadro (até 1600 px por segundo). A régua mostra minutos, segundos e quadros, com uma marca por quadro quando há espaço.
- Durante o arraste, a agulha mostra o timecode e o número do quadro.
- A prévia exibe exatamente o quadro indicado pela agulha, sem cair no quadro anterior por arredondamento de tempo do arquivo.
- Botão direito nas trilhas: selecionar os clipes, renomear, silenciar, solo, ocultar, bloquear, mudar a altura, fechar espaços vazios, mover a trilha para cima ou para baixo, criar uma nova trilha do mesmo tipo, remover os clipes ou excluir a trilha. Com várias trilhas selecionadas, as opções valem para todas de uma vez.
- Clique duplo no nome da trilha para renomear.
- Botão direito na régua e no espaço vazio das trilhas: mover a agulha, adicionar marcador, definir pontos de entrada e saída, aproximar até os quadros e ajustar o projeto à tela.
- O menu genérico do navegador (Voltar, Avançar, Recarregar) não aparece mais no editor. Ele continua disponível só nos campos de texto, para recortar, copiar e colar.
- Máscaras, efeitos e transições com vários vídeos: uma segunda camada de vídeo (cópia com máscara, vídeo sobre vídeo ou efeito sobre o vídeo) que ainda está carregando não congela mais a prévia inteira. As outras camadas continuam sendo desenhadas até ela ficar pronta.
- Na exportação, cada camada recebe o próprio quadro mesmo quando o mesmo arquivo aparece em duas trilhas ao mesmo tempo, como numa cópia com máscara sobre o vídeo original. Antes, as duas camadas podiam sair com o mesmo quadro e o recorte ficava errado.
- Em computadores lentos, a recuperação de travamentos espera o vídeo terminar de carregar em vez de reiniciá-lo.

## [1.7.2] — 2026-12-06

- Textos, legendas, ícones, stickers, formas e desenhos podem ser animados com keyframes de transformação. Na aba **Transf.**, ative **Auto-Keyframe**, mova a agulha e arraste o conteúdo na prévia. A primeira edição depois do início cria uma posição inicial. Use **+ Keyframe** para marcar posições manualmente.
- Abra **Máscara** e arraste para gravar a posição da máscara. O compositor aplica o recorte também a textos e outros conteúdos sobrepostos, na prévia e na exportação.
- O banco de animações oferece entrada, saída, ênfase e trajetórias para o conteúdo e para a máscara. As animações da biblioteca podem ser combinadas com posições gravadas por keyframes.

## [1.7.1] — 2026-12-06

- A prévia do desktop prioriza a posição mais recente da agulha. Ao soltar, mostra o quadro solicitado, inclusive em cenas pretas.
- O mesmo decodificador atende os dois lados de um corte ao mover a agulha para frente ou para trás. O corte preserva a precisão da posição e mantém a referência ao arquivo original.
- A geração de cópias de edição e o cálculo das formas de onda entram em fila. Os vídeos que já são compatíveis e atendem às definições de qualidade podem ser editados diretamente. O histórico reaproveita os dados do projeto e o salvamento automático agrupa edições sucessivas.

## [1.7.0] — 2026-12-06

### Adicionado
- **Preparação de mídia ao importar (desktop + FFmpeg):** vídeos que precisam de conversão ou de cópia leve de edição são processados antes da edição, com janela de progresso por arquivo e opção de continuar em segundo plano. Nova opção *Otimizar vídeos ao importar* (Automático, Sempre, Nunca).
- **Sincronização automática de áudio e vídeo** pelo som das gravações, no botão direito do clipe e no botão *Sincronizar A/V* (um clipe ou vários selecionados, com clipe de referência).
- **Múltiplas trilhas de vídeo:** arraste vertical de clipes entre trilhas compatíveis e opções *Mover para a trilha* / *Mover para nova trilha* no botão direito.
- **Biblioteca de mídia em grade ou lista**, com grade de colunas automáticas.
- **Atalhos de mouse na linha do tempo:** `Ctrl` + rolagem para zoom no ponteiro e `Alt`/`Shift` + rolagem para mover lateralmente.

### Melhorado
- **Cortes sem travada na prévia (desktop e Android):** clipes divididos na agulha continuam no mesmo decodificador; nos demais cortes o próximo decodificador fica pronto no primeiro quadro e não é reposicionado no ponto de corte.
- **Decodificadores reaproveitados** entre clipes do mesmo arquivo, sem destruir e recriar leitores durante a reprodução.
- **Ajuste automático de desempenho** por RAM, CPU e GPU também para a cópia de edição, o proxy 4K e os núcleos usados na conversão.
- **Divisores de painéis fluidos:** o redimensionamento acompanha o ponteiro a cada quadro e grava a configuração uma única vez, ao soltar.
- **Barra de rolagem horizontal da linha do tempo** mais alta e visível.

### Corrigido
- **Windows:** a prévia deixava de poder ser lida (verificação de quadros, Chroma Key e capturas) porque os arquivos locais eram carregados sem CORS no WebView2.

### Alterado
- O cartão *Apoie o projeto* saiu da biblioteca de mídia; o apoio permanece no ícone de coração.

---

## [1.6.1] — 2026-12-06

### Melhorado (Performance no Linux / BigLinux e PCs sem GPU dedicada)
- **Prévia muito mais fluida com efeitos, transições, filtros e máscaras:**
  - Desfoque em 1/4 de escala (`50×–150×` mais rápido no WebKitGTK/Cairo) para transições de desfoque (*Blur Dissolve*, *Zoom Blur*, *Whip Pan*), `neon-glow`, `energy-aura`, suavização de máscaras e fundo borrado do Chroma Key.
  - Removido `ctx.shadowBlur` em loops de partículas e efeitos (`fire`, `embers`, `lightning`, `electric-sparks`, `scanner`, `sparkles`, `hacker-terminal` e máscaras de foco), substituído por sprites radiais pré-cacheados e brilho em duas passadas.
  - Textura pré-cacheada para *Film Grain* (`2.400` chamadas → `1`), *batching* para `halftone`, `snow`, `snow-storm` e `fireworks`, caminho direto sem canvas intermediário em clipes simples e escala dinâmica adaptativa durante a reprodução.
  - Pausa automática das 50+ animações CSS e canvas das miniaturas da barra lateral quando inativas e durante toda a reprodução.
  - Modo **`25% Ultra`** realmente em escala `0.25` (teto `480px`) + seletor rápido de qualidade (`25% Ultra` / `50% Leve` / `100% Full`) direto na barra da prévia. Exportação sempre mantém 100% de qualidade.

---

## [1.6.0] — 2026-12-06

### Adicionado
- **Atalhos rápidos de resolução e predefinições personalizadas na exportação:** seleção em 1 clique para `4K`, `1080p`, `720p`, `680p`, `480p` e `360p` (com cálculo automático para projetos horizontais e verticais) e salvamento/remoção de predefinições personalizadas na aba **Personalizadas**.
- **Salvamento nativo na Galeria do Android (`MediaStore`):** vídeos exportados são salvos diretamente em `Movies/GCP-Video Editor/` (e áudios em `Music/GCP-Video Editor/`), com botões de **Abrir vídeo**, **Compartilhar** e **Salvar cópia**.
- **Limpeza da biblioteca de mídia e novos projetos limpos:** opção para limpar a biblioteca de mídia e garantia de novos projetos começando vazios.
- **Canal público de atualizações (`cliqueprojeto/GCP-Video_Editor-Releases`)** e **chave de assinatura permanente no Android**, liberando atualizações diretas dentro do app em todos os sistemas.

### Corrigido
- **Prévia no Desktop Linux (BigLinux/Arch/Debian/Fedora):** servidor HTTP local com suporte a *byte-range* (`linux_media`) para reprodução, busca na agulha e duração completa de MP4/MKV/MOV locais no WebKitGTK, mais recuperação automática do relógio da prévia.
- **Importação sequencial na linha do tempo:** primeiro vídeo inserido em `00:00` e vídeos seguintes posicionados em sequência após o último clipe da faixa.
- **Verificação SHA-256 no atualizador nativo Android** e erro `GitHub API HTTP 404` nas verificações de atualização dentro do aplicativo.

---

## [1.5.1]

- Sincroniza a agulha da linha do tempo com o quadro da prévia durante a reprodução e aplica o último ponto no fim do arraste.
- Limita a leitura aos clipes ativos e aos próximos cortes. A composição passa a respeitar o tamanho visível da prévia.
- Gera proxies de edição com menos threads e intervalos menores entre quadros-chave, preservando o arquivo original.
- A importação coloca o vídeo na linha do tempo sem esperar o cálculo da forma de onda.

---

## [1.5.0]

### Adicionado

- **Fundos musicais offline.** Na seção Áudio, abra **Fundos musicais** para ouvir e inserir Foco Suave, Em Movimento ou Horizonte na posição da agulha. Os clipes podem ser aparados e mixados na linha do tempo.
- **Zoom por toque.** Os botões de diminuir e aumentar o zoom permanecem visíveis na linha do tempo, em retrato e paisagem, nos modos Simples e Pro.

### Melhorado

- **Prévia mais leve.** A composição respeita o FPS do projeto e a timeline e a biblioteca de mídia deixam de ser redesenhadas a cada avanço da agulha. A proteção contra tela preta continua disponível.
- **Importação no formato original.** O editor preserva o arquivo original. A cópia de compatibilidade é preparada se a prévia não conseguir reproduzir o original. A otimização por proxy 4K pode ser ativada nas configurações.
- **Aviso de atualização.** Com a verificação automática ativada, o aplicativo procura novas versões ao abrir e a cada 30 minutos enquanto permanece aberto.

---

## [1.4.0] — 2026-12-06

### Adicionado
- **Divisores redimensionáveis horizontais e verticais** em todas as janelas (Biblioteca ↔ Prévia ↔ Inspetor, Palco ↔ Linha do Tempo, Coluna de Trilhas ↔ Pistas e Mobile Retrato/Paisagem), com ajuste responsivo automático ao tamanho da janela e duplo clique para restaurar o padrão.
- **Arrastar e soltar do gerenciador de arquivos direto na Linha do Tempo** (Dolphin, Nautilus, Thunar, Windows Explorer, Finder e navegador) com detecção exata da trilha e posição temporal de soltura.
- **Atalhos e seleção multipista completos:** <kbd>Ctrl</kbd> + <kbd>A</kbd> (todas as trilhas), clique no cabeçalho da trilha / <kbd>Ctrl</kbd> + clique em trilhas individuais, <kbd>Ctrl</kbd> + clique em clipes individuais, <kbd>Shift</kbd> + clique por intervalo, <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>A</kbd> (trilha ativa) e <kbd>Esc</kbd> / <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>A</kbd> para limpar seleção.
- **Prolongar e remover efeitos e transições nas bordas dos cortes:** alças arrastáveis nas pílulas de transição (entrada/saída) e botões `×` rápidos para remover transições, VFX, filtros de cor e máscaras direto na timeline.
- **Comando nativo `extract_frame_jpeg` (FFmpeg)** para miniaturas garantidas e fallback instantâneo de quadro pausado no Desktop, mais progresso em tempo real e botão **Otimizar** na biblioteca de mídia.

### Corrigido
- **Estabilidade do preview e transcodificador automático:** eliminados *seeks* espúrios em pausa, proteção anti-tela-preta no cache de quadro, remoção de `crossOrigin="anonymous"` em URLs locais/Tauri e fallback automático MP4 → WebM (VP8/Opus) quando a WebView não decodifica H.264.
- **Keyframes automáticos nas máscaras ao arrastar na prévia:** agora cria e interpola keyframes dinamicamente ao avançar a agulha e mover a máscara, atualizando também os controles do Inspetor em tempo real.
- **Sair do modo tela cheia com <kbd>Esc</kbd>:** captura global confiável para tela cheia da prévia, janela destacada e janela nativa do sistema.
- **Contraste em temas escuros e claros:** corrigidos seletores `<select>` com texto claro em fundo claro no Linux WebKitGTK e refinado contraste WCAG em todos os 8 temas.

---

## [1.3.0] — 2026-12-06

### Adicionado
- **27 efeitos especiais premium** (fogo, brasas, fumaça, explosão, onda de choque, fogos de artifício, curto-circuito, raios, aura de energia, terminal hacker, chuva Matrix, holograma, scanner, visão noturna, câmera térmica, névoa, nevasca, bolhas, folhas, vazamento de luz, lens flare, raios de luz, brilhos, luzes de balada, confete, corações e filme antigo) com miniaturas animadas e **camadas de efeito** sobre toda a composição.
- **Banco de 54 animações** (entrada, ênfase em loop, movimento & posição e saída) para qualquer clipe visual, na nova aba **Animar**.
- **24 fontes embutidas offline**, **18 efeitos de fonte** e **20 títulos premium**.
- **16 novas transições** (losango, estrela, coração, relógio, portas, persianas, xadrez, diagonal, zoom desfocado, giro com zoom, queda com quique, vazamento de luz, flash de raio, corte com tremor e bolhas).
- **Chroma key e troca de fundo por cor** com conta-gotas, detecção automática do fundo, remoção de reflexo e novo fundo (transparente, cor ou desfoque).
- **Rastreamento de objeto/pessoa por seleção** que gera keyframes de máscara automaticamente (processamento local).
- **Menu de ações rápidas** por botão direito ou toque longo e **agrupamento de clipes** (<kbd>Ctrl</kbd> + <kbd>G</kbd> / <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>G</kbd>), com seleção múltipla.
- Diretor de IA com suporte a camadas de efeito, animações, chroma key, fontes e efeitos de fonte (também no modo offline).

### Corrigido
- Travamento do aplicativo ao abrir **Configurações** (engrenagem).
- Android: botões sob o entalhe/barra de status, inclusive em tela cheia (agora com modo imersivo).
- Android: elementos sobrepostos na barra superior em retrato e paisagem (nova barra compacta com menu ⋮).
- Android: prévia preta antes do primeiro play.
- Tablets: barra de ferramentas da prévia sobrepondo o painel de propriedades.

### Alterado
- Layout de retrato e paisagem revisado nos modos Simples e Pro.

---

## [1.2.0] — 2026-12-05

### Adicionado
- **Prévia em tela cheia** e **prévia destacável para o 2º monitor** (abre direto em tela cheia no outro monitor; 1 clique para recolher).
- **Meus Projetos**: abrir, duplicar, buscar e **excluir projetos** (remove também as mídias internas exclusivas do projeto).
- **Selos das plataformas** nos modelos de exportação e nova aba **Streaming** com 14 novos modelos (Facebook, Kwai, Pinterest, Threads, Snapchat, Telegram, YouTube Live, Twitch, Kick, Vimeo 4K, Streaming 4K H.265, Spotify Video Podcast).
- **Otimização automática de GPU e RAM** com detecção de memória e placa de vídeo; **instalação do FFmpeg em 1 clique**.
- **Reconectar mídia** para arquivos movidos ou apagados.
- Importação de WMV, FLV, 3GP, MPG, MTS/M2TS, TS, VOB, OGV, MXF, DV, HEVC, HEIC/AVIF, Opus, WMA, AIFF, AC3 e outros.
- Exportação em MOV, WebM (VP9), GIF otimizado, MP3, WAV, FLAC, OGG e M4A.

### Corrigido
- Prévia escura e vídeos que não tocavam na timeline (novo motor de reprodução, mídias recuperadas ao reabrir o app).
- Salvamento automático falhando em projetos grandes (limite de 5 MB do armazenamento local).
- Exportação por FFmpeg que ignorava clipes, textos, efeitos, filtros e transições.
- Encoders de GPU listados mas inutilizáveis (agora testados antes do uso, com troca automática para CPU).
- Áudio fora de sincronia na exportação pelo Android e pelo navegador.
- Recursos de IA sem resposta mesmo com chave de API (Gemini 2.5/3, OpenAI o-series/GPT-5, DeepSeek, servidores locais).
- FFmpeg não encontrado no macOS ao abrir pelo Finder; janelas de console piscando no Windows.
- Consumo excessivo de RAM ao gerar ondas sonoras de arquivos grandes.
- Atualização pelo app no pacote universal Linux `.tar.gz`.

### Alterado
- Pacote `.deb` passa a depender dos codecs GStreamer necessários para a prévia (`gstreamer1.0-libav`, `gstreamer1.0-plugins-good`).

---

## [1.1.0] — 2026-12-05

### Adicionado
- **Máscaras com Keyframe Dinâmico (Automático ou Manual)**: arraste máscaras diretamente sobre o vídeo na prévia ou nos sliders para gerar keyframes interpolados (`Suave`, `Linear`, `Desacelerar`, `Elástico`), diamantes interativos (`◆`) na timeline e 6 templates de movimento em 1 clique.
- **4 Máscaras de Foco exclusivas**: *Foco Holofote*, *Foco Pílula*, *Moldura de Foco* e *Lupa de Destaque (`1.38×`)* com controle de escurecimento externo e anel luminoso.
- **Magnetismo de Pista + Juntar Espaços Vazios**: alternância entre modo Magnético (fecha lacunas automaticamente) e Manual, mais botão de 1 clique **Juntar Espaços**.
- **Pan & Zoom Inteligente**: 11 templates em 1 clique (Zoom In, Zoom Out, Punch-In, Pan Esq/Dir, Subida/Descida Cinema, Foco nos Cantos) + controles manuais completos.
- **Overlays Interativos para Tutoriais**: Ponteiros de Mouse, Cliques Animados (esquerdo, direito, duplo), Botão Animado clicável e **Desenho de Teclas de Atalho Combinadas em Tela** (`keycap-combo`) em 4 temas 3D.
- **Seleção Múltipla e Sequência de Mídias na Timeline**: marque várias fotos/vídeos/áudios com numeração de ordem e insira tudo em sequência contínua na linha do tempo em 1 clique (em Linux, Android, Windows e macOS).
- **46 Efeitos Sonoros & Paisagens Sonoras Offline**: Cartoon & Comédia, Terror & Suspense, Esporte & Ação, Natureza & Paisagens Sonoras, UI/Mouse e Cinema.
- **11 Efeitos de Voz em 1 Clique**: **Megafone**, **Rádio Antigo**, **Caverna**, **Telefone**, **Robô / Cyber**, **Estádio / Arena**, **Estúdio Podcast**, **Voz Grave Épica**, **Voz Aguda / Cartoon** e **Subaquático**.
- **Detecção, Rastreamento e Remoção de Objetos por IA**: modos *Seguir com Foco*, *Desfocar / Censurar* e *Remover Objeto* + configuração rápida de modelos gratuitos com cotas generosas (**Google Gemini 2.5 Flash**, **Groq**, **OpenRouter `:free`** e **Ollama Local**).

### Corrigido e Aprimorado
- **Android — fim da piscada ao cortar vídeos**: deduplicação do elemento de vídeo ativo por mídia + buffer de retenção de quadro durante *seek*/corte para reprodução fluida sem tela preta.
- **Android — rolagem e responsividade total**: correção de *touch scroll* nas gavetas, painéis e modais (incluindo barra de abas horizontal responsiva nas Configurações).
- **Modo Simples vs. Modo Pro claramente distintos**: Modo Simples agora traz painel unificado *Ajustes Rápidos* (estilo iMovie) e barra de ferramentas enxuta; Modo Pro libera todos os 12 painéis, 7 racks, keyframes e controle multipista completo.
- **Título responsivo na barra superior**: sem quebra nem estouro em telas estreitas de celular ou janelas menores.
- **Novo ícone exclusivo em grafite carbono anodizado + prisma Play vermelho-cinema** (zero verde e zero gradiente roxo típico de IA), e substituição de ícones de estrelinha por ícones contextuais.

## [1.0.0] — 2026-12-05

### Lançamento inicial
- **Editor multipista completo** com modos **Simples** e **Pro**, faixas de Vídeo, Sobreposição, Legendas, Áudio e Narração ao Vivo, cortes na agulha, *ripple delete*, marcadores, pontos *In/Out*, velocidade (`0.1x`–`16x`), reverso, congelamento de quadro e 23 atalhos de teclado personalizáveis.
- **Visual e composição**: 20 transições, 17 efeitos visuais (VFX), 12 controles de Color Grading + presets, 9 formatos de máscara com suavização/inversão, 7 modos de mesclagem e 5 proporções (`16:9`, `9:16`, `1:1`, `4:5`, `21:9`).
- **Títulos, legendas e gráficos**: 12 animações de texto (incluindo *Karaokê* e *Typewriter*), 10 formas vetoriais, banco de ícones customizáveis, stickers e ferramenta de desenho livre em tela (caneta, marca-texto, neon e borracha).
- **Estúdio de áudio e narração ao vivo**: gravação direta na timeline (inclusive com microfones USB e interfaces externas), redução de ruído, isolamento de voz, EQ de 5 bandas com presets, 5 tipos de reverb, compressor, eco/delay, *auto-ducking*, normalização LUFS, pitch e waveforms em tempo real.
- **AI Studio opcional**: integração com 10 provedores (Anthropic, OpenAI, Gemini, Groq, Mistral, DeepSeek, xAI, OpenRouter, Ollama local e APIs compatíveis com OpenAI) com seleção automática do melhor modelo e teste de conexão.
- **Aceleração por GPU e exportação inteligente**: suporte a NVENC, VA-API, Quick Sync, VideoToolbox e fallback CPU, proxies automáticos para 4K e templates de exportação (`MP4`, `WebM`, `MOV`, `GIF`, `MP3`, `WAV`, `FLAC`) com compactador por tamanho alvo em MB.
- **Integração e empacotamento multiplataforma**:
  - **BigLinux / Arch Linux / Manjaro**: pacote oficial `gcp-video-editor-bin` (`.pkg.tar.zst`) para instalação em 2 cliques.
  - **Debian / Ubuntu / Mint** (`.deb`), **Fedora / openSUSE** (`.rpm`) e **Linux Universal** (`.tar.gz` com instalador 2 cliques `install-linux.sh` e registro MIME para Dolphin/Nautilus/Thunar).
  - **Android (APK assinado universal)**: interface responsiva em Retrato e Paisagem (*edge-to-edge*), ponte completa de permissões, recebimento de vídeos via Compartilhar/Abrir com e atualização direta dentro do app via SHA-256 + `FileProvider`.
  - **Windows** (`.exe` NSIS) e **macOS** (`.dmg` Apple Silicon e Intel).
  - **Integração direta** com o [GCP Capture Studio](https://github.com/cliqueprojeto/GCP-Capture-Studio-Desktop) e atualizações automáticas verificadas por SHA-256.
  - **9 temas visuais** e idiomas **Português (BR)**, **English** e **Español**.

---

Autor: **Bruno Albertini | Gestão Cultural Pro** (<https://www.gestaoculturalpro.com.br>) · Licença **GNU GPL v3.0**.
