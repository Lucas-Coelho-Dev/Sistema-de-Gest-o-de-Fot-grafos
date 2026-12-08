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
