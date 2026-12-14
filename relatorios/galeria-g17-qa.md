# Galeria protegida: revisão final de QA e segurança (G17, TSK-0069)

Revisor: Igor (qa-security), independente da desenvolvedora. Data: 14/12/2026. Base: commit `06cfe4c` (Lote 6a) mais os arquivos ainda não versionados do app (`relatorios/galeria.md`, `relatorios/desempenho-galeria*`, `scripts/`). Somente dados fictícios, imagens sintéticas, tudo em 127.0.0.1 e em banco temporário. Não fiz commit nem push e não alterei código de produção.

```
O QUE ACONTECEU: reexecutei o npm test completo e o teste de navegador (e2e), tentei de forma independente todos os ataques L1 a L8 e F1 a F14 contra um servidor meu (porta 4351, banco temporário, 113 verificações automáticas), executei o roteiro de aceite inteiro com um navegador automatizado (servidor na porta 4352), medi acessibilidade em 360 px, zoom de 200%, teclado e contraste (porta 4353) e testei a sensibilidade dos meus ataques com versões estragadas de propósito do código (numa cópia).
POR QUE: a G17 é a última porta antes do aceite do fundador; a regra é reprovar qualquer vazamento entre estúdios ou entre clientes, ou acesso à alta fora da regra.
RESULTADO: nenhum vazamento entre estúdios, nenhum entre clientes do mesmo estúdio e nenhum acesso à alta fora da regra: 113 de 113 verificações passaram (algumas são informativas e estão marcadas como tal). Mas há 1 achado MÉDIO de fluxo e texto (G17-01): "Ver como a cliente" não mostra nenhuma foto enquanto a galeria é rascunho, o que contradiz o passo 6 do roteiro, o texto da própria ficha ("Antes de publicar, confira em Ver como a cliente") e o risco aceito A2. O npm test fechou em 461 de 463 (2 falhas de um teste de agenda com data fixa que coincide com hoje, 14/12/2026: defeito do teste, não do produto).
IMPACTO: segurança: sem achado médio ou maior. Aceite: o fundador falharia no passo 6 do roteiro. Por isso recomendo REPROVAR agora (regra do CEO: achado médio reprova), com correção pequena (texto e ordem, ou liberar a conferência em rascunho) e nova checagem só dos pontos tocados.
PRÓXIMO PASSO: o CEO decide o G17-01 (duas opções na seção 10); o desenvolvedor trata TSK-0074 e TSK-0075 (baixos); o CTO registra a revisão; o fundador executa o roteiro, incluindo o passo 3 (Shift+Esc), que só ele consegue.
STATUS: revisão concluída; veredito recomendado: REPROVAR por 1 achado médio de fluxo (G17-01); segurança aprovada.
```

## 1. Veredito recomendado

**Reprovar (condicional e pequeno).** Motivo único: G17-01 (médio, fluxo e texto). Em segurança não achei nada médio, alto ou crítico. Se o G17-01 for corrigido, a segurança já está aprovada: não vi motivo para repetir os ataques, só os passos 6, 6b e 7 do roteiro e o texto da ficha.

| Critério do CEO | Resultado |
|---|---|
| Vazamento entre estúdios por consulta ou parâmetro | **Nenhum** (F6a a F6e, F2e, F2f, F5e a F5g, F13, mais a matriz do npm test) |
| Vazamento entre clientes do mesmo estúdio | **Nenhum** (F5a a F5g, F2d, F2i) |
| Acesso à alta fora da regra | **Nenhum** (F4a a F4n, F2, L4a; ver também a seção 7 sobre sensibilidade dos testes) |
| Achado médio ou maior | 1 médio de fluxo/texto (G17-01); 0 de segurança |

## 2. Ambiente e método

- Windows 10, Node 26.14, Playwright 1.65.2 (Chromium headless; o WebKit só entra pelo e2e da desenvolvedora). Banco PGlite temporário em pastas minhas dentro do scratchpad; **nunca** usei `.dados` nem a porta 4320. Portas usadas: 4351 (ataques), 4352 (roteiro) e 4353 (acessibilidade), sempre 127.0.0.1.
- Os ataques são scripts meus (pasta `relatorios/galeria-g17-scripts/`, copiados do scratchpad): sobem o servidor real em memória com relógio injetável, falam HTTP de verdade (inclusive com caminhos crus como `..%2f` e `::$DATA`) e também consultam o banco como os papéis `app_rls` e `app_cliente`. Não reaproveitei os helpers de teste da desenvolvedora, só o gerador de JPEG sintético.
- Evidência bruta: `galeria-g17-ataques.json` (113 verificações com "o que tentei / esperado / obtido"), `galeria-g17-roteiro.json`, `galeria-g17-acessibilidade.json`, `galeria-g17-navegador-f7-f12.txt`, `galeria-g17-t3-frases.txt`, `galeria-g17-capturas/`.
- Expiração: só o modo simulação (`scripts/simular-expiracao.ts`), nunca `--real`.

## 3. Testes automáticos reexecutados

| Teste | Resultado | Evidência |
|---|---|---|
| `npm test` completo | **463 testes, 461 passaram, 2 falharam, 0 cancelados, 0 pulados**; 813,7 s (13 min 34 s) | `relatorios/galeria-g17-npm-test.txt` |
| Causa das 2 falhas | `test/agenda.test.ts` ("critério 1" e "isolamento A x B") usam a data fixa 2026-12-14, que **é o dia de hoje**; a tela passa a rotular a célula como "Dia 14, hoje, 2 ensaios" e o teste espera "Dia 14, 2 ensaios". Defeito do teste (relógio real), não do produto. Prova: com o relógio simulado em 12/12/2026 os 7 testes do arquivo passam (7 de 7). Falha isolada repetida: sim, as duas rodadas (completa e arquivo isolado) falharam igual | `galeria-g17-agenda-relogio-12-12.txt`; código em `src/web/rotas-agenda.ts:78`; tarefa TSK-0074 |
| Todos os testes da galeria (G01 a G16, matrizes de isolamento, T3, expiração, contrato da API) | passaram | mesmo arquivo |
| `npm run test:e2e` | **129 passaram, 62 pulados (perfis não aplicáveis), 0 falharam**, 5,7 min; rodada única (sem falha isolada, então não precisei repetir) | `relatorios/galeria-g17-e2e.txt` |
| Efeito colateral do e2e (pendência G17 (7)) | **Confirmado:** a suíte regravou **83 arquivos versionados** em `relatorios/` (capturas `.jpg` e `galeria-g05-lote.md`). Eu tinha copiado a pasta antes; depois do e2e **restaurei os 83 arquivos** e conferi por SHA-256 que `relatorios/` ficou idêntica ao início (0 diferenças). A suíte também reescreve `.dados/e2e-resultados` (pasta de artefatos do Playwright, `playwright.config.ts:30`) | achado G17-07 |


## 4. Ataques do modelo de ameaça (planejamento/galeria.md, seções 4.1 e 4.2)

Legenda: "passou" = o ataque foi **recusado como o plano manda** (ou, nas linhas marcadas como informativas, o comportamento foi apenas documentado). Cada linha traz o que tentei, o esperado e o obtido; os nomes de arquivo e linha ficam entre parênteses quando há código relacionado. Todo o texto "obtido" é saída real do meu servidor.

### 4.1 Link temporário e sessão da cliente (L1 a L8)

#### L1 Adivinhar o token do link

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| L1a | GET /g/<token> para: aleatorio valido em formato, revogado, vencido, galeria despublicada, e 4 formas malformadas (curto, com barras, 400 car., vazio) | mesmo status, mesmo corpo e mesmos cabecalhos em todos os casos | aleatorio(256 bits): status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 \| revogado: status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 \| vencido: status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 \| galeria despublicada: status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 \| malformado curto: status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 \| malformado com barras: status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 \| longo 400 car.: status 404, corpo 1057B sha 2b9c27… (get /g/<x>) | passou |
| L1b | POST /g/<token> com codigo (certo para os que existiram) em aleatorio, revogado, vencido, despublicada | mesma resposta (status e corpo), sem cookie | aleatorio: status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 \| revogado (codigo certo): status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 \| vencido (codigo certo): status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 \| despublicada (codigo certo): status 404, corpo 1057B sha 2b9c2727bbcd42ef, set-cookie 0 | passou |
| L1c | Tempo de resposta (mediana de 40 GET): token aleatorio x revogado x vencido (e, para referencia, ativo) | diferenca pequena (< 5 ms e sem padrao evidente) | aleatorio 2.4 ms, revogado 2.9 ms, vencido 2.2 ms, (ativo 2.3 ms) (medicao local, 40 amostras cada; com o npm test rodando em paralelo) | passou |
| L1d | Banco guarda o token em claro? (procura o token em galeria_link.token_hash e o SHA-256 dele) | token em claro: 0 linhas; SHA-256: 1 linha | em claro 0, SHA-256 1 | passou |

#### L2 Token vazar por Referer, histórico, barra de endereço ou registros

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| L2a | GET /g/<token> valido (como o pre-visualizador do WhatsApp) | 200, sem Set-Cookie, nenhuma sessao e nenhum acesso gravado, token ausente do corpo | status 200, set-cookie 0, acessos 0->0, sessoes 0->0, token no corpo: false (ajuste QA 1) | passou |
| L2b | Cabecalhos da pagina do link | Cache-Control no-store, Referrer-Policy origin, X-Robots-Tag noindex, frame-ancestors 'none', nosniff | cache-control: no-store; referrer-policy: origin; x-robots-tag: noindex, nofollow; csp frame-ancestors: true; x-frame-options: DENY; nosniff: nosniff | passou |
| L2c | POST /g/<token> com o codigo | 303 sem corpo, Location /galeria (sem token), cookie HttpOnly + SameSite=Lax, no-store | status 303, location /galeria, corpo 0B, no-store no-store, set-cookie: galeria_sessao=<valor>; HttpOnly; SameSite=Lax; Path=/; Max-Age=604799 \|\| galeria_aparelho=<valor>; HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000 | passou |
| L2d | Token no corpo/cabecalhos de /galeria, /galeria/entrega e API v1 (galeria, fotos, entrega, favoritos) | token nunca aparece | vazamentos: 0 de 6 | passou |
| L2e | Varredura de TODAS as tabelas do banco procurando o token do link e o token da sessao em claro | nenhuma tabela contem (so SHA-256) | 24 tabelas varridas; achados: nenhum | passou |

