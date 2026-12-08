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

## Licenças de terceiros
As fontes Instrument Sans e Instrument Serif (SIL OFL 1.1) e os ícones Phosphor (MIT) ficam em `src/web/assets/`,
cada um com sua licença.
