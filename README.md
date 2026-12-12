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
