# Desempenho da galeria (G16, TSK-0068): metas das seções 6.1 e 6.2 do plano 09

Medido em 14/12/2026 pelo script `scripts/medir-galeria.ts` (Playwright + Microsoft Edge 159, headless), 5 execuções por meta, **mediana** como valor oficial. Dados brutos completos (por execução e por foto) em `relatorios/desempenho-galeria-dados.json` (inclui o tempo de cada uma das 40 fotos em cada execução). Nada foi inventado: o que não foi medido está como "sem registro".

## 1. Ambiente (leia antes dos números)

| Item | Valor |
|---|---|
| Computador | máquina local do projeto: Intel Core i5-7200U 2,5 GHz, 4 processadores lógicos, 15,9 GB de RAM (os valores 4 núcleos e 16 GB batem com os que a P0-B registrou; ser o mesmo computador é inferência, o modelo do processador não foi registrado na P0-B) |
| Sistema | Windows 10 Home 10.0.19045 (64 bits) |
| Navegador | Microsoft Edge 159.0.4402.55 (base Chromium), aberto pelo Playwright em modo sem janela (headless). `navigator.hardwareConcurrency` = 4, `navigator.deviceMemory` = 16 |
| Node.js | 26.14.0 |
| Servidor e banco | o próprio app, em 127.0.0.1:4341, banco PGlite e fotos em **pasta temporária** (nunca `.dados/`, nunca a porta 4320). Dados 100% fictícios |
| Fotos de teste | 40 JPEG **sintéticos** (gerador `provas/gerador-imagens.ts`), 6000 x 4000 px, de 23,9 a 24,3 MiB cada (25,0 a 25,5 MB), total 967,4 MiB. Nenhuma foto real |
| O que este ambiente **não** representa | produção. Servidor e navegador estão na **mesma máquina** (sem internet no meio), o banco é local (não é o Neon) e as fotos ficam numa pasta (não no R2). Nas seções 6.2 a rede é de loopback; na 6.1 a rede foi **simulada** pelo navegador (ver seção 3). Tempos reais com internet e nuvem: **sem registro** |

Limitações gerais: (1) navegador sem janela (headless), não o Chrome/Edge que o fundador abre; (2) imagens sintéticas decodificam em tempo diferente de fotos reais; (3) uma única máquina; máquina mais fraca ou computador da fotógrafa-piloto: **sem registro**; (4) as 5 execuções da seção 6.2 rodaram em sequência na mesma aba, sem outro programa pesado sendo usado por mim, mas outros processos do Windows não foram controlados.

## 2. Resultado: seção 6.2 (geração de prévias no navegador, 40 fotos de ~25 MB)

| Meta (plano 09) | Meta | Mediana de 5 | Pior das 5 | Situação |
|---|---|---|---|---|
| Tempo médio por foto (ler, decodificar, reduzir, marcar, gerar prévia e miniatura) | ≤ 4 s | **1,30 s** (1.295 ms) | 1,39 s (execução 2) | **Atingida** |
| Lote de 40, só processamento | ≤ 3 min | **51,8 s** | 55,4 s | **Atingida** |
| Lote de 40, processamento + envio local completo | ≤ 5 min | **72,4 s** (1 min 12 s) | 78,5 s | **Atingida** (localhost, sem internet; ver seção 1) |
| Pico de memória da aba, **no Gerenciador de tarefas (Shift+Esc)** | ≤ 1,5 GB | **sem registro** | sem registro | **Sem registro**: o Shift+Esc é uma tela manual do navegador e não pode ser lida por automação. Passo incluído no roteiro de aceite (galeria.md, passo 3) |
| Pico de memória, medida **substituta** (Windows, ver 2.2) | ≤ 1,5 GB | maior processo do navegador (renderizador): **353,5 MB** de memória privada (482,6 MB de conjunto de trabalho); soma de todos os processos do Edge: **1.328 MB** de conjunto de trabalho | 376,4 MB privada; 1.362,6 MB a soma | **Abaixo de 1,5 GB** (substituta; **não é** o Shift+Esc) |
| Tela responde a cliques durante o processo | ≤ 1 s | atraso do clique: **5,0 ms**; maior travada da tela: **26,9 ms** | 8,1 ms; 94 ms | **Atingida** |
| Estabilidade: 3 lotes seguidos sem a aba travar ou fechar | 3 lotes | **5 lotes seguidos na mesma aba, 0 travamentos, 0 erros de página** | | **Atingida** |
| Falha forçada em 1 arquivo termina com 40 enviados | 40 de 40 | 1ª rodada: 39 de 40 (a conexão da alta da 17ª foto foi derrubada); depois do "Tentar de novo só as que falharam": **40 de 40** (73,0 s no total) | | **Atingida** |

