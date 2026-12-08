# Câmara Escura: auditoria visual e sistema de design (TSK-0040)

Autora: Lia (Designer UX/UI). Data: 08/12/2026. Projeto PRJ-0001. Decisões de origem: DEC-0016, DEC-0017.
Protótipo: `prototipo/index.html` (abrir direto no navegador; sem servidor, sem rede). Nenhum arquivo de `src/` ou `design/e1/` foi alterado.

Legenda: **FATO** = lido no código ou calculado; **INFERÊNCIA** = deduzido; **HIPÓTESE** = a validar. Não recebi a imagem de referência do fundador: trabalhei só pela descrição (fundo escuro, tipografia expressiva, gradientes azul/violeta, grades sutis, cartões sofisticados). **A paleta azul/violeta foi substituída pela DEC-0019 (neutros + âmbar); ver seções 3, 5, 6 e 17.** Trechos históricos (seção 16) citam a paleta antiga.

---

## 1. Fontes de instrução e conflitos

| Instrução | Situação |
|---|---|
| Skill Frontend Design | Não achada na 1ª passada (busca no caminho padrão). **Lida na 2ª passada** (caminho informado pelo CEO) e aplicada: ver seção 16. |
| Skill Design System | **Não encontrada** (mesma busca). Estrutura abaixo (tokens, escala, componentes, estados, acessibilidade) segue prática padrão de design systems. |
| Web Design Guidelines (Vercel) | Lida (`SKILL.md` + `references/command.md`); usada como checklist na seção 11. |

Conflitos registrados e como resolvi (ordem: regras da empresa > fundador > Frontend Design > Design System > Web Design Guidelines):

1. **CSP sem `unsafe-inline` x animações/estilos dinâmicos comuns.** Regra da empresa vence: zero `style=`, zero `<script>` inline, só arquivos `.css`/`.js` próprios; larguras de barras e SVG por classes (`p-60`, atributos SVG), não por estilo inline.
2. **Fundador (gradientes) x "evitar excesso de gradiente" x Frontend Design.** Resolvido: gradientes só funcionais (véu de legibilidade sobre foto, máscara da grade); após a DEC-0019 não há gradiente colorido. Botões e cartões comuns são chapados.
3. **Web Design Guidelines "Title Case" nos botões x português.** Ignorada (a própria skill da empresa já exclui). Uso a capitalização normal do português.
4. **Web Design Guidelines "preload de fonte e preconnect a CDN" x "nada externo".** Fontes locais: `preload` só de arquivo do próprio servidor; sem `preconnect`.
5. **Frontend Design "fundo com textura/efeitos" x desempenho e contraste.** Grade e halo ficam só no cabeçalho de página, com máscara radial; nunca atrás de texto de leitura longa.
6. **Web Design Guidelines pede `<meta theme-color>` e `color-scheme: dark`:** adotados, sem conflito.

---

## 2. Parte A: auditoria do visual atual

Fontes lidas: `src/web/estilos.ts` (199 linhas), `src/web/pagina.ts`, nomes de rotas em `src/web/rotas-*.ts`.

### 2.1 Áreas de tela atuais (9)

| # | Área | Rotas (inferidas dos arquivos de rotas) | Estado hoje |
|---|---|---|---|
| 1 | Acesso | `/entrar` (erro, bloqueado, sessão expirada), `/sair` | Funciona |
| 2 | Início do dia | `/inicio` | Funciona |
| 3 | Clientes | `/clientes`, `/clientes/novo`, ficha, `/editar`, `/arquivar`, `?arquivada=1` | Funciona |
| 4 | Dados sensíveis e consentimentos | `/clientes/:id/saude`, `/clientes/:id/consentimentos` | Funciona |
| 5 | Agenda | `/agenda` (dia, semana, mês) | Funciona |
| 6 | Ensaios | `/ensaios/novo`, `/ensaios/:id`, `/status`, `/remarcar`, aviso de conflito | Funciona |
| 7 | Mensagens WhatsApp | `/ensaios/:id/mensagem/confirmar` e `/lembrar` (wa.me) | Funciona |
| 8 | Configurações | `/configuracoes` (estúdio e modelos de mensagem) | Funciona |
| 9 | Histórico de ações | `/auditoria` (paginado) | Funciona |

Menu atual (`MENU` em `pagina.ts`): Início, Agenda, Clientes, "Financeiro (em breve)", "Galerias (em breve)", Configurações, Histórico de ações, Sair. Os dois "em breve" são texto sem link.

### 2.2 Inventário de componentes (FATO, `estilos.ts`)

Casca (`.app`, `.content`, `.top`, `.nav`), `.card`, grades `.grid-2/.grid-3`, botões (`.btn` + secondary, danger, danger-solid, quiet, block, desabilitado), campos (texto, select, textarea, `.choice`, fieldset), `.alert` (4 tipos), `.chip` de status (5), `.where`, `.sens`, listas `.list/.row`, segmentado `.seg`, `.datebar`, agenda dia (`.slot/.ev`), semana (`.week/.mini`), mês (`.month`), login (`.auth`), `.hist`, `dl.kv`, `details`, `.preview`, `.note`.

### 2.3 Limites encontrados

