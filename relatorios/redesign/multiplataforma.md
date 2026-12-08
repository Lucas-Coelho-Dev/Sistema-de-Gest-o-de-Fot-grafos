# R5 - Testes multiplataforma, paridade e segurança equivalente (TSK-0045)

Data: 08/12/2026. Suíte: `npm run test:e2e` (Playwright 1.65.2, Chromium e WebKit). Dados: somente a semente fictícia (estúdios ana e bia, `relatorios/e1.md`).

## Como roda
- `playwright.config.ts` sobe sozinho `e2e/servidor.ts`: 127.0.0.1, porta **4331** (não usa a 4320 do fundador), banco **temporário** em `%TEMP%\e2e-fotografos-banco` com a semente fictícia, apagado no início e no fim. Nunca toca em `.dados/banco`.
- Arquivos: `e2e/matriz.spec.ts` (telas), `e2e/seguranca.spec.ts` (recusas), `e2e/consolidar.spec.ts` (paridade e matriz), `e2e/ajuda.ts`.
- 10 perfis x (1 teste de matriz + 7 de segurança) + 1 de consolidação = 81 testes.
- Saída completa: `multiplataforma/test-e2e-saida.txt` (81 passaram, 0 falharam, 1,6 min, EXIT=0). `npm test`: `multiplataforma/npm-test-saida.txt` (201 passaram, 0 falharam, EXIT=0).

## Perfis
| Perfil | Motor | Viewport | Toque |
|---|---|---|---|
| desktop-chrome-1440 | Chromium | 1440x900 | não |
| desktop-safari-1440 | WebKit | 1440x900 | não |
| notebook-1280 | Chromium | 1280x720 | não |
| ipad-820 | WebKit (iPad gen 7) | 820x1180 | sim |
| ipad-mini-768 | WebKit (iPad Mini) | 768x1024 | sim |
| tablet-android-800 | Chromium (Galaxy Tab S4) | 800x1280 | sim |
| android-360 | Chromium (Pixel 5) | 360x740 | sim |
| pixel-7-412 | Chromium (Pixel 7) | 412x839 | sim |
| iphone-13-390 | WebKit (iPhone 13) | 390x844 | sim |
| iphone-se-375 | WebKit (base iPhone 13) | 375x667 | sim |

O device "iPhone SE" do Playwright é o modelo antigo de 320 px; por isso o perfil 375 usa o iPhone 13 com viewport de iPhone SE 2/3.

## Matriz perfis x telas: rolagem horizontal (scrollWidth <= innerWidth)
16 telas: landing, login e as 14 telas logadas (início, clientes, novo cliente, ficha, saúde, consentimentos, ensaio, novo ensaio, agenda dia/semana/mês, mensagem, histórico, configurações).

| Perfil | Largura da janela | Telas medidas | Com rolagem horizontal | Paridade de ações vs desktop | Erros de console/rede |
|---|---|---|---|---|---|
| desktop-chrome-1440 | 1440 | 16 | 0 | base | 0 |
| desktop-safari-1440 | 1440 | 16 | 0 | igual em 16/16 | 0 |
| notebook-1280 | 1280 | 16 | 0 | igual em 16/16 | 0 |
| ipad-820 | 820 | 16 | 0 | igual em 16/16 | 0 |
| ipad-mini-768 | 768 | 16 | 0 | igual em 16/16 | 0 |
| tablet-android-800 | 800 | 16 | 0 | igual em 16/16 | 0 |
| android-360 | 360 | 16 | 0 | igual em 16/16 | 0 |
| pixel-7-412 | 412 | 16 | 0 | igual em 16/16 | 0 |
| iphone-13-390 | 390 | 16 | 0 | igual em 16/16 | 0 |
| iphone-se-375 | 375 | 16 | 0 | igual em 16/16 | 0 |

Total: **160 medidas, 160 sem rolagem horizontal, 0 falhas**. Em todas, scrollWidth = innerWidth (valores por tela em `multiplataforma/dados/matriz.json`).