### 2.1 Dados brutos por execução (6.2)

| Execução | Lote completo (s) | Só processamento (s) | Média por foto (ms) | Maior foto (ms) | Maior travada da tela (ms) | Maior atraso de clique (ms) | Cliques de teste | Heap JS (MB) | Resultado na tela |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 68,9 | 49,1 | 1.227 | 1.455 | 94 | 8,1 | 34 | 2,8 | 40 de 40 enviadas |
| 2 | 78,5 | 55,4 | 1.385 | 2.301 | 26 | 5,0 | 38 | 3,7 | 40 de 40 enviadas |
| 3 | 72,4 | 52,3 | 1.306 | 1.666 | 27 | 7,7 | 35 | 4,8 | 40 de 40 enviadas |
| 4 | 72,4 | 51,8 | 1.295 | 1.738 | 26 | 4,5 | 35 | 4,5 | 40 de 40 enviadas |
| 5 | 71,9 | 51,4 | 1.285 | 1.506 | 40 | 3,5 | 35 | 5,9 | 40 de 40 enviadas |
| **Mediana** | **72,4** | **51,8** | **1.295** | **1.666** | **27** | **5,0** | | | |

Como foi medido: o "só processamento" de cada foto é o intervalo entre o fim da foto anterior (ou o início do lote) e o pedido de reserva dessa foto, que o app só faz **depois** de ler a original (25 MB) e gerar prévia e miniatura no Web Worker. Isso inclui a leitura do arquivo, não só o desenho. A "travada da tela" é o maior atraso de um temporizador de 100 ms na página (como na P0-B). O "atraso de clique" é o tempo entre a criação de um clique real (disparado a cada ~2 s durante o lote) e o momento em que a página o trata. Os cliques de teste caíram num ponto vazio da página: medem se a página está livre para responder, não o tempo de uma ação específica.

### 2.2 Memória: o que foi medido e o que não foi

- **Shift+Esc (Gerenciador de tarefas do navegador): sem registro.** Motivo: é uma janela manual do Chrome/Edge, sem acesso por automação, e o navegador usado aqui roda sem janela.
- **Medida substituta automática (não é o Shift+Esc):** o script `scripts/amostrar-memoria.ps1` lê a cada 1 s, no Windows, a memória de cada processo do navegador aberto pelo Playwright (conjunto de trabalho e memória privada), durante cada lote (cerca de 380 leituras por execução). O Web Worker roda dentro do mesmo processo da aba. O Shift+Esc mostra a "pegada de memória" de cada aba, que é parecida com a memória privada, mas **não igual**. Por isso o número abaixo serve como indicação (confiança média), não como substituto da medição manual.

| Execução | Maior processo (renderizador): memória privada (MB) | Maior processo: conjunto de trabalho (MB) | Soma de todos os processos do navegador: conjunto de trabalho (MB) | Soma: memória privada (MB) |
|---|---|---|---|---|
| 1 | 345,5 | 394,4 | 1.269,3 | 1.008,7 |
| 2 | 376,4 | 494,7 | 1.362,6 | 1.034,7 |
| 3 | 350,8 | 486,2 | 1.352,4 | 1.006,0 |
| 4 | 353,5 | 482,6 | 1.328,0 | 998,0 |
| 5 | 353,8 | 477,6 | 1.304,8 | 995,2 |
| **Mediana** | **353,5** | **482,6** | **1.328,0** | **1.006,0** |