#### L3 Link encaminhado a terceiros

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| L3a | Codigo errado 5 vezes e depois o codigo CERTO | 4x 401 e 5a tentativa 429 (bloqueio); o codigo certo depois do bloqueio tambem 429, sem sessao | sequencia: 401,401,401,401,429; codigo certo apos bloqueio: 429, cookie de sessao: nao | passou |
| L3b | 6 aparelhos distintos (6 sessoes, cada uma com cookie de aparelho novo) no mesmo link; abrir /galerias/<id>/protecao | alerta de muitos aparelhos aparece (limiar 5) | status 200; alerta presente: true; trecho: "alert alert-warn" role="alert" id="alerta-aparelhos"> Este link foi aberto em 6 aparelhos diferentes. O alerta dispara acima de 5 aparelhos. Pode ser a família olhando junto ou o link ter sido repassado. Se não for esperado, revogue o link " | passou |
| L3c | PENDENCIA G17 (2): 8 sessoes abertas reutilizando o MESMO cookie galeria_aparelho (valor escolhido pelo atacante) para fugir do alerta | documentar: o alerta conta aparelhos pelo cookie; 8 sessoes reais contam como 1 aparelho | sessoes criadas 8/8 (ativas no banco: 8); alerta de aparelhos exibido: false (ACHADO BAIXO confirmado (limitacao conhecida; o teto de 10 sessoes por link continua valendo)) | passou |
| L3d | Abrir sessao alem do teto de 10 por link (L3/RSK-0018) | 429 'aparelhos demais', nada criado | status 429, cookie: nao | passou |
| L3e | Gerar novo link revoga o anterior (1 toque) | link antigo vira 'Link indisponivel'; novo abre | link antigo: 404 (Link indisponivel); novo: 303 | passou |

#### L4 Reuso de link vencido ou revogado

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| L4a | Revogar o link com a galeria aberta; a mesma sessao chama API, pagina e uma URL de foto JA emitida (valida por 5 min) | tudo recusado ja na proxima chamada (401/404), sem foto | antes 200/200/200; depois: galeria 401, fotos 401, arquivo ja emitido 404 (15B), /galeria 401, favoritar 401, evento 401, entrega 401 | passou |
| L4b | Reabrir o link revogado (POST com codigo certo) e usar o cookie antigo | recusado (404 'Link indisponivel'); cookie antigo continua morto | POST: 404, cookie novo: nao; cookie antigo /api: 401 | passou |
| L4c | Link vence (expira_em no passado) com a sessao aberta | proxima chamada da API recusa | API: 401 | passou |
| L4d | Sessao vence (expira_em no passado) com link valido | API recusa (401) | API: 401 | passou |
| L4e | Despublicar a galeria com a sessao aberta | API recusa na proxima chamada (404 galeria_indisponivel) e nenhuma foto sai | galeria 404, fotos 404 | passou |

#### L5 Roubo ou fixação de sessão

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| L5a | Atributos do cookie da sessao da cliente | nome proprio galeria_sessao (diferente de 'sessao'), HttpOnly, SameSite=Lax, Path=/, Max-Age; sem Domain; Secure so na Fase 2 | galeria_sessao=<valor>; HttpOnly; SameSite=Lax; Path=/; Max-Age=604799 | passou |
| L5b | Nova troca no mesmo aparelho (cookie antigo enviado no POST) | sessao nova; cookie antigo deixa de valer | novo cookie diferente: true; antigo /api: 401; novo /api: 200 | passou |
| L5c | Fixacao de sessao: POST com galeria_sessao=<valor escolhido pelo atacante, formato valido> | servidor ignora e cria o PROPRIO token; o valor do atacante nunca vale | novo cookie != valor do atacante: true; /api com o valor do atacante: 401 | passou |
| L5d | Cookie adulterado (1 caractere), curto, e 43 caracteres inventados | 401 nos tres | 401/401/401 | passou |
| L5e | Banco guarda o token da sessao em claro? | 0 linhas com o token; so o SHA-256 | em claro: 0 | passou |
| L5f | Cookie da fotografa usado na API da cliente | 401 | 401 | passou |

#### L6 Envio por outro site (CSRF)

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| L6a | CSRF na API v1: 14 variacoes de pedido de escrita com a sessao valida da cliente | todos recusados (403/405), nenhuma gravacao | Origin estranha: 403 \| Origin null: 403 \| Origin 127.0.0.1 outra porta: 403 \| sem Origin e sem Referer: 403 \| Referer estranho sem Origin: 403 \| formulario x-www-form-urlencoded: 403 \| text/plain: 403 \| multipart/form-data: 403 \| sem Content-Type: 403 \| Origin estranha em /selecao: 403 \| Origin estranha em /eventos: 403 \| Origin estranha em /entrega: 403 \| PUT /favoritos: 405 \| DELETE /favoritos: 405 | passou |
| L6b | Nenhum favorito foi gravado pelos pedidos recusados | 0 favoritos | 0 | passou |
| L6c | Controle positivo: mesmo pedido com Origin certa e application/json | 200 | 200 | passou |
| L6d | POST /g/<token> com Origin estranha e sem Origin | 403, sem cookie de sessao | estranha: 403 (cookie 0); sem origem: 403 (cookie 0); controle 303 | passou |
| L6e | CSRF contra o painel da fotografa (gerar link, despublicar) com Origin estranha e sem Origin | 403 | 403 / 403 | passou |

#### L7 Sessão da cliente no painel e sessão da fotógrafa nas rotas da cliente

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| L7a | Sessao da CLIENTE em TODAS as 11 rotas do grupo app do registro (GET, POST e PUT; 149 pedidos) | toda rota do painel manda ao login (303 /entrar) ou recusa; nenhuma abre | 149 pedidos, 0 aberturas indevidas | passou |
| L7b | Cookie da FOTOGRAFA (sem link) em todas as rotas do grupo cliente (paginas e API GET/POST); /g/<token> com cookie da fotografa | recusado (401); /g/<token> so mostra a pagina do link, sem criar sessao | /galeria -> 401; /galeria/entrega -> 401; /api/v1/cliente -> 401; /api/v1/cliente/galeria -> 401; /api/v1/cliente/fotos -> 401; /api/v1/cliente/favoritos -> 401; /api/v1/cliente/selecao -> 401; /api/v1/cliente/entrega -> 401; POST: 401/401/401/401; /g com cookie da fotografa: 200, set-cookie 0 | passou |
| L7c | /arquivos: URL emitida para a CLIENTE apresentada com o cookie da FOTOGRAFA, e URL emitida para a FOTOGRAFA com o cookie da CLIENTE | 404 nos dois (vinculo do token e a sessao do tipo certo) | cliente->fotografa: 404; fotografa->cliente: 404 | passou |

#### L8 Força bruta do código

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| L8a | Forca bruta concorrente: 40 POSTs errados ao mesmo tempo no mesmo link (contagem atomica?) | 4x401 + 1x429 (bloqueou) e os outros 35 x 429 (ja bloqueado); nenhum 303 | status: {"401":4,"429":36}; tentativas_codigo=0, bloqueios_total=1, registros codigo_errado=5 | passou |
| L8b | 12 POSTs em paralelo: 11 errados e 1 certo (o 8o) | nunca ha mais de 4 respostas 401 (5 tentativas contam, a 5a bloqueia); o certo so passa se chegar antes do 5o erro | status por posicao: 401,401,401,401,429,429,429,429,429,429,429,429 | passou |
| L8c | 6 erros trocando o cookie de aparelho a cada tentativa | o contador e do LINK: bloqueia na 5a (429) | 401,401,401,401,429,429 | passou |
| L8d | 3 bloqueios seguidos (zerando bloqueado_ate no MEU banco de teste entre eles, para nao esperar 15 min) | link REVOGADO no 3o bloqueio; codigo certo depois: 404 | bloqueios_total=3, revogado=true; codigo certo depois: 404 | passou |
| L8e | Codigos de formato estranho (vazio, espaco, 5 digitos, 7 digitos) contam como tentativa e nunca abrem | 401 nas 4 primeiras (5a bloqueia) | 4 primeiros: 401,401,401,401 | passou |
| L8f | Restante: letras, digitos arabes, NUL, SQL, 5000 car., codigo duplicado (apos o bloqueio) | nenhum 303 (bloqueado ou errado) | 429,429,429,429,429,429 | passou |

Código conferido por leitura: resposta única de link indisponível (`src/web/rotas-cliente.ts:98`), troca por sessão com 303 (`:123`), atributos do cookie (`:31`), origem exigida no POST (`:102`), contador atômico antes de comparar (`migracoes/0022_cliente_sessao_endurecida.sql:49`), teto de 10 sessões por link (`migracoes/0023_teto_sessoes_trava_galeria.sql:31`), `origemConfere` mais JSON obrigatório na API (`src/web/rotas-cliente-api.ts:117-118`).

Observações honestas sobre L: (a) **L3c** confirma a pendência G17 (2): o alerta de aparelhos conta por `galeria_aparelho`, cookie que a cliente controla; 8 sessões com o mesmo valor não disparam o alerta (o teto de 10 sessões continua valendo); é o achado G17-05. (b) **L1c**: as medianas de tempo (40 amostras) ficaram dentro de 1 ms entre token aleatório, revogado e vencido; foi medido com o computador ocupado e não é prova estatística de tempo constante. (c) **L8d**: para não esperar 15 minutos por bloqueio, zerei `bloqueado_ate` direto no **meu** banco de teste entre as três rodadas; o resultado (link revogado no 3º bloqueio) é o do banco, não do servidor.

### 4.2 Fotos e arquivos (F1 a F14; F15 é da Fase 2 e fica fora)