## Paridade de ações
Por tela e perfil, comparados contra o desktop Chrome 1440: destinos de links visíveis, rótulos de botões, formulários (método + destino) e itens "em breve" do menu. No celular o menu "Mais" é aberto antes de contar (e também aberto de verdade por clique/toque em cada perfil com o botão, mostrando 2 destinos extras). Resultado: **160 comparações, 0 diferenças**.

Regra de exceção, declarada: links de paginação do histórico (`/auditoria?pagina=N`) são ignorados, porque dependem de quantos eventos existem quando cada perfil roda (cada login gera eventos). É dado, não interface. Foi o único falso alarme da primeira rodada.

## Segurança equivalente (todos os 10 perfis, mesmos resultados)
| Caso | Resultado igual em todos |
|---|---|
| Páginas protegidas sem sessão (7 caminhos) abertas na tela | voltam para `/entrar` |
| Sem sessão por requisição (GET protegido; POST de criação com origem válida) | 303 para `/entrar` |
| Estúdio A abre por URL direta ficha, saúde, consentimentos, ensaio e mensagem do estúdio B | **404**, idêntico ao de um id inexistente; sem o nome do cliente de B no corpo |
| POST com origem externa, origem "null", referer externo ou sem origem (logado e anônimo; `/clientes/novo`, `/entrar`, `/ensaios/novo`, `/sair`) | **403** em todos; nada foi criado |
| Cookie de sessão | cabeçalho `HttpOnly; SameSite=Strict`; `document.cookie` não o enxerga |
| POST em rotas estáticas (`/apresentacao`, `/saude`, `/assets/app.css`) | **405** com `Allow: GET, HEAD`, sem cookie |
| Host estranho (anti-rebinding) | 421 |

Os testes de recusa usam requisições com o user agent de cada perfil e o navegador de cada perfil; o resultado vem do servidor, e a tela não participa da decisão.

## Ajustes pequenos da QA
1. `src/nucleo/manipulador.ts`: rotas estáticas aceitam só GET e HEAD; outros métodos recebem 405 com `Allow: GET, HEAD` (inclui `/saude` e `/exemplo`). Teste em `test/landing.test.ts` (6 caminhos x 4 métodos + GET/HEAD).
2. `src/adaptadores/local/servidor.ts`: `contatoValido()` aplica `^\d{10,15}$` na leitura da configuração (vazio se inválido); a validação no render da landing foi mantida. Teste em `test/landing.test.ts`.
Nenhuma alteração em banco, migrações, autenticação ou autorização.

## Capturas
`multiplataforma/capturas/` (164 arquivos JPEG: 16 telas x 10 perfis, mais `menu-mais-<perfil>.jpg` nos 4 perfis com botão "Mais"). Dados brutos: `multiplataforma/dados/<perfil>.json` e `matriz.json`.

## Observações
- Foco por teclado (desktop e notebook): Tab leva o foco a um controle com indicador visível (outline ou sombra) nos 3 perfis sem toque.
- Alvos de toque >= 44 px: medição **informativa**, sem critério de aprovação nesta tarefa. Há 15 a 16 elementos menores que 44 px por perfil (somando as telas, inclusive no desktop), sem detalhe por elemento; não concluí se são problema. Sugestão: tarefa de refino com a lista por elemento.
- O `cookies()` do WebKit do Playwright informa `sameSite: None` mesmo com `SameSite=Strict` no cabeçalho (limitação da ferramenta); o `SameSite=Strict` é provado pelo cabeçalho Set-Cookie do servidor em todos os perfis e, no cookie armazenado, só no Chromium.

## Limitações
- **O WebKit do Playwright não é o Safari de um iPhone ou iPad real**: é o motor, sem a interface, o teclado virtual, a barra de endereço dinâmica, o comportamento de memória, o Safari com extensões nem o tratamento de toque do iOS. Os perfis de iPhone/iPad são emulação (tamanho, user agent, toque).
- **Sem teste em aparelho físico** (nenhum iPhone, iPad ou Android real).
- **Zoom de 200% e texto ampliado do sistema não foram testados.**
- Não testados: Firefox, Edge e navegadores de celular de terceiros; paisagem em celular; rede lenta.
- O servidor de teste usa o número de WhatsApp fictício `551100000000` só para a landing exibir os botões.