| Tema | Achado (FATO) | Consequência |
|---|---|---|
| Faixas de tela | Um único ponto de corte grande (`min-width:900px`); auxiliares em 600 e 480. Nada entre 600 e 900 nem acima de 1100 px de conteúdo (`.content{max-width:1100px}`) | Tablet (768-1024) cai na faixa de celular até 899 px (barra inferior esticada) e salta para menu lateral de 248 px em 900; em 1920 sobram bordas vazias |
| Área segura | Nenhum `env(safe-area-inset-*)`; viewport sem `viewport-fit=cover` | Barra inferior pode ficar sob o indicador do iPhone; em paisagem os cantos cortam |
| Tema escuro | Só tema claro (`--bg:#F6F4F1`); sem `color-scheme`, sem `theme-color` | Campos nativos e barras de rolagem claros em tema escuro; sem identidade |
| Tipografia | `system-ui,"Segoe UI",Roboto,Arial`; escala só h1 1.5rem, h2 1.2rem, h3 1.05rem | Aspecto genérico; sem hierarquia expressiva; sem números tabulares fora da agenda |
| Ícones | Nenhum; navegação só por texto | Barra inferior com 8 rótulos de texto em 360 px fica apertada (INFERÊNCIA: rótulo longo "Histórico de ações" quebra) |
| Movimento | Nenhuma transição ou animação; sem `prefers-reduced-motion` | Sem feedback de microinteração; nada a corrigir em acessibilidade de movimento hoje |
| Profundidade | Um só tipo de cartão (`.card`, borda + fundo) repetido em tudo | Aparência de painel administrativo padrão |
| Toque e rolagem | `touch-action` e `overscroll-behavior` ausentes; sem folhas/modais | Atraso de toque duplo em alguns navegadores; sem padrão para modais |
| Listas longas | Mês usa tabela de 7 colunas com ajuste em 360 px; `.tabela-rolavel` permite rolagem horizontal | Rolagem horizontal existe como escape; o objetivo agora é eliminá-la nas telas novas |
| Pontos positivos a preservar | Pares de cor calculados, alvo de toque 48 px, link "Ir para o conteúdo", `aria-current`, `role=alert/status`, foco visível 3 px, status com texto e forma (riscado, tracejado), sem estilo inline | Mantidos no novo sistema |

### 2.4 Mapa dos 3 ambientes

Legenda de entrega: **Real** = já funciona com backend; **Protótipo** = tela navegável com dados de exemplo, sem backend até E2/E3 (DEC-0017). A entrega Real do redesign é só a camada visual (não muda rotas, banco, API nem autenticação, DEC-0016).

**A. Landing (pública)** (tudo Protótipo/estático; sem formulário que envie dados reais)
1. Topo e promessa (fotografia como protagonista)
2. Como funciona (agenda, clientes, galeria, entrega)
3. Galeria protegida: texto honesto (dissuasão e rastreabilidade; **não** promete impedir captura de tela, RSK-0001)
4. Para quem (gestante, recém-nascido, família, datas especiais)
5. Planos (preços marcados como **hipótese**)
6. Perguntas frequentes
7. Chamada final e entrada no sistema
Sem depoimentos inventados (DEC-0017).