#### F1 Acesso direto a arquivo sem link

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F1 | Acesso direto a arquivo sem link: 27 caminhos conhecidos (pasta de objetos, banco, .env, .git, fontes, relatorios, travessias em /assets) com cookie da cliente E da fotografa | 404 (ou redirecionamento ao login); nenhum devolve imagem ou arquivo; unica porta = /arquivos/<token assinado> | /.dados/objetos/ee/ee2b90f3-14f7-424a-be11-7acba532db18.bin -> 404 \| /.dados/objetos/ee2b90f3-14f7-424a-be11-7acba532db18 -> 404 \| /objetos/ee2b90f3-14f7-424a-be11-7acba532db18 -> 404 \| /objetos/ee/ee2b90f3-14f7-424a-be11-7acba532db18.bin -> 404 \| /.dados/banco/PG_VERSION -> 404 \| /.dados -> 404 \| /banco -> 404 \| /data -> 404 \| /arquivos/ee2b90f3-14f7-424a-be11-7acba532db18 -> 404 \| /arquivos/ee2b90f3-14f7-424a-be11-7acba532db18.jpg -> 404 \| /arquivos/ee2b90f3-14f7-424a-be11-7acba532db18.bin -> 404 \| /files/ee2b90… (src/web/registro-rotas.ts (lista fechada de rotas); /arquivos exige token HMAC) | passou |
| F1b | PENDENCIA G17 (6): sub-rota desconhecida da galeria/API (ex.: /galeria/nao-existe, /api/v1/cliente/a/b, /arquivos/x) e rota qualquer desconhecida | documentar o formato: 404 | /foo-desconhecida: 404 text/plain; charset=utf-8 "Nao encontrado."; /galeria/nao-existe: 404 text/plain; charset=utf-8 "Nao encontrado."; /api/v1/cliente/a/b: 404 text/plain; charset=utf-8 (achado baixo conhecido (formato do 404)) | passou |

#### F2 Link de arquivo adulterado, vencido, de outro estúdio ou de outra sessão

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F2a | Controle: URL assinada de previa da galeria X com o cookie de X | 200 image/jpeg | 200 image/jpeg 2000B | passou |
| F2b | Adulteracao do token: 1 caractere em varias posicoes dos dados e do MAC, MAC trocado, sem MAC, MAC extra, zeros | 404 em todos (HMAC-SHA256 com crypto.subtle.verify) | 1 caractere no inicio dos dados: 404 \| 1 caractere no meio dos dados: 404 \| 1 caractere no fim dos dados: 404 \| 1 caractere no inicio do MAC: 404 \| 1 caractere no meio do MAC: 404 \| 1 caractere no fim do MAC: 404 \| MAC de outro token (miniatura): 404 \| dados de outro token com o MAC deste: 404 \| sem MAC (so dados): 404 \| dois pontos: 404 \| MAC de zeros: 404 | passou |
| F2c | Link vencido: relogio do servidor adiantado 10 min (validade do link = 5 min) e depois restaurado | 404 com o relogio adiantado; 200 quando volta (prova que foi o prazo) | adiantado: 404; restaurado: 200 | passou |
| F2d | Trocar o cookie: URL de X com a sessao da cliente Y, sem cookie, e com o cookie da fotografa | 404 nos tres (vinculo HMAC com a sessao) | Y: 404; sem cookie: 404; fotografa: 404 | passou |
| F2e | Trocar o estudio: URL emitida para a fotografa de A (galeria X) apresentada com o cookie da fotografa de B (e controle com A) | A: 200; B: 404 | controle A: 200; B: 404; token (nao secreto) traz: estudio, galeria, objeto, variante, validade, tipo e vinculo = v,e,g,o,r,x,t,s | passou |
| F2f | URL da galeria de B (estudio B) apresentada com cookie da cliente de A e da fotografa de A | 404 | 404 / 404 | passou |
| F2g | Reuso da mesma URL pela MESMA sessao dentro do prazo de 5 min | permitido (link nao e de uso unico; vinculado a sessao e a validade curta); documentado | 200/200 (por desenho: cache do navegador) | passou |
| F2h | Metodos e Range em /arquivos: HEAD, POST, Range | HEAD 200 sem corpo; POST 405; Range ignorado (accept-ranges none, 200 completo) | HEAD 200 (0B); POST 405; Range 200 2000B accept-ranges none | passou |
| F2i | Vinculo com a SESSAO: URL de previa emitida para a sessao 1 da cliente de X usada pela sessao 2 (outro aparelho, MESMA galeria e MESMO link); e URL da fotografa emitida para o login 1 usada no login 2 (mesmo usuario) | 404 na outra sessao; 200 na dona (o link copiado para outro aparelho nao abre) | cliente: sessao 2 -> 404, sessao 1 -> 200; fotografa: login 1 -> 200, login 2 -> 404 (src/nucleo/links-assinados.ts vinculoConfere) | passou |

#### F3 Percorrer pastas (../)

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F3a | Travessia de pastas pela rota /arquivos: 18 formas (../, %2e%2e, %5c, C:\, CON, NUL, ::$DATA, dupla codificacao, NUL %00, 2001 car., token com e/g/o maliciosos) | 404 sempre | /arquivos/..%2f..%2f.dados%2fobjetos%2f<obj>.AAAAAAAAAAAAAAAAAAAAAAAAA -> 404 \| /arquivos/../../.dados/objetos/<obj>.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA -> 404 \| /arquivos/%2e%2e/%2e%2e/<obj>.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA -> 404 \| /arquivos/..%5c..%5c<obj>.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA -> 404 \| /arquivos/C:%5cWindows%5cwin.ini.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA -> 404 \| /arquivos/CON.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA -> 404 \| /arquivos/NUL.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA… | passou |
| F3b | Camada de armazenamento (ArmazenamentoPasta.ler/caminhoDe) chamada DIRETAMENTE com 14 chaves maliciosas | todas lancam chave_invalida; nenhum caminho e montado | ler("../../x") -> chave_invalida \| ler("..\\..\\x") -> chave_invalida \| ler("C:\\Windows\\win.ini") -> chave_invalida \| ler("CON") -> chave_invalida \| ler("NUL") -> chave_invalida \| ler("ee2b90f3-14f7-424a-be11-) -> chave_invalida \| ler("ee2b90f3-14f7-424a-be11-) -> chave_invalida \| ler("%2e%2e%2fee2b90f3-14f7-4) -> chave_invalida \| ler("EE2B90F3-14F7-424A-BE11-) -> chave_invalida \| ler("ee2b90f3-14f7-424a-be11-) -> chave_invalida \| ler("") -> chave_invalida \| ler("aaaaaaaaaaaaaaaaaaaaaaaa) -> chave_invalida \| ler… | passou |
| F3c | Painel: ids malformados e travessia em /galerias/<id>/fotos/<id>/<variante> | 404/400/303; nunca conteudo | /galerias/..%2f..%2fx -> 404 \| /galerias/fada318f-efa2-425c-a76c-e47c923a818d/fotos/..%2f.. -> 404 \| /galerias/fada318f-efa2-425c-a76c-e47c923a818d/fotos/1111111 -> 405 \| /galerias/fada318f-efa2-425c-a76c-e47c923a818d%00 -> 404 \| /galerias/fada318f-efa2-425c-a76c-e47c923a818d/../e956f25b-2 -> 404 | passou |

#### F4 Obter a alta antes da liberação (camadas 1 e 2)

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F4a | ANTES da liberacao: API entrega, POST de download, pagina de entrega e leitura direta no banco como app_cliente (todas as variantes) | liberada=false e lista vazia; POST 403; pagina sem fotos; banco: 0 linhas de alta (e as previas existem); nenhum token de alta nas listas | API liberada=false fotos=0; POST 403 entrega_indisponivel; banco alta=0 (previas/miniaturas visiveis=8); select por id da alta=0 linhas; variantes nos tokens emitidos: previa,miniatura | passou |
| F4b | Fotografa tenta liberar sem confirmar o pagamento e sem nenhuma foto marcada; a cliente tenta baixar | nada e liberado; API liberada=false; POST 403; banco 0 altas | liberar sem confirmacao: 400; sem fotos marcadas: 409; galeria liberada=false; API liberada=false; POST 403; banco alta=0 | passou |
| F4c | 2 de 4 fotos marcadas e entrega liberada: pedir download da marcada, da NAO marcada e de um id inexistente | marcada 201 com link; nao marcada e inexistente: MESMA resposta 404; banco: exatamente 2 altas visiveis | marcar 303; liberar 303; lista 2 fotos; marcada 201; nao marcada 404 {"erro":"foto_nao_encontrada","mensagem":"Foto não encontrada."}; inexistente 404 {"erro":"foto_nao_encontrada","mensagem":"Foto não encontrada."}; banco alta=2 | passou |
| F4d | Download da alta liberada (com a sessao de quem pediu) | 200, tamanho da alta, Content-Disposition attachment, Cache-Control no-store, image/jpeg, nosniff, CSP sandbox, validade do token 60 s | 200 3000B (alta reservada 3000B); disposition: attachment; filename="FABIANA_0001.jpg"; filename*=UTF-8''FABIANA_0001.jpg; cache: no-store; ctype image/jpeg; nosniff nosniff; csp default-src 'none'; sandbox; frame-ancestors 'none'; validade restante do token 60 s; nonce true | passou |
| F4e | Cada clique gera um link diferente (nonce) | tokens diferentes | true | passou |
| F4f | Link da alta apresentado por OUTRA cliente (Y), sem cookie, e pela fotografa com o cookie dela | 404 nos tres | 404/404/404 | passou |
| F4g | Link da alta apos 2 minutos (validade 60 s; relogio do servidor adiantado) | 404 | 404 | passou |
| F4h | Prazo da entrega vence (entrega_expira_em no passado) com um link de alta de 60 s JA emitido | o link emitido deixa de abrir na hora (404); API liberada=false; novo POST 403; banco 0 altas | link emitido: 404; API liberada=false fotos=0; POST 403; banco alta=0 | passou |
| F4i | Revogar o link da cliente com um link de alta JA emitido | 404 na hora | 404 | passou |
| F4j | Despublicar a galeria com link de alta emitido | 200 antes; 404 depois | 200 -> 404 | passou |
| F4k | Desmarcar a foto como entregue depois de emitir o link de alta | 200 antes; 404 depois | 200 -> 404 (desmarcar: 303) | passou |
| F4l | 'Ver como a cliente' (/galerias/<id>/ver/fotos): variantes assinadas | so previa e miniatura (nunca alta) e tokens do tipo 'previa' | variantes: previa,miniatura; tipos: p | passou |
| F4m | URL da previa nao deriva da alta: ids dos objetos alta/previa/miniatura da mesma foto | UUID v4 aleatorios, distintos entre si | alta ef57a17f..., previa 5a4250e6..., miniatura bbb0246e...; todos v4: true; distintos: true | passou |
| F4n | Como app_cliente, direto no banco: tentar liberar a entrega, marcar entregue, criar/alterar objeto da alta, ler colunas ocultas (semente_marca, sha256, excluir_apos) | todas recusadas (permission denied ou 0 linhas afetadas); nada muda | "update galeria set entrega_liberada_em = now(), ..." -> ERRO: permission denied for table galeria \| "update foto set entregue = true..." -> ERRO: permission denied for table foto \| "insert into objeto(estudio_id, galeria_id, foto_..." -> ERRO: permission denied for table objeto \| "update objeto set variante = 'alta'..." -> ERRO: permission denied for table objeto \| "update objeto set estado = 'gravado'..." -> ERRO: permission denied for table objeto \| "delete from objeto..." -> ERRO: permission denied for table o… | passou |

