# Protótipos R4 (TSK-0044): portal da cliente e telas futuras do painel

Abrir direto no navegador (duplo clique), sem servidor: `design/portal/index.html` e `design/painel/index.html`.
Dados de exemplo, sem backend (DEC-0017). Paleta v3 (DEC-0021), nome "Primeira Luz" (DEC-0020). Nenhuma cor nova.

## 1. Como as três telas se separam (observação do fundador)
- Landing, painel e portal são produtos de tela separados. **Não há alternador de ambiente** nestes protótipos (o seletor "Ambiente" existe só no catálogo `sistema/prototipo/index.html`).
- Painel (tema escuro): barra lateral (1280+), trilho de ícones (768-1279) e barra inferior com "Mais" (celular). Só leva a telas do painel.
- Portal (tema claro): cabeçalho próprio com marca da fotógrafa, navegação simples (Meu ensaio, Escolher fotos, Entregas, Pagamentos, Meus dados), sino de avisos e Sair. Barra inferior no celular; mesma linha de navegação sob a marca de 768 px em diante. Só leva a telas do portal.

## 2. Mapa de telas
Portal (`design/portal/`): `index` Meu ensaio (início e próximo passo) | `ensaios` Meus ensaios | `galeria` Escolher fotos (prévia protegida, contagem, ampliar) | `aprovacao` aprovar a escolha | `entregas` downloads com prazo de 20 dias | `pagamentos` saldo só leitura | `notificacoes` avisos | `dados` perfil, consentimentos, registro de acessos, pedido de exclusão.
Painel (`design/painel/`): `index` Início | `galerias` | `fotografias` (folha de contato, proteção, acessos, envio) | `selecoes` | `entregas` | `financeiro` | `relatorios` (4 gráficos SVG) | `notificacoes`.
Agenda e Clientes do painel já existem como telas reais (E1) e ficam fora deste protótipo; `painel/index.html` avisa isso.