**B. Portal do cliente** (Protótipo; backend na E2/E3)
1. Entrada por link temporário
2. Boas-vindas e resumo do ensaio
3. Galeria de prévias (marca d'água) e escolha de favoritas
4. Entrega final e download
5. Pagamentos e saldo
6. Contato com o estúdio

**C. Painel do fotógrafo**
| Tela | Estado |
|---|---|
| Acesso, Início, Clientes (e ficha), Dados sensíveis/consentimentos, Agenda (3 visões), Ensaios, Mensagens WhatsApp, Configurações, Histórico | **Real** (as 9 áreas acima) |
| Financeiro (cobranças, sinal, saldo, gráficos) | Protótipo |
| Galerias (envio, prévias, marca d'água) | Protótipo |
| Seleção de fotos da cliente | Protótipo |
| Entregas | Protótipo |
| Agenda especial (DEC-0012) | Protótipo |

---

## 3. Parte B: direção de arte "Câmara Escura"

**Conceito (revisado pela DEC-0019).** A interface é a sala de revelação: **neutra de verdade** (cinzas sem tom azul) e silenciosa, para que a **fotografia seja a única coisa colorida** na tela. Há um único destaque, o âmbar-avermelhado da luz de segurança do laboratório, e só em ação principal, favorito e seleção. Azul elétrico e violeta saíram do sistema.

**Por que a paleta mudou** (DEC-0019): (1) o público final são mães e famílias, e azul/violeta frio é estética de ferramenta para programadores; (2) fundo tingido de azul altera a percepção do tom de pele, e a avaliação de imagem usa cinza neutro; (3) "quase preto + um acento vivo" é um clichê apontado pela skill Frontend Design. Foi mantida toda a estrutura aprovada: componentes, tipografia Instrument, galeria folha de contato, 4 faixas, acessibilidade.

**Três ambientes, dois temas.** Painel = grafite escuro neutro. Portal = claro neutro tipo papel de álbum fine art (cinza-branco `#F2F2F2` e branco, deliberadamente **não** o creme `#F4F1EA`), com a galeria sobre cinza neutro `#D6D6D6` e opção "ver no escuro". Landing = seções alternando claro e escuro, com fotografias grandes.

**Assinaturas** (revisadas na 2ª passada; seção 16): a ousadia fica na galeria, o resto é discreto.
1. **Galeria como "folha de contato"** (único lugar ousado): marcas de corte nos cantos, perfuração de filme, fotograma numerado em serifa, foto destaque dupla, marca d'água.
2. Serifa (Instrument Serif) em títulos de página e números grandes, em uma só cor, sem palavra destacada.
3. Quatro estruturas de cartão com função (simples, faixa, palco, luz).
4. Grade de 48 px com máscara radial só no cabeçalho de página.

Foto protagonista: quadro com `aspect-ratio`, foto de borda a borda, a interface vira legenda sobre um véu local (não painel de vidro).

---

## 4. Tipografia, fontes e escala

### 4.0 Regra tipográfica (TSK-0049, 08/12/2026, após feedback do fundador: "Aqui tem 3 fontes, não gostei")

1. **Duas famílias, nunca mais.** Instrument Serif (regular) só para títulos e números grandes (escala 2xl a 4xl). Instrument Sans para todo o resto: texto, botões, rótulos, menus, tabelas, legendas.
2. **Sem itálico decorativo.** Nenhum itálico em frases de apoio, citações ou destaques. Ênfase se faz com peso (Sans 600) ou com a posição, não com outra fonte. O arquivo `InstrumentSerif-Italic.woff2` deixa de ser carregado e pode ser descartado.
3. **No máximo 2 estilos por tela:** "título" (serifa) e "texto" (Sans, pode variar tamanho e peso 400/600). Uma terceira aparência (itálico, serifa em texto corrido, mono) é proibida.
4. **Monoespaçada** só no catálogo do protótipo, para códigos hexadecimais; nunca em telas do produto.
5. Marca (logo) é desenho em traço, não conta como fonte.

**Por que:** (a) o fundador viu 3 aparências no mesmo trecho (serifa de título, Sans de texto e serifa itálica) e rejeitou; (b) o público é fotógrafa e cliente leigas, e duas vozes bastam para separar "título" de "informação"; (c) menos fontes significa menos download e carregamento mais rápido no celular; (d) a serifa fica rara e, por isso, continua especial.

**Como verificar:** buscar `font-style:italic`, `<em>`, `<i>` e `font-family` fora de `var(--f-display)` e `var(--f-ui)`; nenhum resultado fora desta regra. Itálico nas telas reais: o desenvolvedor remove (landing em `src/web/landing.ts`).

### 4.1 Fontes escolhidas (todas gratuitas, licença livre, servidas localmente)

| Papel | Fonte | Licença | Fonte oficial |
|---|---|---|---|
| Display (títulos e números grandes) | Instrument Serif (somente regular; sem itálico, ver 4.0) | SIL Open Font License 1.1 (confirmado no repositório) | https://github.com/Instrument/instrument-serif ; https://fonts.google.com/specimen/Instrument+Serif |
| Interface e texto | Instrument Sans (variável: peso 400-700, largura 75-100) | SIL OFL 1.1 (confirmado) | https://github.com/Instrument/instrument-sans ; https://fonts.google.com/specimen/Instrument+Sans |
| ~~Rótulos e dados~~ | ~~JetBrains Mono~~ **removida na 2ª passada** | (era OFL 1.1) | Não baixar. Códigos técnicos (ex.: valores hexadecimais) usam a monoespaçada do sistema (`ui-monospace`). |

Consultado em 08/12/2026 (páginas oficiais dos repositórios). **Para o desenvolvedor:**
- Baixar dos repositórios oficiais, converter ou usar os `.woff2` e salvar em `/assets/fonts/` (o protótipo espera `prototipo/fonts/InstrumentSans-Variable.woff2`, `InstrumentSerif-Regular.woff2`). O itálico foi retirado (regra 4.0). Guardar o texto da OFL junto.
- **A verificar no download (não confirmado nas páginas):** formatos `woff2` disponíveis, estilos exatos de Instrument Serif e cobertura de acentos do português (á, ã, ç, õ, ê etc.). Instrument Sans declara 389 idiomas (FATO da página); Instrument Serif declara 374 glifos latinos para 86 idiomas (FATO). Abrir a palavra "ação coração João" em cada fonte antes de aprovar.
- Se Instrument Serif falhar na verificação de acentos: substituir por **Fraunces** (OFL, https://github.com/undercasetype/Fraunces), sem outras mudanças (os tokens são variáveis).
- CSP: `font-src 'self'`; `font-display: swap`; reserva já nos tokens (Georgia; Segoe UI/system-ui; Cascadia/Consolas).
- Nenhuma Inter, Roboto, Arial ou Space Grotesk como fonte principal.

### 4.2 Escala (tokens em `tokens.css`)

| Token | Tamanho | Uso | Família |
|---|---|---|---|
| 4xl | 44-96 px (fluido) | Títulos de landing, números de impacto | Serifa |
| 3xl | 36-64 px | Título de página, valor de métrica | Serifa |
| 2xl | 28-40 px | Título de seção | Serifa |
| xl | 22-28 px | Subtítulo de cartão grande | Sans 600 |
| lg | 18 px | Título de cartão | Sans 600 |
| md | 16 px / 1,55 | Texto corrido | Sans 400 |
| sm | 14 px | Apoio, dicas, botões | Sans |
| xs | 12 px | Eixo de gráfico, notas | Sans, caixa normal |

Regras: `text-wrap: balance` em títulos, `pretty` em parágrafos; `font-variant-numeric: tabular-nums` em valores, datas e tabelas; texto corrido até 62-68 caracteres; `…` e aspas curvas; espaço não separável antes de unidades (`10&nbsp;MB`); nomes de marca com `translate="no"`.

---

## 5. Cores, grade, espaçamento, forma, movimento

**Cores** (valores em `tokens.css`; pares na seção 6).

| Token | Escuro (painel, landing escura) | Claro (portal, landing clara) |
|---|---|---|
| bg-0 página / bg-1 cartão / bg-2 campo / bg-3 hover e chip | `#121212` / `#181818` / `#1F1F1F` / `#2A2A2A` | `#F2F2F2` / `#FFFFFF` / `#FAFAFA` / `#E6E6E6` |
| tx-1 / tx-2 / tx-3 | `#EDEDED` / `#B0B0B0` / `#999999` | `#1A1A1A` / `#4A4A4A` / `#626262` |
| line-ui (borda de controle) | `#7A7A7A` | `#7F7F7F` |
| **acc (destaque único)** / hover / texto sobre ele | **`#F2612B`** / `#FF7A45` / `#121212` | **`#C73F14`** / `#A8340F` / `#FFFFFF` |
| ok / warn / err | `#5CCB8A` / `#E5C04B` / `#F2777A` | `#1B6E3C` / `#7A4A00` / `#B3261E` |
| foco | `#FFFFFF` | `#1A1A1A` |
| galeria | `#141414` | `#D6D6D6` |

Todos os neutros têm croma zero (R=G=B). O âmbar `#F2612B` é um vermelho-alaranjado saturado, de matiz próximo ao da lâmpada de segurança; não é o terracota dessaturado `#D97757`. No tema claro ele escurece (`#C73F14`) para sustentar texto branco.

**Uso do destaque (regra fechada).** O âmbar aparece **somente** em: (1) botão de ação principal (no máximo 1 por tela), (2) favorito marcado na galeria (`#F2612B` sobre o véu da foto) e (3) seleção (caixa marcada, `accent-color`). **Proibido:** links, navegação ativa, gráficos, status, títulos, bordas decorativas, fundos de seção. Todo o resto é neutro: link em tx-1 sublinhado, navegação ativa em negrito com marca tx-1, gráficos em tons de cinza, "luz" (cartão de destaque) por borda mais clara.

**Orçamento por tela:** 1 botão primário âmbar (**exceção documentada:** a página-catálogo `prototipo/index.html` mostra 6 `.btn-primary` porque exibe variações e estados do componente; não é uma tela de produto. Todas as telas de `design/portal/` e `design/painel/` respeitam 1 por tela); no máximo 1 cartão "luz"; halo neutro no cabeçalho. Título nunca leva gradiente nem palavra destacada. Nenhum gradiente colorido no sistema.

**Grade e espaçamento.** Escala base 4: 4, 8, 12, 16, 24, 32, 48, 64, 96. Margem lateral 16 (celular), 24 (tablet), 32 (notebook+). Container 1200 px (1480 a partir de 1760). 12 colunas a partir de 1280; 2-3 a partir de 768; 1 no celular. Intervalo entre cartões 16; entre seções 64.

**Forma e profundidade.** Raios 6 (ficha, fotos), 10 (campos, botões), 16 (cartões grandes, folhas). Sombras em três níveis (`--sombra-1/2/3`) com realce interno de 1 px no topo (luz vinda de cima), em vez de borda grossa. Sem vidro fosco generalizado: o único translúcido é a barra de navegação inferior (96% opaca).

**Texturas.** Grade 48 px (linhas `--line`, opacidade 45%) com máscara radial no cabeçalho; halo neutro (branco 5% no escuro, preto 4% no claro). Perfuração de filme (círculos em CSS) só na galeria.

**Movimento** (`--dur-1` 120 ms, `-2` 220 ms, `-3` 480 ms; `--ease` cubic-bezier(.2,.7,.2,1)).
- Entrada: **uma só** sequência de carregamento (cabeçalho da página). Sem entrada em cada cartão e sem hover em todo cartão; movimento que responde à ação (folha que abre, favorito, barras que crescem ao aparecer o gráfico) continua.
- Barras de gráfico crescem da base; folha sobe 16 px; ponto "agora" da linha do tempo pulsa; foto amplia 4% no hover.
- Só `transform` e `opacity` (e cor em transições curtas listadas por propriedade). Nunca `transition: all`.
- `prefers-reduced-motion: reduce` desliga todas as animações e reduz transições a 0,01 ms (regra global no fim de `componentes.css`).
- Nenhum movimento automático dura mais de 5 s sem fim: o pulso é decorativo e para sob redução de movimento.

---

## 6. Contraste WCAG 2.2 AA (cálculo)

Método: luminância relativa WCAG (sRGB linearizado; L = 0,2126 R + 0,7152 G + 0,0722 B) e razão (L1 + 0,05) / (L2 + 0,05). Cálculo feito à mão com precisão de duas casas; **sem execução de ferramenta**. Recomendo reconferir com um verificador automático antes de produção (pendência de QA). Mínimos: texto normal 4,5:1; texto grande (>= 24 px, ou >= 18,66 px em negrito) 3:1; componentes de interface e gráficos 3:1.

**Nova paleta (DEC-0019, TSK-0046): todos os pares foram recalculados.** Não há script: o ambiente desta tarefa não tem Bash, então o cálculo é manual e está documentado aqui; **a QA deve rodar um verificador automático (ou um script Node sem dependências com a fórmula acima) sobre os valores de `tokens.css` antes de produção.** Os neutros são cinzas puros (R=G=B), então L depende de um só canal, o que reduz erro de cálculo.

Luminâncias (L), tema **escuro**: bg-0 `#121212` 0,0061; bg-1 `#181818` 0,0091; bg-2 `#1F1F1F` 0,0137; bg-3 `#2A2A2A` 0,0231; galeria escura `#141414` 0,0070; tx-1 `#EDEDED` 0,8468; tx-2 `#B0B0B0` 0,4340; tx-3 `#999999` 0,3186; line-ui `#7A7A7A` 0,1948; acc `#F2612B` 0,2760; acc-hi `#FF7A45` 0,3562; ok `#5CCB8A` 0,4681; warn `#E5C04B` 0,5487; err `#F2777A` 0,3348; focus `#FFFFFF` 1,0.
Tema **claro**: bg-0 `#F2F2F2` 0,8879; bg-1 `#FFFFFF` 1,0; bg-2 `#FAFAFA` 0,9560; bg-3 `#E6E6E6` 0,7918; galeria `#D6D6D6` 0,6727; tx-1 `#1A1A1A` 0,0103; tx-2 `#4A4A4A` 0,0685; tx-3 `#626262` 0,1222; line-ui `#7F7F7F` 0,2123; acc `#C73F14` 0,1575; acc-hi `#A8340F` 0,1082; ok `#1B6E3C` 0,1171; warn `#7A4A00` 0,0904; err `#B3261E` 0,1106.

Mapa por ambiente (cada ambiente usa um ou os dois temas; não há pares extras):
- **Painel da fotógrafa**: tema escuro.
- **Portal da cliente**: tema claro; a faixa da galeria usa `--gal-bg` (cinza neutro `#D6D6D6`); botão "Ver no escuro" troca o invólucro da galeria para o tema escuro com fundo `#141414`.
- **Landing**: seções alternam tema escuro e claro; fotos grandes em largura total; o destaque âmbar só no botão principal.

### 6.1 Texto (mínimo 4,5:1)

| Par (primeiro plano sobre fundo) | Escuro | Claro | Resultado |
|---|---|---|---|
| tx-1 sobre bg-0 | 16,00 | 15,55 | Passa |
| tx-1 sobre bg-1 | 15,16 | 17,40 | Passa |
| tx-1 sobre bg-2 | 14,08 | 16,67 | Passa |
| tx-1 sobre bg-3 | 12,26 | 13,95 | Passa |
| tx-1 sobre galeria (`gal-bg`) | 15,73 | 11,98 | Passa |
| tx-2 sobre bg-0 | 8,63 | 7,92 | Passa |
| tx-2 sobre bg-1 | 8,18 | 8,86 | Passa |
| tx-2 sobre bg-2 | 7,60 | 8,49 | Passa |
| tx-2 sobre bg-3 | 6,62 | 7,11 | Passa |
| tx-2 sobre galeria | 8,49 | 6,10 | Passa |
| tx-3 sobre bg-0 | 6,57 | 5,45 | Passa |
| tx-3 sobre bg-1 | 6,23 | 6,10 | Passa |
| tx-3 sobre bg-2 (placeholder) | 5,79 | 5,84 | Passa |
| tx-3 sobre bg-3 | 5,04 | 4,89 | Passa |
| tx-3 sobre galeria | n/a | 4,20 | **Reprova: proibido usar tx-3 dentro da galeria clara** (a galeria usa só tx-1 e tx-2) |
| err (mensagem de erro) sobre bg-0 | 6,86 | 5,84 | Passa |
| err sobre bg-1 | 6,51 | 6,54 | Passa |
| err sobre bg-2 | 6,04 | 6,27 | Passa |
| err sobre bg-3 | 5,26 | 5,24 | Passa |
| ok (variação "+3") sobre bg-1 | 8,76 | 6,28 | Passa |
| ok sobre bg-0 | 9,24 | 5,61 | Passa |
| on-acc sobre acc (botão primário) | 5,82 | 5,06 | Passa |
| on-acc sobre acc-hi (hover) | 7,25 | 6,64 | Passa |
| bg-0 sobre err (botão de perigo no hover) | 6,86 | 5,84 | Passa |
| on-foto `#F5F5F5` sobre véu `rgba(10,10,10,.78)` no pior caso (foto branca, véu composto = L 0,0512) | 9,52 | 9,52 | Passa |
| Texto de chip (tx-1 sobre o fundo bg-0 do chip) | 16,00 | 15,55 | Passa |
| Texto de gráfico (tx-3 sobre bg-1) | 6,23 | 6,10 | Passa |
| Link (tx-1, sublinhado) | igual a tx-1 | igual a tx-1 | Passa |
| tx-dis `#666666` / `#9A9A9A` sobre bg-2 (desabilitado) | 2,87 | 2,70 | Isento (componente inativo, WCAG 1.4.3); nunca usar para texto ativo |

### 6.2 Não texto (mínimo 3:1)

| Par | Escuro | Claro | Resultado |
|---|---|---|---|
| line-ui (borda de campo e botão) sobre bg-0 | 4,37 | 3,58 | Passa |
| line-ui sobre bg-1 | 4,14 | 4,00 | Passa |
| line-ui sobre bg-2 (campo dentro de cartão) | 3,84 | 3,84 | Passa |
| line-ui sobre bg-3 | 3,35 | 3,21 | Passa (menor razão do sistema entre pares de interface) |
| line-ui sobre galeria clara | n/a | 2,76 | **Reprova: na galeria os botões usam borda tx-2** (6,10 sobre `#D6D6D6`; 8,49 sobre `#141414`) |
| focus sobre bg-0 | 18,73 | 15,55 | Passa |
| focus sobre bg-1 | 17,76 | 17,40 | Passa |
| focus sobre bg-3 | 14,36 | 13,95 | Passa |
| acc (botão primário) sobre bg-0 | 5,82 | 4,52 | Passa |
| acc sobre bg-1 | 5,51 | 5,06 | Passa |
| acc sobre bg-2 | 5,12 | 4,85 | Passa |
| acc sobre bg-3 | 4,46 | 4,06 | Passa |
| acc sobre galeria clara | n/a | 3,48 | Passa |
| acc-foto `#F2612B` (favorito marcado) sobre o véu, pior caso | 3,22 | 3,22 | Passa (**menor razão entre todos os pares usados**; margem pequena, manter o véu em 78%) |
| on-foto (coração não marcado) sobre o véu | 9,52 | 9,52 | Passa |
| Borda de chip e alerta: ok / warn / err sobre bg-0 | 9,24 / 10,68 / 6,86 | 5,61 / 6,68 / 5,84 | Passa |
| Séries de gráfico tx-1 / tx-3 / line-ui sobre bg-1 | 15,16 / 6,23 / 4,14 | 17,40 / 6,10 / 4,00 | Passa |
| Fio decorativo `--line` (`#262626` / `#DADADA`) | n/a | n/a | Decorativo (não carrega informação) |

**Menor razão de texto: 4,89:1** (tx-3 sobre bg-3, claro). **Menor razão geral: 3,22:1** (favorito marcado sobre o véu da foto, não texto). Nenhum par usado reprova.

### 6.3 Estados sem depender só de cor

| Estado | Pista 1 (forma) | Pista 2 (texto) | Pista 3 (cor, reforço) |
|---|---|---|---|
| Sucesso | Ícone de check; chip com círculo cheio | "Sucesso:" / "Confirmado" | verde |
| Aviso | Ícone de triângulo; chip com triângulo | "Aviso:" | âmbar-amarelo (`warn`, distinto do destaque) |
| Erro | Ícone de losango com X; chip com losango; campo com borda de 2 px | "Erro:" na frase | rosa-avermelhado |
| Informação | Chip com anel | palavra do estado | neutro |
| Cancelado | Texto riscado | "Cancelado" | cinza |
| Favorito marcado | Coração preenchido (`aria-pressed`) | contador "N fotos escolhidas" | âmbar |

O destaque âmbar (`acc`) nunca é a única pista de nada: botão primário tem texto; favorito tem preenchimento e contador.

Observação de matiz: `warn` fica amarelo (`#E5C04B` escuro, marrom `#7A4A00` claro) e `err` rosa-avermelhado, para não se confundirem com o destaque âmbar-avermelhado `#F2612B`.

---

## 7. Iconografia

**Escolha: Phosphor Icons**, peso **Light** (traço fino, 1,5 px em 24 px) como padrão, **Fill** só para estado ativo (favorito, item ativo).
- Licença: MIT (confirmado na página oficial do repositório).
- Fonte oficial: https://github.com/phosphor-icons/core (SVGs em `assets/<peso>/<nome>-<peso>.svg`); site: https://phosphoricons.com. Consultado em 08/12/2026.
- Por que não Lucide (ISC), a opção mais comum: o traço uniforme de Lucide aparece em quase todo painel moderno; Phosphor oferece pesos light/duotone coerentes com a delicadeza editorial. Fallback aceito: Lucide, https://lucide.dev (ISC).
- Uso: sprite SVG local único (`<symbol>` + `<use href="#i-...">`), `aria-hidden="true"` quando decorativo; botão só com ícone leva `aria-label`. Tamanhos 16/20/24; cor `currentColor`.
- **Importante:** os 17 ícones do protótipo são **marcadores desenhados à mão** (traço 1,5 px) para provar o conjunto de uso; o desenvolvedor deve trocar pelos equivalentes do Phosphor Light: casa (house), calendário (calendar-blank), pessoas (users), carteira (wallet), imagem (image), controles (sliders-horizontal), mais (plus), lupa (magnifying-glass), check, x, reticências (dots-three), coração (heart), seta (arrow-right), cadeado (lock), alerta (warning), sair (sign-out), documento (file-text). **Não confirmei** os nomes exatos no catálogo; conferir ao baixar.
- Sem emojis em lugar nenhum.

---

## 8. Componentes (todos no protótipo)

| Componente | Detalhe-chave | Estados |
|---|---|---|
| Botão | primário (âmbar; texto escuro no tema escuro e branco no claro), secundário (contorno), fantasma, perigo (contorno vermelho; sólido no hover), ícone; mín. 48 px | repouso, hover, foco, pressionado (-1 px), desabilitado (`disabled`), carregando (`aria-busy`) |
| Campo | rótulo sempre visível, `autocomplete` e `name`, `type`/`inputmode` corretos, dica, erro ao lado com ícone e `role="alert"`, foco no primeiro erro | repouso, hover, foco, erro, desabilitado |
| Seleção e checkbox | `select` com fundo e cor explícitos (modo escuro Windows); caixa+rótulo formam um alvo só (>= 48 px) | |
| Segmentado (Dia/Semana/Mês) | links (URL reflete o estado), `aria-current` | |
| Chip de status | texto + marcador; formas: ponto, anel (ao vivo), riscado (cancelado) | 6 variantes |
| Alerta | ícone + título + texto, `role=status/alert` | ok, aviso, erro |
| Cartões | simples (com variante métrica), faixa, palco, luz; ficha (marcas de corte) só na galeria | |
| Tabela | `<table>` com `caption`, `th scope`, números alinhados à direita e tabulares; < 768 px vira lista com rótulo por célula (`data-r`) | hover de linha |
| Lista | avatar + título/subtítulo com corte (`min-width:0`, reticências) + ação | texto muito longo testado |
| Linha do tempo | `<ol>`; feito (verde), agora (anel neutro pulsante), futuro (vazado) | |
| Gráficos SVG | barras, linha+área+meta tracejada, rosca com legenda numérica; `role="img"` + `title` + `desc`; sem biblioteca | |
| Navegação | mesmo HTML nas 4 faixas: barra inferior (celular), trilho de ícones (tablet), menu lateral (notebook/desktop); "Mais" abre folha com itens restantes | atual: `aria-current`, negrito e marca neutra (sem âmbar) |
| Folha/modal | `<dialog>` nativo (foco preso, Esc), altura máx. `100dvh` menos margens e áreas seguras, rolagem interna com cabeçalho e rodapé fixos, `overscroll-behavior: contain`; celular = folha da base; >= 768 = modal central | fecha por Esc, botão, fundo |
| Galeria | folha de contato: grade 2/3/4/6 colunas (celular/tablet/notebook/desktop), 1 foto destaque, fotograma em mono, véu local, marca d'água repetida e translúcida (decorativa; a proteção real é do servidor), favorito por botão `aria-pressed` | hover amplia 4% |
| Progresso | `role=progressbar` com valor | |

Sugestão de gráfico futuro com SVG simples: barras empilhadas (financeiro), sparkline em métrica (linha de 80x24).

---

## 9. Padrões por faixa (paridade funcional)

Regra de ouro: **nenhuma função some por faixa**; o que muda é a forma (rodapé vira trilho, tabela vira lista, painel lateral vira folha). Mesmo HTML; só CSS muda.

| Aspecto | Celular 360-430 | Tablet 768-1024 | Notebook 1280-1440 | Desktop 1920 |
|---|---|---|---|---|
| Navegação | Barra inferior com 4 itens + "Mais" (folha com Galerias, Configurações, Histórico, Sair); altura 60 px + área segura | Trilho de ícones com rótulo de 11 px, 88 px, fixo à esquerda; "Sair" no pé | Menu lateral 248 px com marca e rótulos | Menu 272 px |
| Margens/colunas | 16 px; 1 coluna | 24 px; 2 (até 3) colunas | 32 px; 12 colunas; contêiner 1200 px | contêiner 1480 px centralizado; 12 colunas |
| Tabelas | Lista empilhada com rótulos | Tabela completa | Tabela + painel lateral (inspetor) em `c-4` | Tabela + inspetor; colunas extras opcionais |
| Agenda | Dia como padrão; semana em lista por dia; mês com contagem por dia (alvo >= 44 px) | Semana em 7 colunas compactas | Mês com etiquetas dos ensaios | Mês + lista do dia ao lado |
| Galeria | 2 colunas, favorito 44 px | 3 colunas | 4 colunas, 1 foto destaque dupla | 6 colunas |
| Folhas | Da base, largura total, rolagem interna | Modal central 560 px | idem | idem |
| Gráficos | Empilhados, largura total | 2 por linha | 3 por linha | 3 por linha, mais altos |
| Toque x ponteiro | Alvos 48 px; sem hover; folhas por arrastar **não** são necessárias (botão Fechar) | Alvos 48 px | Atalhos de teclado opcionais; hover | idem |
| Área segura | `padding` com `env(safe-area-inset-*)` em barra, folha, rodapé, margens laterais (paisagem) | idem | n/a | n/a |

Transição suave entre faixas por pontos de corte **768, 1280, 1760** (e 1024 apenas para galeria). Não há pontos de corte entre 360 e 430: o layout é fluido.

Evitar o layout "painel administrativo padrão": cabeçalho de página editorial (serifa + grade), nunca uma barra superior com migalhas e cartões iguais; início do dia começa por **o próximo ensaio** (não por quatro números).

---

## 10. Acessibilidade (WCAG 2.2 AA): checklist

| Item | Como está | Situação |
|---|---|---|
| 1.4.3 Contraste texto | Seção 6.1 | Calculado |
| 1.4.11 Contraste não texto | Seção 6.2 | Calculado |
| 1.4.4 / 1.4.10 Zoom e refluxo | Unidades `rem`/`clamp`; sem `user-scalable=no`; tabela vira lista; sem rolagem horizontal por construção (`min-width:0`, `overflow-x:clip`, grades `minmax(0,1fr)`) | Por construção; **medir em navegador** |
| 2.1.1 Teclado | Só `<a>`, `<button>`, campos nativos, `<dialog>` | OK |
| 2.4.1 Pular bloco | Link "Ir para o conteúdo" | OK |
| 2.4.7 / 2.4.11 Foco visível e não oculto | Anel 3 px neutro (`#FFFFFF` no tema escuro, `#1A1A1A` no claro) com deslocamento 2 px; `scroll-padding-top` evita cobrir foco; barra inferior fixa tem margem inferior de 96 px no conteúdo | OK |
| 2.5.5 / 2.5.8 Tamanho do alvo | 48 px (mín. exigido 24 px AA; adotado 44-48) | OK |
| 2.5.7 Arrastar | Nenhuma ação exige arrastar; favoritar e fechar são botões | OK |
| 3.3.1/3.3.3 Erros | Texto + ícone, `aria-invalid`, `aria-describedby`, foco no primeiro erro | OK |
| 1.3.1 Estrutura | `<nav aria-label>`, `<main>`, títulos em ordem, `<table>` com `caption`/`th scope`, `<ol>` para linha do tempo, `<fieldset>` | OK |
| 4.1.2 Nome, função, valor | Botão só-ícone com `aria-label`; `aria-pressed`, `aria-current`, `aria-busy`; gráficos com `title`/`desc` | OK |
| 2.3.3 Movimento | `prefers-reduced-motion` global | OK |
| Modo alto contraste | `forced-colors` ajustado para botões, chips e cartões | Básico |
| Leitores de tela em português | `lang="pt-BR"`; marca com `translate="no"` | OK |

Teste manual pendente (fora do meu alcance: não executo comandos): leitor de tela (NVDA), zoom 200 % e 400 %, teclado completo, iOS Safari com safe-area real.

---

## 11. Conferência com Web Design Guidelines (Vercel)

| Regra | Protótipo |
|---|---|
| Botões só-ícone com `aria-label`; ícones decorativos `aria-hidden` | Sim |
| Rótulos em campos; `autocomplete`/`name`/`type`/`inputmode`; `spellcheck=false` em telefone; placeholders com `…` | Sim |
| `<button>` para ação, `<a>` para navegação | Sim |
| `:focus-visible` com substituto; sem `outline:none` | Sim |
| `prefers-reduced-motion`; só `transform`/`opacity`; sem `transition: all`; `transform-box` em SVG | Sim (`g-barra-anim` usa `transform-box: fill-box`) |
| `touch-action: manipulation`; `-webkit-tap-highlight-color`; `overscroll-behavior: contain` em folhas; `overscroll-behavior: none` no `html` só com `pointer: fine` | Sim |
| `env(safe-area-inset-*)` e `viewport-fit=cover` | Sim |
| `color-scheme: dark`, `<meta theme-color>` igual ao fundo, `select` com cor explícita | Sim |
| `tabular-nums`; `text-wrap: balance/pretty`; `…` | Sim |
| Textos longos tratados (`min-width:0`, reticências, `overflow-wrap:anywhere`); estados vazios | Longos: sim. **Estados vazios**: definir na implementação (não há dados vazios no protótipo) |
| `<img>` com largura/altura, `loading=lazy` | Protótipo usa gradientes CSS no lugar de fotos; na implementação: `width`/`height`, `loading="lazy"` abaixo da dobra, `fetchpriority="high"` na foto de abertura |
| Destrutivo com confirmação | Folha "Arquivar cliente?" |
| Datas e moeda com `Intl` (pt-BR, America/Sao_Paulo) | Dados de exemplo estáticos; na implementação usar `Intl.*` |
| Regras de React (hidratação, `onChange`) | Não se aplicam |

---

## 12. Como o sistema evita o aspecto genérico

1. Neutros puros: a única cor da tela é a fotografia, mais um destaque âmbar pequeno.
2. Linguagem da própria fotografia, só na galeria: marcas de corte, perfuração de filme, fotograma numerado, folha de contato.
3. Quatro estruturas de cartão com função, não grade de cartões iguais.
4. Botão âmbar com texto escuro no tema escuro e branco no claro, ambos com contraste calculado.
5. Nada de emoji, vidro fosco, neon, nebulosa, azul ou violeta.
Risco honesto: o painel "quase preto + um acento vivo" continua sendo uma combinação que a skill cita como comum. Mitigação: o grafite é neutro (não tingido), o acento é raro (1 botão, favoritos, seleção), há dois temas conforme o ambiente e o portal e a landing são claros ou alternados.

---

## 13. Orientações para implementação (para o desenvolvedor)

1. Copiar `tokens.css` e as partes necessárias de `componentes.css` para `estilos.ts` (continua uma string CSS, sem `node:`), mantendo `/assets/app.css`. Substituir as variáveis claras de `:root`; manter classes existentes (`.btn`, `.card`, `.chip`, `.alert`...) mapeadas para os novos estilos para não reescrever o HTML do servidor; novas classes entram aos poucos.
2. `pagina.ts`: adicionar `viewport-fit=cover`, `theme-color`, `color-scheme`, `<script src="/assets/app.js" defer>` (para o "Mais" e diálogos) e sprite de ícones em arquivo próprio (`<use href="/assets/icons.svg#i-home">`). Mesma origem; compatível com CSP `default-src 'self'`.
3. Menu: mapear `MENU` para 4 itens fixos + "Mais"; "em breve" vira item desabilitado com `aria-disabled` e texto "Em breve", em ordem de prioridade do fundador (Financeiro antes de Galerias).
4. CSP: confirmar que `<dialog>` e SVG inline não exigem nada além de `'self'`; dados de gráficos viram atributos (`width`, `d`, `stroke-dasharray`), nunca `style=`.
5. Fotos reais: servir por links assinados (fora do escopo desta tarefa); a marca d'água do protótipo é só ilustração visual.
6. Testes: QA deve medir, em Chrome nos 4 tamanhos (360, 768, 1440, 1920), ausência de rolagem horizontal, foco visível e contraste real; Safari iOS para áreas seguras.

---

## 16. Segunda passada: calibração com a skill Frontend Design (08/12/2026)

Base: leitura da skill e das capturas do CEO (`proto-*.png`). Vale a ordem de precedência: pedido do fundador (azul/violeta, fundo escuro, tipografia expressiva, grids sutis) > skill.

**Plano revisado contra a calibração da skill**

| Ponto da skill | O que o plano anterior fazia | Mudança e motivo |
|---|---|---|
| Palavra do título em itálico e cor (sinal nº 1) | "Câmara *Escura*" em gradiente azul-violeta | Título numa só cor. A tipografia agora é ativa pela escala (serifa grande, entrelinha .98, espaçamento -.02em), não por destaque de palavra. |
| Rótulos em caixa alta | Eyebrows e cabeçalhos de tabela em maiúsculas espaçadas | Removidos. Cabeçalho de tabela, títulos de bloco e legendas em caixa normal, Sans 600. Rótulos acima de títulos foram cortados; só ficou o que informa ("Faixa de tela em exibição: celular"). |
| Fonte monoespaçada em rótulos (item 5) | JetBrains Mono em rótulos, fotograma, eixos, datas | Removida do sistema (menos uma fonte para baixar). Monoespaçada do sistema só em códigos hexadecimais. Fotograma passou a numeral em serifa (a ordem das fotos é sequência real). |
| "→" no texto de botão e link (item 5) | "Ver galeria →" e "Ver cobranças →" | Setas removidas. |
| Pontos médios em textos ("A · B") (item 5) | "Gestante · 14/12", "5 · 50%" | Trocados por vírgula e parênteses. |
| Fundo quase preto + único acento vivo (item 2) | `#0B0D14` com azul e violeta | O fundador pediu escuro com azul e violeta, então a base permanece. Para não virar o clichê: uma cor viva de ação (azul), violeta restrito a gradiente da "luz", rosca e linha; fundo é azul-marinho muito escuro, não preto neutro; a foto traz as cores quentes. |
| Cromo de template (item 5) e SaaS-card kit (item 4) | 5 estruturas de cartão com gradiente, sombra e entrada animada em cada um | Quatro estruturas; ficha sem uso fora da galeria; cartão de métrica sem gradiente; sem entrada animada por cartão (só a do cabeçalho). Raios com hierarquia (6, 10, 16). |
| Gastar a ousadia em um só lugar | Cantos de corte, perfuração, grade e halo espalhados | Marcas de corte e perfuração só na galeria (e a foto destaque dupla). Grade e halo ficam no cabeçalho, baixa opacidade. |
| Linhas até 80 caracteres | Já cumprido (62-68 ch) | Mantido |

**Correções visuais de layout**
- Menu lateral (tablet e notebook): itens espalhados porque `li{flex:1}` da barra inferior continuava valendo na coluna. Corrigido com `flex:none` na coluna; itens agrupados no topo, "Sair" no rodapé.
- Celular: o espaço inferior do conteúdo agora é 60 px (altura da barra) + 48 px + `env(safe-area-inset-bottom)`.
- Logo: "Câmara Escura" ao lado da letra em caixa normal, só a partir de 1280 px.

**Limites desta passada:** não executei navegador; as capturas do CEO são da 1ª versão. Reconferir 360/1440 após esta passada.

## 17. Terceira versão: paleta por ambiente (TSK-0046, DEC-0019)

**Nome (DEC-0020):** o nome visível do produto no protótipo (aba, marca do menu, título) é **Primeira Luz**. "Câmara Escura" fica só como nome interno do design system neste documento e nos comentários dos arquivos CSS/JS.

O que mudou e por quê (a justificativa de público, tom de pele e clichê está na seção 3):
- **Tokens**: `tokens.css` agora tem dois temas (`[data-tema="escuro"]` e `[data-tema="claro"]`) e nomes novos: `acc`, `acc-hi`, `on-acc`; saíram `blue`, `blue-hi`, `blue-deep`, `violet`, `ink`. Quem implementar mapeia: painel = escuro; portal = claro; landing = seções alternadas.
- **Destaque único**: âmbar-avermelhado; uso restrito a 3 casos (botão principal, favorito, seleção).
- **Neutros**: todos com croma zero; grafite `#121212` em vez de azul-marinho.
- **Links** viraram tx-1 sublinhado; navegação ativa, barra de progresso, gráficos e "luz" ficaram neutros. Gráficos distinguem séries por luminosidade, rótulo direto e legenda numérica.
- **Estados**: chips e alertas ganharam marcadores de forma (círculo, triângulo, losango, anel, traço) e palavra ("Sucesso:", "Aviso:", "Erro:"), seção 6.3.
- **Galeria**: invólucro em cinza neutro com botão "Ver no escuro" (`aria-pressed`); controles dentro dela usam borda tx-2.
- **Protótipo**: seletor de ambiente (Painel, Portal, Landing), refletido na URL (`?amb=portal`); na landing o menu some e as seções alternam o tema.
- **Pendência de revisão corrigida**: o link "Ver cobranças" agora tem alvo de 44 px (`.link-bloco`).
- **Não verificado**: não executei navegador; sem rolagem horizontal nos três ambientes é por construção e precisa de medição (Playwright em 360 e 1440 px, nos três ambientes). A navegação do portal real (barra superior simples, em vez do menu lateral) será definida na TSK-0044.

---

## 14. Arquivos desta entrega

- `DESIGN-SYSTEM.md` (este documento)
- `prototipo/index.html` (página de componentes; contém um bloco de comentário por seção apenas como marcador)
- `prototipo/tokens.css`, `prototipo/componentes.css`, `prototipo/prototipo.js`
- Pasta `prototipo/fonts/` não existe ainda: os arquivos serão baixados pelo desenvolvedor (seção 4.1); sem eles o protótipo usa as fontes de reserva e continua legível.

## 15. Limitações assumidas

- Não executei o navegador. O CEO mediu depois com Playwright (Chromium 360/1440, WebKit 390/820): sem rolagem horizontal. A 2ª passada não foi remedida.
- Contrastes calculados manualmente (seção 6), recalculados por inteiro na TSK-0046; sem script porque a tarefa não tinha execução de comandos. Recomenda-se verificador automático.
- Skill Design System não localizada.
- Ícones do protótipo são marcadores, não o conjunto final.
- Dados de gráficos, nomes e valores são ilustrativos; nenhuma foto real foi usada.