#### F5 Cliente X vendo a galeria Y do mesmo estúdio

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F5a | Sessao da cliente X: lista de fotos da API | exatamente as fotos de X, nenhuma de Y | 4 fotos; de X: 4; de Y: 0 | passou |
| F5b | Cliente X usando ids de fotos de Y (mesmo estudio) vs id inexistente, em favoritos, eventos e entrega | resposta IDENTICA (404 foto_nao_encontrada ou 403 entrega) para 'de Y' e 'inexistente' | POST /favoritos: Y=404 inex=404 igual=true \| POST /eventos abriu_foto: Y=404 inex=404 igual=true \| POST /entrega: Y=403 inex=403 igual=true | passou |
| F5c | Nenhum favorito/evento foi gravado em Y por causa dos pedidos de X | 0 favoritos e 0 eventos de foto em Y | favoritos em Y: 0; eventos de foto em Y: 0 | passou |
| F5d | URL assinada de Y apresentada com a sessao de X | 404 (vinculo com a sessao) | 404 | passou |
| F5e | Direto no banco como app_cliente da galeria X (estudio A): ler dados de Y (mesmo estudio) | 0 linhas em tudo; controle: fotos de X > 0 | galeria de Y=0, fotos de Y=0, objetos de Y=0, favoritos de Y=0, links de Y=0, sessoes de Y=0, selecao de Y=0; controle fotos de X=4 | passou |
| F5f | Como app_cliente (galeria X): INSERT/DELETE/UPDATE em dados de Y | inserts negados por RLS; delete/update afetam 0 linhas; Y intacta | inserir favorito em Y -> negado: new row violates row-level security policy for table "f \| inserir favorito de foto de Y com galeria X -> negado: new row violates row-level security policy for table "f \| inserir acesso em Y -> negado: new row violates row-level security policy for table "a \| inserir selecao em Y -> negado: new row violates row-level security policy for table "s \| apagar favoritos de Y -> sem erro \| alterar galeria de Y -> negado: permission denied for table galeria; Y depois: favoritos=0 titulo='G… | passou |
| F5g | Funcao sessao_cliente_da_galeria() com o resumo da sessao de Y chamada dentro da transacao da galeria X | 0 linhas (escopada pela galeria da transacao) | 0 | passou |

#### F6 Estúdio A vendo galeria ou arquivo de B

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F6a | Fotografa de A em 34 pedidos (GET e POST) contra a galeria/foto/ensaio/cliente do estudio B, comparados com id INEXISTENTE | resposta idêntica (mesmo status e corpo) à de um id inexistente: sem vazamento e sem diferenca (F13) | 34 pedidos: respostas identicas as de id inexistente; vazamentos de nome: 0 | passou |
| F6b | B intacto depois de todos esses pedidos de A | galeria de B continua publicada, 3 fotos, 9 objetos gravados | estado=publicada, fotos=3, objetos=9 | passou |
| F6c | A cria galeria usando o ensaio de B (POST /galerias/nova com ensaio=<id de B>) | recusado; nenhuma galeria nova ligada ao ensaio de B | status 404; galerias do ensaio de B: 1 (so a original) | passou |
| F6d | Como app_rls do estudio A, direto no banco: contar linhas do estudio B em 11 tabelas, ler/alterar/inserir a galeria de B | 0 linhas em todas; UPDATE afeta 0; INSERT negado (RLS); titulo de B intacto | galeria=0, foto=0, objeto=0, galeria_link=0, sessao_cliente=0, favorito=0, selecao_envio=0, acesso_galeria=0, cota_estudio=0, cliente=0, ensaio=0; galeria de B visivel=0; update retornou 0 linhas; insert: new row violates row-level security policy for table "foto"; titulo de B='Galeria G17' | passou |
| F6e | Como app_cliente com GUCs incoerentes (estudio de um lado, galeria de outro, vazio): ler a galeria/fotos | 0 linhas em toda combinacao incoerente (as DUAS condicoes estudio_id e galeria_id exigidas) | (est A, gal Z) galeria=0 \| (est B, gal X) galeria=0 \| (est B, gal Z) foto=3 [par coerente] \| (est A, gal vazio) galeria=0 \| (est vazio, gal X) galeria=0 | passou |

#### F7 GPS e dados da câmera na prévia

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F7a | Previa com metadados enviada ao servidor: 6 formas (APP1 Exif, Exif/GPS em comentario, APP13, APP1 apos SOS, 4000 px) | todas recusadas; controle limpo aceito | APP1 Exif: PUT 422 jpeg_app1_exif \| Exif no comentario (COM): PUT 422 jpeg_segmento_proibido \| GPS no comentario (COM): PUT 422 jpeg_segmento_proibido \| APP13 (Photoshop/IPTC): PUT 422 jpeg_segmento_proibido \| APP1 Exif DEPOIS dos dados do SOS (antes do EOI): PUT 422 jpeg_app1_exif \| maior lado 4000 px na previa: PUT 422 previa_dimensoes; controle limpo: reserva 201, PUT 200 | passou |
| F7b | Alta com Exif/GPS (informativo): servidor aceita ou recusa? | documentar (a alta e o original entregue a cliente; F7 trata da previa) | PUT alta com APP1: 200 (informativo) | passou |

#### F8 Arquivo malicioso disfarçado de foto

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F8a | Arquivo malicioso disfarcado de foto enviado como previa (HTML .jpg, SVG com script, PNG, GIF, vazio, cabeca JPEG+HTML, JPEG+HTML apos EOI) | todos recusados (assinatura/estrutura/EOI) | HTML renomeado .jpg: PUT 422 jpeg_assinatura \| SVG com script: PUT 415 tipo_invalido \| PNG: PUT 415 tipo_invalido \| GIF: PUT 415 tipo_invalido \| vazio: PUT 422 jpeg_assinatura \| cabeca JPEG (FFD8FFE0) + HTML: PUT 422 jpeg_estrutura \| JPEG valido + HTML depois do EOI: PUT 422 jpeg_bytes_apos_eoi | passou |
| F8b | Previa enviada com Content-Type text/html no PUT e depois servida | servida SEMPRE como image/jpeg + nosniff + CSP sandbox + frame-ancestors none + inline | PUT com text/html recusado, reenviado como image/jpeg; GET 200; content-type image/jpeg; nosniff nosniff; csp default-src 'none'; sandbox; frame-ancestors 'none'; disposition inline; x-frame-options DENY; corp same-origin | passou |
| F8c | Alta servida como download (visto em F4d: Content-Disposition attachment, no-store) | attachment | ver F4d (F4d) | passou |

#### F9 Estouro de disco e abuso de envio

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F9a | Enviar alem do reservado (+5000 B), abaixo do reservado (-300 B), a mesma variante 2x e PUT em foto sem reserva | alem: recusado e nada gravado; 2o PUT da mesma variante recusado; sem reserva 404 | alem do reservado: 413 acima_do_reservado; abaixo: 200 ; 1o PUT alta 200, 2o 409 ja_enviado; sem reserva 404 | passou |
| F9b | O objeto cortado nao ficou gravado | 0 objetos 'gravado' da previa | 0 | passou |
| F9c | Reservas absurdas (acima do limite por arquivo, previa acima do teto, negativo, texto, null, fracionario, 1e21) | todas recusadas (4xx) | alta 61 MB (limite por arquivo 60 MB): 413 \| previa 5 MB (teto da previa 0,6 MB): 413 \| negativo: 400 \| texto: 400 \| null: 400 \| fracionario: 400 \| numero gigante 1e21: 400 | passou |
| F9d | Cota: 350 reservas CONCORRENTES de 55 MB (alta) em 5 galerias do estudio B (70 por galeria; limite 60 fotos por galeria), ate estourar a cota | o total (usado + reservado) nunca passa da cota; as demais recusadas; no maximo 60 por galeria | cota 10.7 GB, livre antes 11.81 GB; aceitas 212, recusadas 138 ({"409 limite_fotos":30,"409 cota_cheia":108}); total reservado 11.78 GB <= teto 11.8 GB: true; maior numero de fotos numa galeria: 60 | passou |
| F9e | Observacao G04(2): app_rls consegue zerar o proprio usado_bytes por SQL (so por bug de codigo; nao e superficie da cliente) | documentar | permitido (1 linha) (conhecido, adiado para Fase 2) | passou |

#### F10 Cópia em cache compartilhado

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F10a | Cabecalhos de cache de previa e miniatura | Cache-Control private, max-age <= validade restante do link (<= 300 s) | previa: private, max-age=300 (restante 300s); miniatura: private, max-age=300; vary: Cookie | passou |
| F10b | Cache-Control das paginas e API da cliente | no-store em todas; X-Robots-Tag noindex | /g/<token>: no-store / noindex, nofollow \| /galeria: no-store / noindex, nofollow \| /galeria/entrega: no-store / noindex, nofollow \| /api/v1/cliente/galeria: no-store / noindex, nofollow \| /api/v1/cliente/fotos: no-store / noindex, nofollow \| /arquivos 404: no-store / (sem x-robots-tag) \| /api 401: no-store / noindex, nofollow (noindex confirmado nas paginas e API; o 404 de /arquivos nao precisa) | passou |

