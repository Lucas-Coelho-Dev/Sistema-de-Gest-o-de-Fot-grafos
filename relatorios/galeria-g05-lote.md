# Lote de envio da galeria (G05, TSK-0057): 40 fotos sintéticas de ~25 MB com 1 falha forçada

Medido em 2026-12-09 pelo teste automático `e2e/galeria-envio.spec.ts` (Playwright, Chromium 159.0.8154.6, perfil desktop-chrome-1440), contra o servidor real do e2e em 127.0.0.1:4331 (banco temporário, armazenamento em pasta). Imagens **sintéticas** (gerador `provas/gerador-imagens.ts`, 6000 x 4000), nenhuma foto real.

## Resultado

| Item | Valor |
|---|---|
| Arquivos no lote | 40 (1014,43 MB no total; de 25,04 a 25,46 MB cada) |
| Falha forçada | a conexão do envio da **alta da 17ª foto** foi derrubada (`route.abort("connectionreset")`), uma única vez |
| Depois da 1ª rodada | **39 de 40** enviadas, 1 falhou (mensagem "Falhou: ..." na linha da foto; botão "Tentar de novo só as que falharam") |
| Depois do reenvio | **40 de 40** enviadas, 0 falhas |
| Reenvio tocou só no que falhou? | sim: 1 alta, 1 prévia e 1 miniatura reenviadas; reservas de espaço no total: 40 (uma por foto; o reenvio reaproveita a reserva) |
| Requisições de envio no total | 41 altas, 40 prévias, 40 miniaturas, 40 conclusões |
| Tempo da 1ª rodada (39 fotos + 1 falha) | 171,6 s |
| Tempo do reenvio | 1,7 s |
| Tempo total | 173,4 s (4,33 s por foto, preparar + enviar) |
| Maior atraso da tela (ticks de 100 ms) | 343 ms (meta: <= 1000 ms) |
| Heap JS no fim (indicativo, só Chrome) | 10,00 MB |
| Pico de memória da aba (Shift+Esc) | **sem registro**: o teste automático não lê o Gerenciador de Tarefas; medir no roteiro de aceite (G16) |
| Erros de página no console | 0 |

## Prévias e miniaturas geradas no navegador (as 40)

| Medida | Prévia | Miniatura | Limite |
|---|---|---|---|
| Tamanho (mín / média / máx) | 0,39 / 0,40 / 0,41 MB | 10,8 / 11,3 / 11,9 KB | prévia <= 0,6 MB; miniatura <= 60 KB |
| Lado maior (máx) | 2048 px | 400 px | 2048 px / 400 px |
| JPEG válido (marcadores, EOI) | 80 de 80 | | todos |
| Com Exif/APP1/GPS | 0 de 80 | | nenhum |

- 10 prévias de amostra (1 a cada 4 fotos): `relatorios/galeria-g05-amostras/previa-01.jpg` a `previa-10.jpg`. Captura da 1ª rodada com a falha: `relatorios/galeria-g05-lote-falha-forcada.jpg`.
- Teste com EXIF e GPS na foto de entrada: `e2e/galeria-envio.spec.ts` (primeiro teste); amostras `exif-gps-previa.jpg` e `exif-gps-miniatura.jpg`.
- Navegador do teste: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.6 Safari/537.36.

## Limitações

- Servidor e navegador na **mesma máquina** (localhost): o tempo de envio pela internet não está medido; a meta "processar + enviar <= 5 min" fica para a G16 no computador do fundador.
- Imagens sintéticas (gradientes e ruído) decodificam em tempo diferente de fotos reais; mesma ordem de grandeza (6000 x 4000, ~25 MB).
- A marca d'água é aplicada no navegador e **não é verificada pelo servidor** (risco aceito A2 do plano, seção 4.3); a conferência humana é o "ver como a cliente". O teste confere a marca no centro só em imagem lisa (primeiro teste).
- A falha forçada é de rede (conexão derrubada); falhas de tipo/tamanho/limite de fotos são recusadas sem reenvio automático.
