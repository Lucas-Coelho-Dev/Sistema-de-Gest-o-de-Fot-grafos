# R6 Refino: alvos de toque, zoom 200% e horizontal (TSK-0048)

Medida: elemento interativo visivel (a, button, input, select, textarea, summary) com largura ou altura < 44 px, em 16 telas
(landing, login e 14 telas do painel), nos 10 perfis do e2e. Dados brutos: `refino-antes/<perfil>.json` (antes) e
`refino-dados/<perfil>.json` (depois, todas as listas vazias).

## Antes (15 a 16 por perfil; 16 elementos distintos)

| Tela | Elemento | Tamanho | Correcao (so CSS) |
|---|---|---|---|
| landing (cabecalho e rodape) | link da marca "Primeira Luz" | 114x26 | `.marca` vira inline-flex com min-height 44 px (`landing-estilos.ts`) |
| consentimentos | 4 botoes de opcao (sim/nao x 2 perguntas) | 22x22 | rotulo associado com min-height 48 px (`.choice label`); ver excecao 2 |
| ensaio-novo | 2 botoes de opcao (estudio/externo) | 22x22 | idem |
| ensaio | link do cliente (`dd > a`) | 126x20 (42x99 a 768 px) | link com min-height 48 px e coluna do `dl.kv` flexivel (corrigiu tambem a quebra do nome em 3 linhas a 768 px) |
| agenda-semana | 7 links de dia (Seg 07/12 ... Dom 13/12) | 65 a 117 x 20 | `.week h3 a` inline-flex com min-height 48 px |

Em iPad (820 e 800 px) eram 15 (a marca do cabecalho da landing nao aparece nesses perfis).

## Depois

0 elementos abaixo de 44 px em todas as telas e nos 10 perfis. `e2e/alvos.spec.ts` agora REPROVA se houver algum.

## Excecoes justificadas (tambem em `e2e/ajuda.ts`, funcao `alvosPequenos`)

1. Link dentro de texto corrido (`p`, `.prosa`, `li.texto`, `small`): WCAG 2.5.8, excecao "em linha".
2. Caixa de marcar/botao de opcao nativo (22x22) cujo rotulo associado (`label for`, que aciona o mesmo controle ao tocar) mede >= 44 px: WCAG 2.5.8, excecao "controle equivalente". Rotulo medido: 48 px de altura.
3. Elementos fora da tela (link de salto, ate receber foco): nao sao alvo enquanto invisiveis.
Nenhuma outra excecao: nenhum botao, link de menu, campo ou resumo ficou isento.

## Zoom de 200% e celular na horizontal (`e2e/zoom-horizontal.spec.ts`)

Zoom de 200% = metade da largura em px CSS: 640x360 (de 1280), 720x450 (de 1440), 360x400 (de 720).
Horizontal: 844x390 (iPhone 13), 851x393 (Pixel 5), 667x375 (iPhone SE). Rodado em Chromium desktop e WebKit (iPhone 13).
Em cada viewport e em cada uma das 16 telas: sem rolagem horizontal (scrollWidth <= innerWidth), nenhuma acao perdida
(todo link, botao e formulario alcancavel na tela cheia continua alcancavel; menu "Mais" aberto na contagem) e nenhum alvo < 44 px.
Resultado: passou.

## Outros itens

- Landing: removidos os 3 cartoes "Espaco reservado" da prova social (a secao fica so com o texto "estudio-piloto"; nenhuma pessoa ou estudio citado). CSS `.cartao-tracejado` removido (sem uso).
- `tema.ts`: `voltar` so aceita caminho ASCII imprimivel; caractere acima de U+007E cai no destino padrao (antes: erro em Headers e HTTP 400). Testes em `test/tema.test.ts`.
- Ficha da cliente: removido o botao "Voltar a lista" (permanece o link "Voltar para ..." do cabecalho).
- `InstrumentSerif-Italic.woff2`: removida do registro de rotas, do manipulador, do gerador, do arquivo embutido (regenerado) e do teste. Sem uso no CSS. A copia do prototipo em `design/sistema/prototipo/fonts/` foi mantida.
- `e2e/seguranca.spec.ts`: "ensaio de B" agora tambem compara o corpo com o de id inexistente e exige que nao contenha o id do ensaio, o nome nem o id do cliente de B.
- `design/marca/comparacao.html`: excesso de rolagem horizontal (ate 392 px em 320 a 390) corrigido com `main{grid-template-columns:minmax(0,1fr)}`; medido 0 px de excesso em 320, 360, 390 e 412.

## Testes

- `npm test`: tests 213, pass 213, fail 0.
- `npm run test:e2e`: 113 passed, 8 skipped (o spec de zoom/horizontal roda so em 2 perfis), 0 failed.