A soma de todos os processos inclui o processo do navegador, a GPU e utilitários, então superestima a aba. Mesmo assim ficou abaixo de 1,5 GB (1.500 MB) em todas as execuções. `performance.measureUserAgentSpecificMemory` não foi usado: só funciona em página com isolamento de origem, que a tela de envio da galeria não tem.

### 2.3 Tamanho das prévias geradas (as 40 fotos reais do navegador, execução 1)

| Medida | Prévia | Miniatura | Limite |
|---|---|---|---|
| Maior | 403.919 bytes (0,40 MB) | 11.783 bytes (11,5 KB) | prévia ≤ 0,6 MB; miniatura ≤ 60 KB |
| Média | 393.894 bytes | 11.188 bytes | |

### 2.4 Pendências da P0-B (o que este relatório fecha e o que não)

- "Repetir o atraso de tela sem cargas paralelas": **feito de forma automática**: maior travada 94 ms (execução 1) e 26 a 40 ms nas demais, contra 963 ms que a P0-B registrou com cargas paralelas. Em Chrome/Edge comum, aberto e usado pelo fundador: **sem registro** (fica no roteiro).
- "Pico da aba no Shift+Esc em Chrome/Edge comum": **sem registro** (roteiro, passo 3).
- "Máquina mais fraca": **sem registro** (não há outra máquina).

## 3. Resultado: seção 6.1 (abertura da galeria pela cliente)

Condições aplicadas: Edge em modo celular (360 x 800, toque, escala 2), **contexto novo a cada execução (cache vazio)**, rede limitada pelo navegador (CDP) a **10 Mbit/s de download, 2 Mbit/s de envio, 150 ms de latência** e CPU desacelerada **4 vezes**. Galeria fictícia com **60 prévias** (as 40 prévias reais geradas na seção 2, mais 20 repetidas), publicada, com link e código de 6 dígitos. A limitação de rede e CPU foi ligada depois de digitar o código e **antes** do toque em "Abrir a galeria".

| Meta (plano 09) | Meta | Mediana de 5 | Pior das 5 | Situação |
|---|---|---|---|---|
| Primeira tela: título, aviso e as 12 primeiras miniaturas carregadas, a partir do toque | ≤ 2,5 s | **2,24 s** (2.235 ms) | 2,65 s (execução 2) | **Atingida pela mediana**; **1 das 5 execuções passou de 2,5 s** (margem pequena). As 4 primeiras miniaturas: mediana 2,06 s |
| Dados transferidos até a primeira tela | ≤ 1,5 MB | **262.330 bytes (0,26 MB)** (igual nas 5 execuções) | 262.330 | **Atingida** (123.092 bytes de página, estilos, scripts, fontes e dados + 139.238 bytes de 12 miniaturas) |
| Abrir uma foto em tela cheia | ≤ 2,0 s | **1,04 s** (1.039 ms) | 1,22 s | **Atingida** |
| Próxima foto (pré-carregada) | ≤ 0,5 s | **19,8 ms** | 23,1 ms | **Atingida** |
| Tamanho da prévia | ≤ 0,6 MB | maior **403.919 bytes (0,40 MB)** entre as 60 | | **Atingida** |
| Tamanho da miniatura | ≤ 60 KB | maior **11.783 bytes (11,5 KB)** entre as 60 | | **Atingida** |
| Resposta do servidor local à página da galeria (sem rede), 95% das requisições | ≤ 200 ms | **p95 = 11,2 ms** (mediana 7,6 ms; p99 13,8 ms; maior 35,2 ms), 300 requisições em sequência | | **Atingida** |

Outras respostas do servidor, mesma medição (300 requisições cada, não eram meta): API da galeria p95 23,7 ms; API da lista de fotos p95 58,4 ms (p99 147,7 ms; maior 364,2 ms; a maior passou de 200 ms em uma requisição isolada, mas o p95 está dentro).

