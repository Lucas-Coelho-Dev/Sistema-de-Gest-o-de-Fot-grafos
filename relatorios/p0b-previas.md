# Prova P0-B: prévia com marca d'água no navegador (F1-E1-04)

Status: **medido pelo CEO em 07/12/2026 no navegador do app Claude (Chromium 156), 3 lotes de 40 fotos com Web Worker.** Captura: `relatorios/p0b-captura.jpg`.

## Como executar

1. No diretório `app/`: `PROVAS=1 node src/adaptadores/local/servidor.ts` (PowerShell: `$env:PROVAS="1"; node src/adaptadores/local/servidor.ts`). Porta padrão 4320; só 127.0.0.1. Sem `PROVAS=1` as rotas `/provas/*` respondem 404.
2. Gerar as imagens, se faltarem: `node provas/gerador-imagens.ts --quantidade 40` (40 JPEGs 6000x4000, ~25 MB, em `app/.dados/imagens-sinteticas/`).
3. Abrir `http://127.0.0.1:4320/provas/p0b` em Chrome ou Edge atual, fechar outras abas pesadas, abrir o Gerenciador de tarefas do navegador (Shift+Esc) e clicar "Iniciar".
4. Repetir 3 lotes seguidos (meta de estabilidade) com Web Worker ligado; se quiser comparar, 1 lote com Worker desligado.
5. Copiar o JSON da caixa de texto (ou `window.__p0b` no console) e preencher as tabelas.

## O que a página faz

Para cada foto, uma por vez: busca o JPEG no servidor local, decodifica inteiro (`createImageBitmap`), reduz para lado maior 2048 px, aplica marca em mosaico ("Estúdio Exemplo · Cliente Fictícia · #0001", ângulo, deslocamento e opacidade variando por foto), gera JPEG qualidade 0,8 (`OffscreenCanvas.convertToBlob`), fecha o bitmap e zera o canvas. Roda em Web Worker (padrão). Descarta a prévia (só guarda o tamanho). Não envia nada para fora; a CSP não tem scripts inline. Esta prova **não gera miniatura** (só a prévia); a miniatura é menor e deve custar pouco, mas fica para a implementação da E3.

## O que é medido

Por foto: buscar, decodificar, reduzir+marca, codificar, processar (soma das 3), total (buscar+processar), tamanho da prévia, heap JS. No lote: média e máximo por foto, soma do lote, tempo de relógio, maior atraso do temporizador da página (indicador de tela travada), falhas.

**Limites da medição de memória (importante):** `performance.memory.usedJSHeapSize` (só Chrome/Edge) mede apenas o heap de JavaScript, não os pixels decodificados nem os buffers do canvas. `performance.measureUserAgentSpecificMemory()` (a página é servida com isolamento de origem para habilitá-lo) estima a memória atribuída à página e seus workers, mas não garante cobrir memória de GPU/nativa nem é a memória total da aba. Nenhum dos dois substitui o **Gerenciador de tarefas do navegador (Shift+Esc)**, que é a medida da meta de 1,5 GB: anote ali o pico da aba e do Worker durante o lote. O critério automático "memória ≤ 1,5 GB" na página é só indicativo.

## Metas (seção 6.2 do plano 09; DEC-0011)

| Medida | Meta |
|---|---|
| Média por foto (buscar + decodificar + reduzir + marcar + gerar) | ≤ 4 s |
| Nenhuma foto individual | ≤ 4 s |
| Lote de 40, só processamento | ≤ 3 min |
| Pico de memória da aba | ≤ 1,5 GB |
| Tela responde durante o processo | ≤ 1 s |
| Estabilidade | 3 lotes seguidos sem travar/fechar |

## Máquina e navegador (medido pelo CEO)

| Item | Valor |
|---|---|
| Processador | 4 núcleos lógicos (modelo sem registro) |
| Memória RAM | navigator.deviceMemory = 16 (valor arredondado pelo navegador) |
| Sistema operacional | Windows 10 Home 22H2 (10.0.19045) |
| Navegador e versão (userAgent) | Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Claude/18.35363.2 Chrome/156.0.8078.129 Safari/537.36 MSIX |
| navigator.hardwareConcurrency | 4 |
| navigator.deviceMemory | 16 |
| Worker ligado? | Sim, nos 3 lotes |

