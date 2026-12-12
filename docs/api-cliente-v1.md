# API v1 da cliente (galeria privada)

Contrato da API JSON usada pela galeria web e, no futuro, pelo app Android. Conferido automaticamente por `test/api-cliente-contrato.test.ts`:
os campos e os tipos de cada resposta abaixo são comparados com as respostas reais. Mudou a resposta, mude este arquivo (o teste falha se divergir).

## Regras gerais

- **Base:** `/api/v1/cliente/<recurso>` (somente `127.0.0.1` na Fase 1).
- **Autenticação (Fase 1):** somente o cookie `galeria_sessao` (HttpOnly, SameSite=Lax), criado pelo `POST /g/<token>`. A sessão é conferida no banco a cada chamada
  (sessão não vencida e link não revogado). O cookie da fotógrafa (`sessao`) **não vale** aqui. `Authorization: Bearer` fica para a fase do app e **não** é aceito agora.
- **Quem é a cliente vem da sessão.** A galeria, o canal (`web`), o aparelho e o tipo de aparelho são lidos da sessão no servidor, nunca do corpo do pedido.
  Qualquer campo desconhecido no corpo (por exemplo `canal`, `aparelho_id`, `tipo_aparelho`, `galeria_id`) é recusado com `422 campo_nao_permitido`.
- **POST (proteção contra envio por outro site, L6):** exige cabeçalho `Origin` (ou `Referer`) do próprio endereço **e** `Content-Type: application/json`. Senão: `403` (antes de qualquer outra checagem).
  Corpo: objeto JSON de até 2048 bytes (contados pelo fluxo recebido).
- **Cabeçalhos de toda resposta:** `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`,
  `X-Content-Type-Options: nosniff`, `X-Api-Versao: 1`, `Vary: Cookie`. Nenhuma rota devolve HTML. O cookie é renovado (Set-Cookie) a cada resposta autenticada.
- **Versão:** toda resposta de sucesso traz `"versao": 1`. Dentro da v1 só entram campos novos (clientes devem ignorar campos desconhecidos); remover ou mudar o tipo de um campo exige `/api/v2`.
- **Datas:** texto ISO 8601 em UTC (por exemplo `2027-03-10T13:00:00.000Z`).
- **Links de foto:** `previa` e `miniatura` são caminhos assinados `/arquivos/<token>`, válidos por `links_validade_seg` segundos e **ligados à sessão** (copiados para outro aparelho, não abrem).
  A API **nunca** devolve a foto de alta resolução, nem link para ela, antes ou depois da liberação (a entrega da alta é outra rota, em outra tarefa).
- **Dados da cliente:** a API não devolve nome, WhatsApp, e-mail, ensaio nem identificador interno do estúdio. Só aparece o que é exibido na galeria: título, texto da marca d'água e nome de exibição das fotos.
- **Erros:** `{ "erro": "<codigo>", "mensagem": "<texto para a pessoa>" }` (sem `versao`). Lista na seção Erros.
- **Limites por sessão (janela de 10 minutos):** 120 eventos e 100 ações (favoritar, desfavoritar, enviar seleção). Excedeu: `429 muitos_pedidos` com `Retry-After`.
  Favoritos: no máximo `limite_favoritos` (o limite de fotos finais da galeria).
- **Foto inexistente, foto de outra galeria, foto ainda não pronta e identificador malformado recebem exatamente a mesma resposta** (`404 foto_nao_encontrada`): a API não deixa descobrir identificadores.

## GET /api/v1/cliente/galeria