### 3.1 Dados brutos por execução (6.1)

| Execução | Primeira tela (ms) | 4 primeiras miniaturas (ms) | Bytes até a primeira tela | Tela cheia (ms) | Próxima foto (ms) |
|---|---|---|---|---|---|
| 1 | 2.471 | 2.271 | 262.330 | 1.220 | 11,9 |
| 2 | 2.653 | 2.431 | 262.330 | 1.039 | 19,8 |
| 3 | 2.138 | 1.936 | 262.330 | 887 | 23,1 |
| 4 | 2.235 | 2.062 | 262.330 | 1.118 | 17,0 |
| 5 | 1.804 | 1.602 | 262.330 | 930 | 21,8 |
| **Mediana** | **2.235** | **2.062** | **262.330** | **1.039** | **19,8** |

### 3.2 Como foi medido e diferenças em relação ao plano (leia)

- **O plano fala em "foto destaque + mensagem + botão Entendi, ver minhas fotos". A galeria como foi construída não tem esses três elementos.** Ela mostra o título, o aviso de proteção (que faz o papel da "mensagem") e a grade de miniaturas; não há foto destaque nem botão "Entendi". Por isso: o "toque" medido é o toque em **"Abrir a galeria"** (envio do código, redirecionamento e carregamento da galeria) e a "primeira tela" é: título + aviso + as 12 primeiras miniaturas completamente carregadas. Essa adaptação é minha e precisa ser conhecida pelo CTO/fundador; se a foto destaque e o botão "Entendi" ainda forem desejados, a meta precisa ser remedida depois que existirem.
- "Dados transferidos": bytes que passaram pela rede (tamanho comprimido), contados depois do toque até o instante da primeira tela, a partir do relógio do próprio navegador. Não inclui a página de entrada do código (antes do toque).
- As miniaturas carregam sob demanda (`loading=lazy`); no celular de 800 px de altura as 12 primeiras chegaram a carregar, e as outras 48 não são contadas na primeira tela.
- "Tela cheia": do toque na primeira miniatura até a prévia aparecer carregada. "Próxima foto": esperei 4 s depois da tela cheia (tempo de a vizinha ser pré-carregada pela própria página) e medi do toque em "Próxima" até a imagem trocar.
- O Edge desacelerado por CDP é uma **simulação**; um celular real, em rede real, pode ser mais lento ou mais rápido. Não há medição em celular de verdade: **sem registro**.

## 4. Quadro-resumo

| Seção | Medidas | Atingidas | Não atingidas | Sem registro |
|---|---|---|---|---|
| 6.2 | 7 (média por foto, lote só processamento, lote com envio, pico de memória, tela responde, estabilidade, falha forçada) + memória substituta | todas as que foram medidas | nenhuma | Shift+Esc (manual) |
| 6.1 | 7 (primeira tela, dados, tela cheia, próxima foto, prévia, miniatura, servidor) | todas (a primeira tela com 1 de 5 execuções acima da meta) | nenhuma | celular real; foto destaque/botão "Entendi" (não existem) |

## 5. Se alguma meta falhar no computador do fundador

Plano B do plano 09 (seção 6.2): Web Worker (já usado), reduzir a resolução intermediária, exigir computador com mais memória; só em último caso processar no servidor (custo, exige aprovação). Com a folga medida (1,3 s contra 4 s por foto), isso não é necessário agora.

## 6. Como repetir

Da pasta `app/`, com as 40 imagens geradas fora de `.dados/`:
```
node provas/gerador-imagens.ts --quantidade 40 --saida <pasta-temporaria>/imagens
node scripts/medir-galeria.ts --pasta <pasta-temporaria>/medicao --imagens <pasta-temporaria>/imagens --saida <arquivo.json> --porta 4341 --execucoes 5
```
O script recusa pasta fora de uma pasta temporária, recusa a porta 4320 e usa só 127.0.0.1. Arquivos novos: `scripts/medir-galeria.ts`, `scripts/amostrar-memoria.ps1`. Nenhum código de produção foi alterado.
