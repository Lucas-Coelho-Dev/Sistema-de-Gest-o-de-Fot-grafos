# Primeira Luz

Sistema de gestão para fotógrafas e fotógrafos de gestante, recém-nascido, família e datas comemorativas.
Está em teste com um estúdio-piloto.

Estado atual: **versão de teste local**, com dados fictícios. Ainda não foi publicado em produção.

## O que já funciona
- Painel da fotógrafa: início, clientes (ficha, saúde e consentimentos), ensaios, agenda (dia, semana, mês),
  mensagens de WhatsApp prontas, histórico de ações e configurações.
- Página de apresentação em `/apresentacao`.
- Protótipos clicáveis do portal da cliente e das próximas telas do painel em `design/`.

## Segurança
- Dados de cada estúdio isolados no banco por Row Level Security (RLS), com testes de isolamento.
- Galeria (G15): `test/isolamento-estudios.test.ts` (com `test/isolamento-galeria-g15.ts`) cobre estúdio A x B em toda sub-rota de galerias/fotos e em `/arquivos`, cliente X x Y x Z em toda rota do grupo `cliente` e da API v1, a camada 2 como `app_rls` e `app_cliente`, a proteção da alta (antes da liberação, depois do prazo, despublicada, link revogado) e o meta-teste que falha se uma rota ou recurso novo não tiver cenário.
- Senhas com PBKDF2-SHA256 (600.000 iterações); sessão em cookie HttpOnly e SameSite=Strict.
- Checagem de origem em todo POST; CSP sem `unsafe-inline`; servidor só em 127.0.0.1.
- A galeria protegida **dificulta e deixa rastro, mas não impede** captura de tela.

## Como rodar
Requer Node.js 24 ou mais novo.

```
npm install
npm run semente      # cria estúdios e clientes fictícios para testar
npm start            # http://127.0.0.1:4320
npm test             # testes unitários e de integração
npm run test:e2e     # testes de navegador (Playwright: Chromium e WebKit)
```

Variável opcional: `WHATSAPP_CONTATO` (só dígitos, 10 a 15). É o número do botão da página de apresentação;
sem ela, os botões não aparecem.

## Chave dos links de arquivo (`ARQUIVOS_CHAVE`)
As fotos da galeria só são entregues por links assinados e de vida curta (`/arquivos/<link>`). A assinatura usa uma chave
secreta, `ARQUIVOS_CHAVE`: texto em base64 que representa **pelo menos 32 bytes**. **O servidor não inicia sem ela**
nem com uma chave menor que isso.

- **Primeira execução (o caso do dia a dia):** não precisa fazer nada. Se a chave não existir no ambiente nem no
  arquivo `.env` desta pasta, o `npm start` gera uma chave aleatória, grava no `.env` e segue. A chave **não é
  mostrada** na tela. O `.env` (como a pasta `.dados/`) fica fora do Git. *Por que assim:* o fundador continua
  rodando `npm start` sem configurar nada, e a chave nunca fica escrita no código.
- **Se você mesmo definir a chave** (variável de ambiente ou linha `ARQUIVOS_CHAVE=...` no `.env`) e ela for curta ou
  inválida, o servidor **não a troca em silêncio**: mostra o erro e não inicia. Para gerar uma:
  `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`.
- Trocar a chave invalida todos os links já emitidos (eles têm validade de minutos; basta recarregar a página).
- `npm test` não usa o `.env`: os testes têm a própria chave fictícia.
- Os arquivos das fotos ficam em `.dados/objetos/` e **não podem ser abertos por endereço**: a única porta é o link
  assinado, conferido no banco a cada leitura.

## Licenças de terceiros
As fontes Instrument Sans e Instrument Serif (SIL OFL 1.1) e os ícones Phosphor (MIT) ficam em `src/web/assets/`,
cada um com sua licença.

## Link e código da cliente (galeria protegida)
A cliente não tem login. A fotógrafa abre a galeria (publicada) no painel e usa **Link da cliente → Gerar link**. A tela mostra, **uma única vez**,
o link e o código de 6 números, com dois botões do WhatsApp: **uma mensagem só com o link e outra só com o código**. O sistema não envia nada:
só monta o endereço `wa.me` para a fotógrafa revisar e tocar em enviar.