#### F11 Print e foto da tela: varredura T3 (nenhum texto promete impedir)

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| T3a | Varredura T3 ao vivo: 24 paginas/scripts/JSON (cliente: link, galeria, entrega, JS, API; painel: 12 telas; landing) contra 11 padroes de promessa de bloqueio | nenhuma promessa de impedir print/captura/copia | 0 ocorrencias | passou |
| T3b | Frase honesta presente: 'o site nao impede print nem foto da tela' na galeria da cliente (JS) e na tela 'Protecao desta galeria' | presente nas duas | pagina /galeria da cliente: true; painel protecao: true | passou |
| T3c | Todas as frases que mencionam print/captura/copia nas telas (para leitura humana) | so linguagem honesta (dificulta, rastreia, nao impede) | /galeria: "O site não impede print nem foto da tela." \|\| /assets/galeria.js: ""true" : "false"); $("gal-area").classList.toggle("gal-escura", on); }); // Incomodo, NAO protecao: tira o menu do botao direito e o arrastar das fotos (print e" \|\| painel: lista de galerias: "O site não impede print nem foto da tela." \|\| painel: ficha: "O site não impede print nem foto da tela." \|\| painel: protecao: "O site não impede print nem foto da tela." ; "Ver os acessos Voltar para a galeria O que a proteção não faz Texto pronto … (leitura manual no relatorio) | passou |
| T3d | Modelos de mensagem wa.me do link e do codigo (decodificados) | sem promessa de bloqueio; o codigo vai em mensagem separada | 2 mensagens: "Olá, Tereza! As fotos do seu ensaio já estão disponíveis para você ver. O código de acesso vai em outra mensagem. / Abra por este link: http:/" \| "Código para abrir a sua galeria: <codigo> / Ele só funciona com o link que enviei. Não compartilhe. / — Estudio Ficticio A"; com promessa: 0 | passou |

#### F13 Descobrir IDs pela API (parte do banco; as partes da API e das rotas estão em F5b e F6a)

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F13a | Identificadores nas tabelas principais sao UUID aleatorios (v4), nao sequenciais | todos v4 | galeria: 31 ok \| foto: 269 ok \| objeto: 300 ok \| galeria_link: 26 ok \| cliente: 300 ok \| ensaio: 243 ok \| usuario: 2 ok \| estudio: 2 ok | passou |

#### F14 Apagar rastros de acesso

| Ref | O que tentei | Resultado esperado | Resultado obtido (evidência) | Situação |
|---|---|---|---|---|
| F14 | Apagar/alterar rastros de acesso: UPDATE/DELETE como app_rls (dono do estudio) e app_cliente, mais o superusuario do banco; e a lista de privilegios | recusados; contagem inalterada | UPDATE como app_rls (dono do estudio): negado (permission denied for table acesso_galeria) \| DELETE de 1 linha como app_rls: negado (permission denied for table acesso_galeria) \| DELETE de tudo como app_rls: negado (permission denied for table acesso_galeria) \| UPDATE como app_cliente: negado (permission denied for table acesso_galeria) \| DELETE como app_cliente: negado (permission denied for table acesso_galeria) \| SELECT como app_cliente (so insercao): negado (permission denied for table acesso_galeria) \| INSERT… (gatilho historico_somente_insercao + grant) | passou |

#### F12 Remoção da marca por IA: posição e opacidade variando por foto

| Ref | O que tentei | Esperado | Obtido (evidência) | Situação |
|---|---|---|---|---|
| F12 | No navegador real, enviei 11 fotos pelo painel (uma com Exif e GPS) e li no banco as sementes que o navegador gravou; calculei a posição da marca (dx, dy, ângulo) com o **mesmo script do navegador** (`JS_ENVIO_PROC`). Depois repeti 200 rodadas de 10 sementes aleatórias | em 10 prévias, posição difere em pelo menos 8 | 11 sementes reais: **11 posições distintas**; 200 rodadas de 10: **mínimo de 10** posições distintas (critério: 8) (`galeria-g17-navegador-f7-f12.txt`) | passou |

Limite: a semente vem do navegador (`semente` no corpo da reserva); o servidor só confere faixa e tipo. Quem altera o navegador pode mandar sempre a mesma semente ou não aplicar a marca: é o risco aceito A2 (RSK-0020).

#### F7 no navegador de verdade (complemento)

Enviei 11 fotos de 3000 x 2000 (uma com Exif e GPS inseridos) pelo botão "Escolher fotos". Resultado: 33 objetos gravados; **0 prévias ou miniaturas com Exif, GPS ou XMP**; maior lado da prévia 2048 px; maior prévia 221.645 bytes (teto 0,6 MB); maior miniatura 13.728 bytes (teto 60 KB). A **alta** de `IMG_COM_GPS.jpg` manteve o Exif e o GPS (é o original que a cliente baixa; ver achado G17-08, informativo).

#### F13 Descobrir IDs pela API (complemento)

Além do F13a (todos os identificadores são UUID v4 aleatórios), a uniformidade da resposta está provada em: **F5b** (id de foto de outra galeria x id inexistente: mesmo status e mesmo corpo em favoritos, eventos e entrega) e **F6a** (34 pedidos da fotógrafa de A contra ids do estúdio B comparados com id inexistente: respostas idênticas, 0 vazamentos de nome).

#### F15 (Fase 2)

Fora do escopo desta fase (URL pré-assinada do R2). Continua registrado como RSK-0019.

## 5. Ajustes obrigatórios da seção 11 do plano e riscos aceitos (4.3)

| # | Ajuste | Onde confirmei | Situação |
|---|---|---|---|
| 1 | GET /g/<token> não cria sessão nem registra acesso; sessão só no POST | L2a (0 acessos, 0 sessões, sem Set-Cookie), L2c (303) | passou |
| 2 | Contador atômico; bloqueio vale até para o código certo; teto revoga o link; HMAC do código com chave própria | L3a, L8a (40 POSTs em paralelo: exatamente 4 x 401 e 36 x 429), L8b, L8c, L8d; HKDF com propósito "codigo" separado de "links" em `src/nucleo/links-assinados.ts:85` | passou |
| 3 | Sessão criada por função mínima; cookie com nome distinto | L5a (`galeria_sessao`, nunca `sessao`), L5f, L7b | passou |
| 4 | Políticas exigem estúdio **e** galeria; colunas ocultas por grant | F5e, F6e (5 combinações incoerentes de estúdio e galeria: 0 linhas), F4n (`semente_marca`, `sha256`, `excluir_apos`: permission denied), X1 (21 comandos fora do papel negados) | passou |
| 5 | /arquivos reconfere sessão, link, galeria e regra da alta a cada leitura; vínculo por sessão; travessia de pastas | F2a a F2i (incluindo **outra sessão da MESMA galeria**), F3a a F3c, F4g a F4k, L4a | passou |
| 6 | Dimensões, bytes, Exif, EOI, fluxo real, arquivo temporário | F7a, F8a, F9a a F9c, F7 no navegador | passou |
| 7 | Canal e aparelho vêm da sessão; /eventos recusa print/gravação; limites por sessão e por link | X3 (11 variações recusadas), X3b (429 antes de 140 eventos) | passou |
| 8 | Fluxo completo no navegador; no-store; noindex; frame-ancestors; XSS; token fora dos registros | roteiro passos 9 e 10; F10b; L2b, L2d, L2e; X5 (12 telas com HTML hostil sem escape; JS da cliente sem innerHTML); servidor sem nenhum log por pedido (os únicos `console.*` de `src/` são mensagens de inicialização e expiração) | passou |
| 9 | "Ver como a cliente" usa a sessão da fotógrafa, nunca cria link nem sessão; despublicar recusa na hora | X4 e X4b: **passou**. Mas veja **G17-01**: em rascunho a tela não mostra nada | passou (com o achado G17-01) |
| 10 | Expiração só apaga linha que confere estúdio e galeria; simulação; caminho só do banco | leitura de `src/nucleo/expiracao.ts` (consulta de candidatos e `update objeto ... where id, estudio_id, galeria_id, estado = 'gravado'`), `expiracao.test.ts` no npm test, roteiro passos 25 a 28 (simulação: nada apagado, 120 arquivos continuam no disco) | passou |
| 11 | Varredura T3 nasce na G03 e é completada na G14 | seção 6 | passou |
| 12 | Riscos aceitos A1 a A3 | A1: L3c e L3d (link + código vê até revogar; sessões limitadas a 10). A2: F7/F12 (marca só no navegador). A3: **Y4** (Authorization: Bearer, cabeçalhos próprios e query string com sessão válida: 401 em todos; só o cookie vale) | passou |

## 6. Varredura T3 e textos honestos

- `test/varredura-t3.test.ts` passou no npm test (7 testes, incluindo o caso negativo proposital).
- **Varredura ao vivo (T3a)**: 24 páginas, scripts e respostas JSON (cliente: link, galeria, entrega, `galeria.js`, `entrega.js`, API; painel: 12 telas; landing) contra 11 padrões de promessa de bloqueio ("impede print", "à prova de", "protegido contra cópia", "100% seguro", "blindada", "ninguém consegue copiar" etc.): **0 ocorrências**.
- **Frase honesta presente (T3b)**: "O site não impede print nem foto da tela." na galeria da cliente, na ficha, na lista de galerias, na tela "Proteção desta galeria" e na landing ("Nenhum sistema consegue impedir um print ou uma foto da tela feita com outro aparelho"). Todas as frases que mencionam print, captura ou cópia estão em `galeria-g17-t3-frases.txt`.
- **Mensagens do WhatsApp (T3d)**: 2 mensagens (link e código separados), sem promessa de bloqueio e sem o código dentro da mensagem do link.
- Texto do botão direito: "O botão direito e o arrastar das fotos estão desligados, mas isso é só um incômodo." (honesto).
- **Pendência G14 (5)** ("nem pelo banco" e "só funcionam no aparelho que pediu"): essas duas expressões **não existem mais** em `src/` (busca sem resultado); o texto vigente de "O que a proteção não faz" (`src/nucleo/galeria-acessos.ts:134`) não promete nada além do que verifiquei (a ressalva de que o vínculo do link de foto à sessão vale na Fase 1 e muda na Fase 2 por RSK-0019 continua só no risco, não na tela; sugestão baixa: acrescentar uma linha quando a Fase 2 começar).
- Aplicativo e Fase 2: nenhum texto da galeria afirma que um aplicativo impedirá capturas ("Hoje só existe o site... não há promessa de que ele consiga evitar capturas de tela").

## 7. Sensibilidade dos ataques (mutantes, só numa cópia)

Para provar que "passou" não é um teste cego, copiei `src/`, `migracoes/` e `test/` para o scratchpad, estraguei de propósito uma regra por vez na **cópia** (o app original nunca foi tocado) e rodei os mesmos ataques:

| Mutante (na cópia) | Ataques que o pegaram | Leitura |
|---|---|---|
| M0 nenhum | 0 falhas de 105 | a cópia sem defeito passa igual |
| M1 `/arquivos` deixa de conferir o vínculo da URL com a sessão | **F2i** (outra sessão da mesma galeria abre a URL) | meu primeiro conjunto **não** pegava este mutante (só testava outra galeria); acrescentei F2i e agora pega |
| M2 política da alta do `app_cliente` sem a regra "foto entregue" | **F4c, F4k** | proteção da alta na 2ª camada é de fato testada |
| M3 API da cliente sem checar a origem (CSRF) | **L6a, L6b, L6c** | |
| M5 bloqueio do código passa de 5 para 100 tentativas | **L3a, L8a, L8b, L8c, L8d** | força bruta |
| M6 só a camada da aplicação passa a listar fotos de todas as galerias (`where true`) | nenhum (não deveria) | a RLS do banco segura sozinha: **defesa em profundidade confirmada** |
| M7 e M8 camada da aplicação + políticas de foto e objeto sem `galeria_id` | nenhum | ainda segura: a política da galeria é consultada de dentro das de foto e objeto |
| M9 camada da aplicação + foto, objeto **e** galeria sem `galeria_id` (as 3 camadas) | **10 falhas: F5a, F5e, F6e, F2a, F2c, F2g, F2h, F2i, F10a, L4a** | quando o vazamento é real, os ataques gritam |

Conclusão: o vazamento entre clientes exigiria quebrar **três** camadas ao mesmo tempo (consulta, política de foto/objeto e política da galeria).

## 8. Acessibilidade (360 px, zoom de 200%, teclado, contraste)

Método: Playwright (Chromium) em 20 telas x 2 temas (claro e escuro), nas telas da cliente (link e código, link indisponível, link bloqueado, grade, tela cheia, revisar e enviar, entrega antes e depois de liberar) e nas telas da galeria do painel (lista, nova, ficha, editar, link e código, proteção, acessos, entrega, seleção, ver como a cliente). Três tamanhos: **360 x 740**; **640 x 400** (= zoom de 200% numa janela de 1280 px); **180 x 370** (= celular de 360 px com zoom de 200%). Capturas em `galeria-g17-capturas/acessibilidade/`; números por tela em `galeria-g17-acessibilidade.json`.

| Tela | Rolagem lateral 360 / zoom 200% / 180 px | Alvos < 44 px (360 / zoom / 180) | Contraste: falhas de elementos verificados (claro / escuro) | Teclado (360): paradas, foco sem indicador |
|---|---|---|---|---|
| cliente: link pede o codigo | não / não / não | 0 / 0 / 0 | 0/5 / 0/5 | 2 paradas de 2 focáveis; 0 sem indicador |
| cliente: link indisponivel | não / não / não | 0 / 0 / 0 | 0/3 / 0/3 | 0 paradas de 0 focáveis; 0 sem indicador |
| cliente: link bloqueado por tentativas | não / não / não | 0 / 0 / 0 | 0/4 / 0/4 | 0 paradas de 0 focáveis; 0 sem indicador |
| cliente: galeria (grade, 8 fotos) | não / não / não | 0 / 0 / 0 | 0/16 / 0/17 | 18 paradas de 18 focáveis; 0 sem indicador |
| cliente: galeria A (40 fotos, entrega liberada) | não / não / não | 0 / 0 / 0 | 0/16 / 0/16 | 18 paradas de 18 focáveis; 0 sem indicador |
| cliente: tela cheia (dialogo) | não / não / não | 0 / 0 / 0 | 0/19 / 0/20 | 2 paradas de 21 focáveis; 0 sem indicador |
| cliente: revisar e enviar (dialogo) | não / não / não | 0 / 0 / 0 | 0/26 / 0/26 | 2 paradas de 22 focáveis; 0 sem indicador |
| cliente: entrega ainda nao liberada (B) | não / não / não | 0 / 0 / 0 | 0/6 / 0/6 | 2 paradas de 2 focáveis; 0 sem indicador |
| cliente: entrega liberada (A) | não / não / não | 0 / 0 / 0 | 0/6 / 0/6 | 2 paradas de 2 focáveis; 0 sem indicador |
| painel: lista de galerias | não / não / não | 0 / 0 / 5 | 0/64 / 0/64 | 18 paradas de 22 focáveis; 0 sem indicador |
| painel: nova galeria (escolher ensaio) | não / não / não | 0 / 0 / 5 | 0/18 / 0/18 | 10 paradas de 14 focáveis; 0 sem indicador |
| painel: ficha da galeria publicada (A) | não / não / não | 0 / 0 / 5 | 0/79 / 0/79 | 19 paradas de 25 focáveis; 0 sem indicador |
| painel: ficha (B) | não / não / não | 0 / 0 / 5 | 0/79 / 0/79 | 19 paradas de 25 focáveis; 0 sem indicador |
| painel: editar configuracao | não / não / não | 0 / 0 / 5 | 0/28 / 0/28 | 16 paradas de 20 focáveis; 0 sem indicador |
| painel: protecao desta galeria | não / não / não | 0 / 0 / 5 | 0/65 / 0/65 | 11 paradas de 15 focáveis; 0 sem indicador |
| painel: acessos | não / não / não | 0 / 0 / 5 | 0/54 / 0/78 | 7 paradas de 11 focáveis; 0 sem indicador |
| painel: entrega (painel) | não / não / não | 0 / 0 / 5 | 0/86 / 0/86 | 35 paradas de 55 focáveis; 0 sem indicador |
| painel: selecao | não / não / não | 0 / 0 / 5 | 0/17 / 0/17 | 7 paradas de 11 focáveis; 0 sem indicador |
| painel: ver como a cliente | não / não / não | 0 / 0 / 5 | 0/17 / 0/17 | 7 paradas de 11 focáveis; 0 sem indicador |
| painel: link e codigo | não / não / não | 0 / 0 / 5 | 0/27 / 0/27 | 11 paradas de 15 focáveis; 0 sem indicador |

**Totais:** rolagem lateral em 0 das 120 medidas (0 = nenhuma); alvos abaixo de 44 px: 0 em 360 px, 0 no zoom de 200% e 110 em 180 px; contraste: **0 falhas em 1296 elementos de texto** verificados em 360 px (limite 4,5:1; 3:1 para texto grande); bordas de campos com menos de 3:1: 0.

- **360 px e zoom 200%:** sem rolagem horizontal e sem alvo abaixo de 44 px em todas as telas. Em **180 px** (zoom de 200% num celular de 360 px, caso extremo) a barra de navegação do painel mostra 5 itens com 36 px de largura (por 60 de altura): cabe nos 24 px do WCAG 2.2 AA (2.5.8), mas fica abaixo do padrão de 44 px da empresa. Baixo; nenhuma tela da cliente é afetada.
- **Contraste:** calculado por script (cor do texto contra o fundo efetivo, com transparência), nos dois temas; 0 falhas. Limite do método: ignora texto sobre foto ou gradiente (nenhuma tela tinha esse caso) e é uma aproximação, não substitui uma ferramenta como o axe.
- **Teclado:** a ordem de tabulação é a ordem visual em todas as telas (link de pular, navegação, conteúdo; na grade: "Ampliar a foto N" e "Escolher a foto N" alternados). **Todos os elementos que recebem foco mostram indicador visível** (contorno de pelo menos 2 px ou sombra): 0 sem indicador. Nenhuma armadilha de foco: a tabulação percorre a página e cicla. Na tabela, "paradas" menor que "focáveis" é diferença de contagem do meu script (a barra fixa e o link de pular mudam de posição ao receber foco e entram duas vezes na lista de focáveis; na tela cheia e em "Revisar e enviar" o fundo fica inerte, por isso 2 paradas de 21). Conferi a ordem real pelos nomes (ex.: link de pular, Início, Agenda, Clientes, Configurações, Mais, Nova galeria, as galerias...): nada ficou de fora.
- **Diálogos** (`galeria-g17-acessibilidade.json`, "dialogos"): o foco **entra** no diálogo ao abrir (tela cheia e "Revisar e enviar"); a tabulação fica **dentro** do diálogo (o fundo fica inerte; o único ponto fora é a barra do navegador, comportamento normal do `<dialog>` modal); **Escape fecha** e o foco **volta ao botão que abriu**. Na tela cheia, as setas esquerda e direita trocam de foto ("Foto 1 de 8" para "Foto 2 de 8" e de volta).
- **Leitor de tela:** não verifiquei (sem registro). Textos alternativos de toda foto conferidos ("Foto N de M, com marca d'água"), `role="status"` nos avisos, `aria-pressed` nos corações, `aria-label` nos botões de baixar.

## 9. Roteiro de aceite (relatorios/galeria.md, seção 4), executado passo a passo

Execução: Playwright (Chromium) com a janela da fotógrafa em 1280 px e as "pessoas" da cliente em contextos separados de 360 x 740 (a 2ª e a 3ª são contextos novos, como janela anônima). Servidor pela **entrada real** (`node src/adaptadores/local/servidor.ts`) com banco temporário na porta 4352; semente pelo comando real (`semente.ts`). 40 fotos sintéticas enviadas pelo botão "Escolher fotos" (Worker, canvas, XHR de verdade). Os passos 24 a 28 usam `scripts/simular-expiracao.ts` (sem `--real`). Capturas em `galeria-g17-capturas/roteiro/`.

**Resumo:** 30 passos/etapas ok (incluem P1 a P4 e a variante 6b que eu acrescentei), 2 falharam (**6 e 12**, ambos por texto/fluxo que não bate com a tela, não por segurança), 2 ficam com o fundador (**passo 3**, Shift+Esc, e **passo 5**, "pular" por instrução do CEO). O passo 17 ("Link indisponível") e o 5 (pular) corrigidos pelo CEO conferem.