Dados da galeria da sessão (texto da marca d'água incluído, para a galeria desenhar a marca no navegador).

#### Resposta (200)

| Campo | Tipo | Descrição |
|---|---|---|
| `versao` | inteiro | Sempre 1 |
| `galeria` | objeto | Dados da galeria |
| `galeria.titulo` | texto | Nome da galeria |
| `galeria.texto_marca` | texto | Texto da marca d'água |
| `galeria.intensidade_marca` | inteiro | 1 a 100 |
| `galeria.total_fotos` | inteiro | Fotos prontas |
| `galeria.limite_favoritos` | inteiro | Quantas fotos a cliente pode escolher |
| `galeria.total_favoritos` | inteiro | Quantas já escolheu |
| `galeria.previas_expira_em` | data | Até quando as prévias ficam disponíveis |
| `galeria.selecao_enviada` | booleano | A seleção já foi enviada? |
| `galeria.selecao_enviada_em` | data ou nulo | Quando foi enviada |
| `galeria.alta_liberada` | booleano | A fotógrafa já liberou as fotos finais? (só informa; a API v1 não entrega a alta) |
| `sessao` | objeto | Sessão atual |
| `sessao.canal` | texto | `web` na Fase 1 |
| `sessao.expira_em` | data | Fim da sessão |

## GET /api/v1/cliente/fotos

Fotos prontas, em ordem, com links assinados de miniatura e prévia (ambas com marca d'água; nunca a alta).

#### Resposta (200)

| Campo | Tipo | Descrição |
|---|---|---|
| `versao` | inteiro | Sempre 1 |
| `total` | inteiro | Quantidade de fotos listadas |
| `links_validade_seg` | inteiro | Validade dos links, em segundos |
| `fotos` | lista | Fotos |
| `fotos[].id` | texto | Identificador da foto (UUID) |
| `fotos[].ordem` | inteiro | Posição |
| `fotos[].nome_exibicao` | texto | Nome de exibição |
| `fotos[].largura` | inteiro | Pixels da prévia original |
| `fotos[].altura` | inteiro | Pixels da prévia original |
| `fotos[].favorita` | booleano | Está nos favoritos? |
| `fotos[].miniatura` | texto | Caminho assinado da miniatura |
| `fotos[].previa` | texto | Caminho assinado da prévia |

## GET /api/v1/cliente/favoritos

#### Resposta (200)

| Campo | Tipo | Descrição |
|---|---|---|
| `versao` | inteiro | Sempre 1 |
| `favoritos` | lista | Identificadores das fotos favoritas |
| `favoritos[]` | texto | UUID da foto |
| `total` | inteiro | Quantidade de favoritos |
| `limite` | inteiro | Máximo de favoritos |
| `selecao_enviada` | booleano | Depois do envio da seleção os favoritos não mudam mais |

## POST /api/v1/cliente/favoritos

Favorita ou desfavorita uma foto. Repetir o mesmo pedido não muda nada.

#### Pedido

| Campo | Tipo | Descrição |
|---|---|---|
| `foto_id` | texto | Identificador da foto |
| `favorita` | booleano | `true` favorita, `false` desfavorita |

#### Resposta (200)

| Campo | Tipo | Descrição |
|---|---|---|
| `versao` | inteiro | Sempre 1 |
| `foto_id` | texto | A foto pedida |
| `favorita` | booleano | Estado final |
| `total` | inteiro | Favoritos depois da mudança |
| `limite` | inteiro | Máximo de favoritos |

## GET /api/v1/cliente/selecao

#### Resposta (200)

| Campo | Tipo | Descrição |
|---|---|---|
| `versao` | inteiro | Sempre 1 |
| `selecao` | objeto | Estado da seleção |
| `selecao.enviada` | booleano | Já enviada? |
| `selecao.enviada_em` | data ou nulo | Quando |
| `selecao.total` | inteiro ou nulo | Quantas fotos foram enviadas |

## POST /api/v1/cliente/selecao

Envia a seleção: congela a lista de favoritos (uma vez só, não pode ser desfeita). Corpo: objeto vazio `{}`.

#### Pedido

Sem campos (`{}`).

#### Resposta (201)

| Campo | Tipo | Descrição |
|---|---|---|
| `versao` | inteiro | Sempre 1 |
| `selecao` | objeto | Estado da seleção |
| `selecao.enviada` | booleano | Sempre `true` |
| `selecao.enviada_em` | data | Quando |
| `selecao.total` | inteiro | Quantas fotos foram enviadas |

## POST /api/v1/cliente/eventos

Registra que a cliente viu a galeria ou abriu uma foto. Na Fase 1 (web) só existem dois tipos: `viu_galeria` e `abriu_foto`.
`print_detectado` e `gravacao_detectada` são **recusados** (`403 evento_so_do_app`): só o app, numa fase futura, poderá informá-los. Canal, aparelho e tipo de aparelho vêm da sessão.

#### Pedido

| Campo | Tipo | Descrição |
|---|---|---|
| `tipo` | texto | `viu_galeria` ou `abriu_foto` |
| `foto_id` | texto | Obrigatório em `abriu_foto`; proibido em `viu_galeria` |

#### Resposta (201)

| Campo | Tipo | Descrição |
|---|---|---|
| `versao` | inteiro | Sempre 1 |
| `registrado` | booleano | Sempre `true` |

## Erros

Formato: `{ "erro": "<codigo>", "mensagem": "<texto>" }`.

| Status | `erro` | Quando |
|---|---|---|
| 400 | `pedido_invalido` | JSON inválido, não é objeto ou campo obrigatório ausente ou de tipo errado |
| 401 | `nao_autenticada` | Sem sessão da cliente, sessão vencida, falsa ou de link revogado (a sessão da fotógrafa não vale) |
| 403 | `origem_nao_permitida` | POST com `Origin`/`Referer` de outro endereço ou ausente |
| 403 | `tipo_de_conteudo_invalido` | POST sem `Content-Type: application/json` |
| 403 | `evento_so_do_app` | `print_detectado` ou `gravacao_detectada` em `/eventos` |
| 403 | `canal_nao_aceito` | Sessão de canal diferente de `web` (app) na Fase 1 |
| 404 | `nao_encontrada` | Recurso desconhecido |
| 404 | `galeria_indisponivel` | Galeria despublicada ou com prévias vencidas |
| 404 | `foto_nao_encontrada` | Foto inexistente, de outra galeria, não pronta ou id malformado (resposta idêntica) |
| 405 | `metodo_nao_permitido` | Método não previsto (cabeçalho `Allow` informa os aceitos) |
| 409 | `selecao_ja_enviada` | Mudar favorito ou reenviar a seleção depois do envio |
| 409 | `limite_de_favoritos` | Passou do limite de fotos finais |
| 409 | `sem_favoritos` | Enviar a seleção sem nenhum favorito |
| 413 | `corpo_grande_demais` | Corpo acima de 2048 bytes |
| 422 | `campo_nao_permitido` | Campo desconhecido no corpo (inclui `canal`, `aparelho_id`, `tipo_aparelho`) |
| 422 | `tipo_invalido` | Tipo de evento desconhecido |
| 429 | `muitos_pedidos` | Limite por sessão excedido (`Retry-After` em segundos) |

## Fica para a fase do app (não existe agora)

`Authorization: Bearer` (troca do token do link por sessão com canal `app_android`); `print_detectado` e `gravacao_detectada` vindos do app; download da alta resolução;
contagem de pedidos por sessão no banco (hoje em memória do processo, reinicia com ele).