## Medições (CEO, 07/12/2026)

| Lote | Média por foto (ms) | Maior foto (ms) | Soma do lote (s) | Maior atraso da tela (ms) | Heap JS pico (MB) | measureUAMemory pico (MB) | Pico da aba no Shift+Esc (MB) | Falhas | Meta atingida? |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 813 | 1.138 | 32,5 | 27 | 1,2 | sem registro (null) | ver nota | 0 | Sim |
| 2 | 807 | 984 | 32,3 | 19 | 0,8 | sem registro (null) | ver nota | 0 | Sim |
| 3 | 798 | 908 | 31,9 | 963 | 0,8 | sem registro (null) | ver nota | 0 | Sim (atraso da tela no limite) |
| Sem Worker (opcional) | não medido | | | | | | | | |

"Média/maior por foto" = buscar + processar. Tempo de relógio do lote ≈ soma (32,5 s; 32,3 s; 31,9 s), muito abaixo de 3 min.

Decomposição média por foto (lote 2): buscar 151 ms; decodificar 370 ms; reduzir+marca 157 ms; codificar 127 ms; prévia 2048x1365, tamanho médio 0,36 MB.

**Nota sobre memória:** o Gerenciador de tarefas do navegador (Shift+Esc) não está disponível no painel do app. Medição substituta: pico do maior processo do app Claude no Windows (working set, amostrado a cada 1,5 s durante os lotes 2 e 3) = **917 MB**, abaixo de 1,5 GB. Esse número inclui o app inteiro, não só a aba (superestima a aba). measureUserAgentSpecificMemory retornou null. Grau de confiança: médio.

**Nota sobre o lote 3:** o maior atraso da tela (963 ms) ficou perto do limite de 1 s. Durante esse lote o CEO rodava ao mesmo tempo a amostragem de memória no PowerShell e scripts de automação no navegador, o que provavelmente causou o pico (hipótese, não confirmada). Repetir em Chrome/Edge comum, sem outras cargas, na E3.

## Recomendação

- Todas as metas atingidas nos 3 lotes: **seguir** com prévias no navegador (DEC-0008).
- Alguma meta falhou: aplicar plano B na ordem da seção 6.2: (1) Worker (já em uso; se o teste foi sem Worker, repetir com), (2) reduzir resolução intermediária (ex.: `createImageBitmap` com `resizeWidth`), (3) exigir mais memória, (4) só em último caso processamento no servidor (custo, exige aprovação).

Recomendação: **SEGUIR** com prévias geradas no navegador (DEC-0008). Todas as metas foram atingidas nos 3 lotes, com folga grande no tempo (~0,8 s por foto contra 4 s; ~32 s por lote contra 3 min) e memória estimada abaixo do limite. Pendências para a E3: medir o pico de memória da aba no Chrome/Edge comum (Shift+Esc), repetir o teste de atraso da tela sem cargas paralelas e testar numa máquina mais fraca (a do piloto, quando disponível).

## Limitações conhecidas

- Imagens sintéticas (gradiente, ondas, ruído) podem decodificar em tempo diferente de fotos reais; a ordem de grandeza (6000x4000, ~25 MB) é a mesma.
- Esta prova mede a decodificação completa (pior caso); `resizeWidth` na decodificação pode ser mais rápido e é a primeira otimização a testar.
- Não mede o envio ao servidor (meta "processamento + envio ≤ 5 min" será medida na E3) nem a miniatura.
- Foram verificados por teste automático só o servidor (rotas, recusas, CSP); o JS do navegador foi executado pelo CEO no navegador do app (3 lotes), não por teste automático.

## Arquivos

`app/src/web/provas.ts`, `app/src/nucleo/manipulador.ts` (rota mínima), `app/src/nucleo/config.ts` (campo opcional `provas`), `app/src/adaptadores/local/servidor.ts` (leitor e `PROVAS=1`), `app/provas/p0b/*.js`, `app/test/provas.test.ts`.