Arquivos novos compartilhados em `design/sistema/prototipo/`: `telas.css` (complementos), `interacoes.js` (diálogos, escolha de fotos, filtros, avisos, formulários de exemplo, marca d'água), `icones.js` (sprite de ícones). `design/portal/portal.css` tem só o cabeçalho e a navegação do portal. Fontes: `sistema/prototipo/fonts/` (baixadas pela TSK-0041; este trabalho não baixa nada).

## 3. Decisões e por quê
| Decisão | Motivo (usuário-alvo) |
|---|---|
| Portal claro e fotografia protagonista no início (herói com foto grande) | Cliente é mãe/família; chega por emoção, não por tarefa. O próximo passo aparece junto da foto. |
| Um único "próximo passo" com botão principal por tela | Cliente leiga: uma ação óbvia. Regra de 1 botão primário por tela respeitada (modais de formulário têm o seu, por serem estado separado). |
| Texto honesto da proteção | Marca d'água com o nome, link com prazo, sem baixar e sem menu do botão direito, **e a frase "não impede print nem foto da tela"** na galeria, no início do portal e no painel. O bloqueio do botão direito é só dissuasão e é descrito assim. Nenhum texto promete bloquear captura. |
| Pagamentos só leitura | Não há pagamento no site. A tela diz isso e leva ao WhatsApp para combinar. |
| Prazo de 20 dias visível (número grande, barra "dia 3 de 20", aviso de que os arquivos são apagados) | Evita perda de fotos por surpresa; coerente com a retenção prevista (RSK-0007/0008). |
| Registro de acessos mostrado à cliente | Transparência; reforça a confiança sem prometer o que não dá. |
| Painel com composições variadas | Tabelas (galerias, cobranças, entregas), listas com barra de progresso (seleções), linhas do tempo (acessos, entrega, vencimentos), faixas de números, gráficos SVG (barras, linha, rosca, barras horizontais) e tabela equivalente em `<details>`. Não é tudo em cartões. |
| Escolha de foto por botão (coração) e ampliar por botão | Nenhuma ação exige arrastar (WCAG 2.5.7). |
| Marca d'água injetada por `interacoes.js` a partir de `data-marca` | Mantém o HTML curto e mostra que o nome vem do dado da cliente. Sem JS as fotos de exemplo aparecem sem a marca (só no protótipo; no produto a marca é gerada no servidor/prévia). |

## 4. Paridade de ações entre 360 e 1440 px
Mesmo HTML nas 4 faixas; só o layout muda. Tabelas viram listas rotuladas abaixo de 768 px (nenhuma coluna some). Painel: itens fora da barra inferior ficam em "Mais" (Fotografias, Entregas, Relatórios, Notificações, Sair). Portal: as 5 áreas, sino e Sair aparecem em todas as faixas (Sair vira ícone no celular, com nome acessível). Filtros, ampliar, escolher, aprovar, baixar, prorrogar, registrar pagamento e demais botões existem em todas as faixas.

## 5. Sem rolagem horizontal, por construção
`body{overflow-x:clip}`, grades `minmax(0,1fr)`, `min-width:0` nos filhos de grade, `overflow-wrap:anywhere`, tabelas viram lista no celular, chips das tabelas quebram linha, navegação do portal em `flex-wrap`, diálogos limitados a `100dvh`, valores grandes em escala `--t-2xl`. **Medido em navegador: pendente** (o CEO captura com Playwright).

## 6. Checklist de acessibilidade (WCAG 2.2 AA)
| Item | Situação |
|---|---|
| Contraste e pares de cor | Só tokens já calculados (DESIGN-SYSTEM seção 6). Nenhum par novo. Dentro da galeria clara usa-se tx-1/tx-2. |
| Estado nunca só por cor | Chips com forma + palavra; "Novo" com palavra; progresso com número e texto. |
| Teclado | Só `<a>`, `<button>`, campos nativos, `<dialog>` (foco preso, Esc fecha), `<details>`. Foco visível 3 px (branco no escuro, #1A1A1A no claro). |
| Alvos de toque | 44-48 px (botões, favoritos, navegação, "Fechar" do aviso). |
| Estrutura | `lang=pt-BR`, link "Ir para o conteúdo", `<nav aria-label>`, `<main>`, títulos em ordem, `<table>` com `caption` e `th scope`, `<ol>` nas linhas do tempo, `<fieldset>`. |
| Nome, função, valor | Ícones decorativos `aria-hidden`; botões só-ícone com `aria-label`; `aria-pressed` nos favoritos e filtros; `aria-current`; `<progress>` com rótulo; gráficos com `title`/`desc` e tabela equivalente. |
| Erros | Texto + ícone + `aria-invalid` + foco no primeiro erro (aprovação, dados, galeria nova, pagamento). |
| Mensagens de estado | Aviso flutuante com `role=status` e botão Fechar; não some sozinho (WCAG 2.2.1). |
| Movimento | `prefers-reduced-motion` global (componentes.css). |
| Ação desabilitada | "Revisar e aprovar" usa `aria-disabled` e explica o motivo no texto ("Faltam N fotos"). |

**Não verificado (sem navegador e sem execução):** contraste e rolagem medidos em navegador, leitor de tela (NVDA/VoiceOver), zoom 200/400 %, `<use href="#...">` com o sprite injetado por JS em Safari, aparência do foco dentro das fotos.

## 7. Limites assumidos
- CSP real vem do servidor; os protótipos não usam estilo nem script inline e não carregam nada externo. Não foi posta `<meta>` de CSP porque, em `file://`, `'self'` pode ser interpretado de forma diferente por navegador.
- Os ícones dependem de `icones.js` (sprite injetado). Sem JS, ficam sem ícone, mas todo botão tem texto ou `aria-label`.
- Fotos são gradientes de exemplo (`f1` a `f6`). Valores, nomes e datas são fictícios.
- O botão direito e o arrastar da imagem estão desligados só como dissuasão e isso é dito ao usuário.