- **Validades (decisão DEC-0025):** o link vale 30 dias (nunca além do fim das prévias); a sessão no aparelho vence após 7 dias **sem uso**
  e nunca depois do link. Configuráveis em `Configuracao.galeriaCliente` (`linkDias`, `sessaoDias`, `bloqueioSeg`).
- **Abrir o link não cria acesso:** `GET /g/<link>` só mostra uma página com o botão (e o campo do código). O pré-visualizador do WhatsApp e
  o antivírus abrem links sozinhos e, por isso, não geram sessão, nem acesso registrado, nem tentativa de código. A sessão nasce no `POST`,
  que responde 303 para `/galeria` (endereço **sem** o link).
- **Código:** 5 erros seguidos bloqueiam o link (15 min por padrão; mínimo de 60 s, fixo no banco) e cada erro vira o registro `codigo_errado`.
  Durante o bloqueio nem o código certo abre. O 3º bloqueio cancela o link. A contagem é feita dentro do banco (linha travada, antes de
  comparar) e **confirmada** mesmo com código errado. O banco guarda só um HMAC do código (chave derivada própria, ligada àquele link).
- **Sessão:** cookie `galeria_sessao` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` quando `cookieSeguro` estiver ligado na Fase 2),
  distinto do `sessao` da fotógrafa; nenhuma rota aceita os dois (exceto `/arquivos`, que confere o tipo no link assinado). `Path=/` porque
  o cookie precisa chegar a `/galeria`, `/api/v1/cliente` e `/arquivos`, e um único `Path` não cobre os três. Uma nova troca no mesmo
  aparelho (apresentando o cookie antigo) encerra a sessão antiga; outros aparelhos têm sessão própria.
- **Cancelar/gerar novo:** gerar um novo link cancela o anterior; **Cancelar o link** derruba na hora quem está com a galeria aberta (a
  próxima requisição é recusada).
- **Mensagens:** link inexistente, vencido, cancelado, galeria despublicada ou endereço malformado dão **a mesma página** (mesmo status e corpo).
- **Limite conhecido (histórico do navegador):** o endereço `/g/<link>` fica no histórico do navegador da cliente (e pode ficar em
  sincronização do navegador). Quem usar aquele aparelho/conta pode reabrir a página do link, mas ainda precisa do código para criar
  uma sessão. Mitigações: código em mensagem separada, validade de 30 dias, cancelamento em 1 toque e `Referrer-Policy: origin`
  (o endereço com o link nunca sai como `Referer`). O servidor não escreve o endereço em nenhum registro.

## Entrega final em alta (G12)
A fotógrafa abre **Galeria → Entrega das fotos finais** (`/galerias/<id>/entrega`).
- **Liberação manual** (decisão D3 do fundador): marca as fotos entregues (o padrão é a seleção da cliente), marca **"pagamento conferido"** (obrigatório; sem isso nada muda)
  e escolhe o prazo (20 dias por padrão). O sistema **não confere pagamento**: a regra financeira fica para o Lote 6. Quem liberou, quando e a confirmação vão para o histórico de ações.
- **"Baixe até dd/mm"**: o prazo aparece para a cliente e para a fotógrafa. Prorrogar (7 ou 14 dias na tela; 1 a 60 na regra) e reabrir depois do fim ficam registrados (de quando para quando, quem, quando).
- **Substituir a alta** pela versão editada: reserva o espaço, envia o arquivo e a troca é feita numa só transação; a cota fica `usado − antigo + novo`. Desistiu ou falhou: só a reserva volta e a alta antiga continua valendo.
- **Cliente:** `/galeria/entrega`. Cada clique em **Baixar** gera um **link novo** (60 s, ligado à sessão, `attachment` + `no-store`) e registra `baixou_alta`. **"Baixar todas"** baixa uma a uma, sem ZIP (DEC-0010).
- **Proteção da alta (ameaça F4), em duas camadas independentes:** (1) a aplicação (API e `/arquivos`) reconfere a cada pedido sessão, link da cliente, galeria publicada, liberação, prazo e marcação da foto;
  (2) a política RLS do papel `app_cliente` devolve **0 linhas da alta** antes da liberação, depois do prazo e para foto não entregue.
- **Contorno por `/arquivos/<link>`:** um link de alta já emitido deixa de abrir **na hora** ao revogar o link da cliente, ao acabar o prazo, ao desmarcar a foto ou ao despublicar, porque a rota reconfere tudo a cada leitura;
  além disso o link vale só 60 s. Se a entrega for reaberta, um link ainda dentro dos 60 s volta a abrir (por isso a validade é curta).
- Contrato da API: `docs/api-cliente-v1.md` (recurso `entrega`).

## Expiração e exclusão por prazo (G13)
`executarExpiracoes(agora)` (relógio injetável) apaga, em lotes de tamanho configurável, a **alta** vencida (`entrega_expira_em`) e as **prévias/miniaturas** vencidas (`previas_expira_em`), devolve a cota,
cancela os links e derruba as sessões das galerias com prévias vencidas, remove **reservas de envio abandonadas (mais de 2 h)** de todos os estúdios e varre as **sessões da cliente vencidas**.
Galeria, linhas das fotos e histórico de acessos **ficam**. Cada exclusão vai para o histórico de ações. Excluir uma foto ou uma galeria pela fotógrafa também devolve o espaço.
Os avisos de 7 e 2 dias aparecem no **Início** da fotógrafa. A varredura só descobre quais estúdios têm trabalho; quem apaga é sempre o código do próprio estúdio (RLS) e cada comando confere `estudio_id` e `galeria_id`.

> **MODO SIMULAÇÃO É O PADRÃO.** O temporizador do servidor (a cada 60 min; `EXPIRACAO_INTERVALO_MIN`) e o comando manual **só relatam o que apagariam**. A exclusão real exige configuração explícita:
> `EXPIRACAO_MODO=real` (servidor) ou `npm run expirar -- --real` (comando manual; pare o servidor antes). Qualquer outro valor de `EXPIRACAO_MODO` faz o servidor **não iniciar**.
> **Nesta fase a exclusão real roda apenas nos testes automáticos, com dados fictícios locais em memória/pasta temporária.** Nunca a use sobre dados reais: excluir dados reais exige antes **TSK-0036, TSK-0037 e confirmação do fundador**.
> Para ver o que seria apagado hoje (sem apagar nada): `npm run expirar`. Variáveis: `EXPIRACAO_MODO`, `EXPIRACAO_INTERVALO_MIN` (1 a 1440), `EXPIRACAO_LOTE` (1 a 1000, padrão 50).
> **Trava técnica (TSK-0072):** o servidor valida essas variáveis **antes** de abrir o banco (valor inválido = erro, nada é criado). A exclusão real (`EXPIRACAO_MODO=real` ou `--real`) é **recusada** se o banco tiver qualquer estúdio que não seja fictício (marca `estudio.ficticio` da semente); não há variável para contornar. A trava será revista na TSK-0036/TSK-0037.
> **Arquivos órfãos:** se apagar o arquivo falhar depois de o banco já marcar o objeto como excluído, a exclusão é repetida 3 vezes e, se ainda falhar, a varredura `npm run expirar -- --orfaos` (simulação; com `--real`, apaga) encontra e relata o arquivo que sobrou. O temporizador do servidor também relata os órfãos a cada rodada.

## Textos honestos (G14)
O teste `test/varredura-t3.test.ts` varre todas as telas (painel, galeria da cliente, entrega, landing), as mensagens `wa.me`, as respostas da API v1 e os textos dos scripts: ele **falha** se algum texto prometer bloquear ou impedir print, captura ou gravação,
"proteção total" ou parecido. A frase **"o site não impede print nem foto da tela"** está no aviso inicial, na tela da galeria e no painel de proteção. Nenhum texto do site promete o bloqueio do aplicativo Android (que ainda não existe).