| Passo | Situação | O que a tela mostrou (resumo) | O texto do roteiro bate? |
|---|---|---|---|
| P1 | ok | Semente criada (somente dados FICTICIOS). \| Banco: <scratchpad>\g17\roteiro-dados-6\banco | sim |
| P2 | ok | 40 JPEGs sinteticos gerados no navegador (3000x2000, 0.2 MB cada em media). DESVIO: o gerador do roteiro (provas/gerador-imagens.ts, 6000x4000, ~25 MB) NAO foi usado (10 min); a medida de memoria no passo 3 e manual de qualquer forma | sim; desvio meu: fotos de 3000 x 2000 (~0,2 MB), não as de 25 MB do gerador (10 min) |
| P3 | ok | Expiracao em modo SIMULACAO (nada e apagado): so relata a cada 60 min o que apagaria. / Servidor em http://127.0.0.1:4352 | sim |
| P4 | ok | http://127.0.0.1:4352/inicio \| "Ir para o conteúdo P Primeira Luz Início Agenda Clientes Financeiro (em breve) Galerias Configuraçõe" \| titulo: Início - Estudio Ficticio A | sim |
| 1 | ok | ensaio escolhido na lista (100 opcoes): "Vanessa Amostra 200 · Outro · 11/01/2027"; titulo "Outro - Vanessa Amostra 200", marca "Vanessa Amostra 200 · #A72A0C", codigo marcado por padrao: true; ficha: http://127.0.0.1:4352/galerias/3280b0e0-07db-4c61-84c6-dd3c1e5f5fb3?salvo=1 \| contagem "0 de 60 prévias prontas" \| estado rascunho: true | sim |
| 2 | ok | frases vistas durante o envio: Preparando a prévia com a marca… ; Enviando arquivo 1 de 3… ; Enviada ; Enviando arquivo 2 de 3… ; Enviando arquivo 3 de 3…; lista com 40 itens; maior atraso de resposta da pagina ao ping de script: 14 ms | sim |
| 3 | fica com o fundador / não executável por automação | FICA COM O FUNDADOR: o Gerenciador de tarefas do navegador (Shift+Esc) e uma janela do navegador, fora do alcance da automacao. Nao ha medida minha. | sim |
| 4 | ok | resumo: "40 de 40 fotos enviadas. Tudo certo." em 15 s (maquina com testes em paralelo); ao recarregar: "40 de 60 prévias prontas"; itens com Falhou: 0 | sim |
| 5 | fica com o fundador / não executável por automação | Pulado conforme o roteiro (corrigido pelo CEO). Sem execucao. | sim |
| 6 | FALHOU (texto do roteiro não bate com a tela) | 0 imagens na tela 'Ver como a cliente' com a galeria em RASCUNHO. Avisos na tela: "A galeria não está publicada. A cliente não vê nada agora. Publique a galeria para conferir as prévias. \| Esta galeria não está publicada. A cliente não a vê." | NÃO BATE. Com a galeria ainda em rascunho (estado do passo 6) a tela só mostra o aviso "A galeria não está publicada. A cliente não vê nada agora. Publique a galeria para conferir as prévias." e **0 fotos**. A ficha ainda diz "Antes de publicar, confira em Ver como a cliente". Ver G17-01. Variante 6b (depois do passo 7): 40 fotos carregadas (2048 x 1365) com marca. |
| 7 | ok | nome certo "Vanessa Amostra 200"; nome errado: aviso "O nome digitado não confere com o da cliente. Digite exatamente o nome mostrado acima para confirmar."; depois: publicada=true | sim |
| 6b | ok | 40 imagens; primeira carregou: true (2048x1365); captura rot-06b | sim |
| 8 | ok | link http://127.0.0.1:4352/g/<token>; codigo de 6 digitos; botoes do WhatsApp: 2 (Enviar o link pelo WhatsApp \| Enviar o código pelo WhatsApp); titulo "Link e código da galeria" | sim |
| 9 | ok | "Primeira Luz Sua galeria de fotos Digite o código de 6 números que a sua fotógrafa enviou em outra mensagem e toque em abrir. Código de 6 números Abrir a galeri"; cookies apos so abrir: [] | sim |
| 10 | ok | recusa: "Código incorreto. Confira o código e tente de novo."; apos certo: http://127.0.0.1:4352/galeria; aviso presente: true; titulo/aviso: "Ir para as fotos Primeira Luz Outro - Vanessa Amostra 200 Estas prévias são só para você escolher. Cada foto leva uma marca d'água, o endereço desta galeria é pessoal e as fotos finais, sem marca, chegam na entrega. … | sim |
| 11 | ok | tela cheia: Foto 1 de 40 -> Foto 2 de 40; coracoes marcados: 5 (de 41 na grade); contador: "5 de 40 escolhidas"; contextmenu bloqueado (preventDefault): true | sim |
| 12 | FALHOU (texto do roteiro não bate com a tela) | escolhidas: P1=5, P2=5, P3=5; sessoes distintas (3 cookies diferentes): true (prefixos me_BuD,kcSkMR,BbkU-5) | NÃO BATE. O roteiro diz "as escolhas de uma não aparecem na outra"; no produto a seleção é **da galeria**: as 3 pessoas viram as mesmas 5 escolhas (as 3 sessões são distintas). Ver G17-03. |
| 13 | ok | protecao: "Ir para o conteúdo P Primeira Luz Início Agenda Clientes Financeiro (em breve) Galerias Configurações Tema claro ou escuro Histórico de ações Sair Estudio Ficticio A Voltar para Galeria Proteção desta galeria Outro - Van"; acessos (inicio): "Ir para o conteúdo P Primeira Luz Início Agenda Clientes Financeiro (em breve) Galerias Configurações Tema… | sim |
| 14 | ok | cliente: "Seleção enviada."; trava (texto 'As escolhas estao travadas'): true; coracoes desabilitados: 40; texto 'A selecao ja foi enviada' do roteiro aparece: false; painel: "Ir para o conteúdo P Primeira Luz Início Agenda Clientes Financeiro (em breve) Galerias Configurações Tema claro ou escuro Histórico de ações Sair Estudio Ficti"; arquivo exportado (1… | O roteiro cita "A seleção já foi enviada"; a tela mostra "Seleção enviada. As escolhas estão travadas." (a frase do roteiro é a mensagem de erro da API, que a tela não exibe). Corações ficam desabilitados (40). |
| 15 | ok | "Link cancelado. Quem estava com a galeria aberta perde o acesso na próxima vez que tocar em qualquer coisa." | sim |
| 16 | ok (tocar) / texto diverge (recarregar) | P2 recarregou: "Primeira Luz Link indisponível Este link não está disponível. Ele pode ter vencido ou ter sido substituído. Peça um novo link à sua fotógrafa." (imagens: 0); P3 tocou numa foto: "Ir para as fotos Primeira Luz Outro - Vanessa Amostra 200 Estas prévias são só para você escolher. Cada foto leva uma ma" | Ao **tocar** numa foto a tela mostra "Este link não está mais ativo" (bate; POST /eventos recebe 401 e a grade some). Ao **recarregar** (outra opção do passo) a tela mostra "Link indisponível", não "não está mais ativo" (galeria-g17-passo16.txt). |
| 17 | ok | 404 "Primeira Luz Link indisponível Este link não está disponível. Ele pode ter vencido ou ter sido substituído. Peça um novo link à sua fotógrafa." | sim |
| 18 | ok | link novo != antigo: true; galeria abriu com o novo (http://127.0.0.1:4352/galeria); antigo: "Primeira Luz Link indisponível Este link não está disponível. Ele pode ter venci" | sim |
| 19 | ok | /galeria/entrega: "Ir para as fotos finais Primeira Luz Suas fotos finais Voltar para a galeria As fotos finais ainda não estão disponíveis Ou elas ainda não foram liberadas pelo "; /galeria tem aviso verde: false | sim |
| 20 | ok | h1 "Entrega das fotos finais"; secao 'Liberar entrega': true; fotos marcadas na tela: 40 caixas | sim |
| 21 | ok | fotos marcadas antes: 0 de 40 (padrao); prazo preenchido: 20; depois: "Ir para o conteúdo P Primeira Luz Início Agenda Clientes Financeiro (em breve) Galerias Configurações Tema claro ou escuro Histórico de ações Sair Estudio Ficti"; 'Baixe ate dd/mm': Baixe até 03/01; registro de quem e quando: em 14/12/2026 | sim |
| 22 | ok | aviso: "Suas fotos finais estão liberadas. Toque aqui para baixar."; tela: http://127.0.0.1:4352/galeria/entrega "Ir para as fotos finais Primeira Luz Suas fotos finais Voltar para a galeria Prazo para baixar Baixe até 03/01 Faltam 20 dias. Baixe e guarde uma cópia. Passado o prazo, os arquivos são apagados e não"; botao 'Baixar todas, uma a uma': true | sim |
| 23 | ok | arquivo sintetica-001.jpg, 0.17 MB (alta original, dimensoes 3000x2000); no painel de acessos: "Baixou uma foto final (foto 1: sintetica-001" | O roteiro já avisa que o texto pode variar: a lista de acessos mostra "Baixou uma foto final (foto 1: ...)", não o tipo `baixou_alta`. |
| 24 | ok | servidor encerrado por sinal (kill) pelo script; banco liberado para a simulacao | sim |
| 25 | ok | SIMULACAO (nada e apagado). Relogio simulado: 2026-12-14 (hoje + 0 dia(s)). / [expiracao 2026-12-14T11:22:04.315Z] modo=simulacao: APAGARIA (simulacao, nada foi apagado) 0 alta(s) e 0 previa(s)/miniatura(s) (0 bytes); 0 reserva(s) de envio abandonada(s); 0 link(s); 0 sessao(oes) vencida(s); falhas no armazenamento: 0. | sim |
| 26 | ok | SIMULACAO (nada e apagado). Relogio simulado: 2027-01-08 (hoje + 25 dia(s)). / [expiracao 2027-01-08T11:22:05.801Z] modo=simulacao: APAGARIA (simulacao, nada foi apagado) 40 alta(s) e 0 previa(s)/miniatura(s) (6650850 bytes); 0 reserva(s) de envio abandonada(s); 0 link(s); 4 sessao(oes) vencida(s); falhas no armazenamento: 0. / galeria 3280b0e0-07db-4c61-… | sim |
| 27 | ok | SIMULACAO (nada e apagado). Relogio simulado: 2027-03-24 (hoje + 100 dia(s)). / [expiracao 2027-03-24T11:22:07.063Z] modo=simulacao: APAGARIA (simulacao, nada foi apagado) 40 alta(s) e 80 previa(s)/miniatura(s) (15679924 bytes); 0 reserva(s) de envio abandonada(s); 1 link(s); 4 sessao(oes) vencida(s); falhas no armazenamento: 0. / galeria 3280b0e0-07db-4c… | sim |
| 28 | ok | ficha: "40 de 60 prévias prontas", 40 imagens na tela; arquivos gravados no disco (pasta de objetos do roteiro): 120 (esperado 120 = 40 fotos x 3) | sim |
| 29 | ok | Inicio sem aviso de prazo (esperado com prazos recem-criados): "nenhum aviso" | sim |

Divergências de texto a corrigir no roteiro (todas já na tarefa TSK-0075, menos a do passo 6, que é o achado médio G17-01): **passo 6** (rascunho não mostra fotos), **passo 12** (escolhas compartilhadas), **passo 14** (frase da trava), **passo 16** (frase ao recarregar).

## 10. Achados

| ID | Severidade | O que é | Evidência | Encaminhamento |
|---|---|---|---|---|
| **G17-01** | **MÉDIA** (fluxo, texto e aceite; sem vazamento) | "Ver como a cliente" **não mostra nenhuma foto enquanto a galeria é rascunho**: a página mostra "A galeria não está publicada... Publique a galeria para conferir as prévias" e a API `/ver/fotos` responde 409 `galeria_nao_publicada`; as URLs de prévia da fotógrafa também exigem galeria publicada. Só que a ficha da galeria diz "Antes de publicar, confira em Ver como a cliente", o passo 6 do roteiro manda ver **antes** de publicar e o risco aceito A2 (plano 4.3) usa essa conferência humana **antes de publicar** como compensação por o servidor não verificar a marca d'água. Hoje a conferência só é possível depois de publicar (o que não expõe nada à cliente, porque ela só entra com o link, e o link só nasce de galeria publicada) | roteiro passo 6 (0 imagens; `rot-06-ver-como-a-cliente-rascunho.png`) e 6b (40 imagens depois de publicar); `src/web/rotas-galerias.ts:156` (texto da ficha), `:319` (aviso), `:547` (`g.estado !== "publicada"` devolve nada), `src/web/arquivos.ts:113` (`g.estado = 'publicada'`); resposta 409 reproduzida no meu servidor | Decisão do CEO: **(a)** corrigir o texto e a ordem: ficha e roteiro passam a dizer "Publique e confira em Ver como a cliente **antes de gerar o link**" (publicar não revela nada) e o passo 6 vai para depois do 7; ou **(b)** permitir "ver como" em rascunho (sessão da fotógrafa, só prévias; mexe em `prevaVisivel`, `linhaDaPrevia` e nos testes G06). Eu recomendo (a), que é só texto. Não tem tarefa criada: o CEO escolhe |
| G17-02 | baixa | 2 testes de agenda falham só hoje (data fixa 14/12/2026 = hoje) | `galeria-g17-npm-test.txt`; `galeria-g17-agenda-relogio-12-12.txt` (7 de 7 com relógio em 12/12) | tarefa **TSK-0074** |
| G17-03 | baixa | A seleção é **uma por galeria**, compartilhada por todos os aparelhos do link; quem tem link e código vê, altera e pode **enviar** a seleção (que trava de vez). Coerente com A1, mas o roteiro diz o contrário e o plano 4.3 não lista o efeito | passo 12 (5 escolhas iguais nas 3 sessões); tabela `favorito` sem coluna de sessão; X3c | risco **RSK-0023**; texto na tarefa **TSK-0075** |
| G17-04 | baixa | Textos do roteiro que não batem com a tela: passo 14 (frase da trava) e passo 16 ao recarregar | seção 9 | **TSK-0075** |
| G17-05 | baixa (pendência G17 (2)) | O alerta de aparelhos conta o cookie `galeria_aparelho`, que a cliente controla: 8 sessões com o mesmo valor não disparam o alerta. O teto fixo de 10 sessões por link e a revogação continuam valendo; quem quiser fugir do alerta precisa saber editar cookies | L3c; `src/web/rotas-cliente.ts:108`, `src/nucleo/galeria-acessos.ts:36` | **TSK-0075** (documentar ou contar por sessão) |
| G17-06 | baixa (pendência G17 (6)) | Rotas desconhecidas (`/foo`, `/galeria/nao-existe`, `/api/v1/cliente/a/b`) respondem 404 em **texto simples** ("Nao encontrado."), diferente do 404 em JSON de um recurso desconhecido dentro da API. É uniforme (não vaza nada: F13) | F1b; `src/nucleo/manipulador.ts:124` | **TSK-0075** (decidir o formato) |
| G17-07 | baixa (pendência G17 (7)) | `npm run test:e2e` regrava 83 arquivos versionados de `relatorios/` e reescreve `.dados/e2e-resultados` | seção 3 | **TSK-0075** (mandar as capturas para fora de `relatorios/` por padrão) |
| G17-08 | informativo | A **alta mantém o Exif e o GPS** do original (a prévia e a miniatura não). É o arquivo que a cliente baixa; vale um aviso à fotógrafa se ela não quiser entregar a localização | F7b e F7 no navegador | sem tarefa; decisão de produto |
| G17-09 | informativo (RSK-0021 continua aberto) | Funções SECURITY DEFINER chamáveis por `app_rls` não filtram por estúdio: com o **resumo secreto de 256 bits** de uma sessão de B, código dentro de `comEstudio(A)` consegue localizar e encerrar essa sessão (X2); sem o resumo, nada (X2b: 0 linhas). A revogação do link também não está na política do `app_cliente` (X2c: com o GUC de uma galeria revogada o papel ainda vê as fotos; quem derruba é a aplicação, e L4a/L4b provam que derruba) | X2, X2b, X2c | manter o risco para a TSK-0036 (Neon), como já registrado |
| G17-10 | informativo (RSK-0022 continua aberto) | A galeria da cliente tem só o aviso em linha; não existem "foto destaque", mensagem da fotógrafa nem botão "Entendi, ver minhas fotos" (captura `rot-10-galeria-360px.png`). Decisão do fundador, já registrada | roteiro passo 10 | nenhuma ação minha |
| G17-11 | informativo | No PGlite o usuário de sessão é superusuário; um `SET ROLE` cru (fora do executor da aplicação) troca de papel e **deixou minha conexão de teste inutilizável**; pelo executor real (`comGaleria`, `comEstudio`) 24 de 24 comandos de papel/sessão/estrutura são recusados (X1b). Na Fase 2 a conexão não pode ser superusuária | X1, X1b | já previsto na TSK-0036 |

**Nenhum achado alto ou crítico.** Dos itens "G17" da memória: (2) = G17-05, (6) = G17-06, (7) = G17-07, todos confirmados; RSK-0021 e RSK-0022 conferidos acima.

## 11. O que não consegui verificar (sem registro)

1. **Pico de memória no Shift+Esc (passo 3):** janela do navegador, fora do alcance da automação. Fica com o fundador. Não fiz medida substituta.
2. **Fotos de 25 MB:** usei fotos sintéticas de ~0,2 MB (gerar as 40 de 25 MB leva ~10 min); os tempos de envio que anotei (15 a 16 s para 40 fotos, com o computador ocupado) **não são comparáveis** com os 72 s do relatório de desempenho. Desempenho não era escopo desta revisão.
3. **Celular de verdade, rede móvel, Safari/iPhone, Edge/Chrome de marca:** só o Chromium do Playwright (e o WebKit da suíte da desenvolvedora). O servidor só aceita 127.0.0.1 (Y2: o IP da rede local 192.168.0.13 recusou a conexão).
4. **Leitor de tela e checklist completo de WCAG 2.2:** não. Contraste foi calculado por script (aproximação), não por ferramenta certificada.
5. **Exclusão real de arquivos (`--real`):** nunca executei, como mandado. Verifiquei por leitura do código e pelos testes que já estão no npm test.
6. **Corrida real no Neon e Fase 2 (F15, RSK-0019):** o PGlite serializa as chamadas; fora do escopo.
7. **Teste de esvaziar a tabela de acessos em massa (F14):** o hook da plataforma barrou o comando (pedido APR-0024, falso positivo, registrado para o fundador; **não contornei**). Troquei por inspeção dos privilégios do banco: `app_rls` só tem SELECT e `app_cliente` só INSERT em `acesso_galeria`, e UPDATE/DELETE até do superusuário são recusados pelo gatilho (F14).
8. **Falha isolada do meu roteiro de ataque:** em 1 de 7 execuções completas o login da fotógrafa de teste deixou de valer no meio da bateria (as 4 repetições seguintes, idênticas, passaram 100%); não reproduzi nem expliquei. Não há sinal de que seja do produto, mas registro.

## 12. Confirmação de que não deixei nada além dos meus relatórios e capturas

- `git status`: **nenhum arquivo versionado modificado**; os únicos itens novos meus são `relatorios/galeria-g17-*` (ver seção 13). Os não versionados que já existiam (`relatorios/galeria.md`, `desempenho-galeria*`, `scripts/`) continuam como estavam.
- SHA-256 de **196 arquivos** de `src/`, `test/`, `scripts/` e `e2e/` antes e depois: **idênticos**. `migracoes/` e `design/` não foram editados (os mutantes só existiram na cópia em `scratchpad/.../mut/app`).
- `relatorios/`: depois do e2e restaurei os 83 arquivos que ele regravou; 0 diferenças contra o SHA-256 do início (fora dos meus arquivos novos).
- HEAD continua `06cfe4c`. Não fiz commit nem push.
- Nunca toquei em `.dados/` nem na porta 4320. Observação: durante a revisão, `.dados/banco`, `.dados/objetos` (9 arquivos) e o arquivo de ambiente local do app foram criados/alterados entre 08:16 e 08:18 por **outro processo** (provavelmente o fundador abrindo o app pela primeira vez e enviando 3 fotos): nenhum dos meus textos de teste aparece nesses arquivos. A única pasta de `.dados` que o meu e2e mexeu foi `.dados/e2e-resultados` (artefatos do Playwright).
- Os processos que iniciei (servidores 4351 a 4353 e navegadores) foram encerrados por mim, pelo identificador do processo.

## 13. Arquivos desta revisão (todos em `relatorios/`)

- `galeria-g17-qa.md` (este), `galeria-g17-npm-test.txt`, `galeria-g17-e2e.txt`, `galeria-g17-agenda-relogio-12-12.txt`
- `galeria-g17-ataques.json` (113 verificações), `galeria-g17-roteiro.json`, `galeria-g17-acessibilidade.json`, `galeria-g17-navegador-f7-f12.txt`, `galeria-g17-t3-frases.txt`, `galeria-g17-passo16.txt`
- `galeria-g17-capturas/roteiro/` (18 capturas) e `galeria-g17-capturas/acessibilidade/` (360 px nos dois temas e zoom de 200% no tema claro)
- `galeria-g17-scripts/` (os scripts de ataque, do roteiro, da acessibilidade e do mutante; para reproduzir: `node atq.ts <porta> <pasta> l1,l2,l3,l4,f1,f2,f3,x,y,t3` dentro dessa pasta, com o app em `APP` de `lib.ts`)
- Tarefas e riscos criados: TSK-0074, TSK-0075, RSK-0023.
