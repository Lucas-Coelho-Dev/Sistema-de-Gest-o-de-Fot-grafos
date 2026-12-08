# Revisão final da E1 — QA e segurança (TSK-0033)

Executora: qa-security, 07/12/2026. Relatório transcrito pelo CEO para o arquivo porque a sessão da QA
não tem a ferramenta submit_deliverable (lacuna da plataforma registrada na memória da empresa).
Recomendação da QA: **APROVAR a E1.**

## Verificações
- `npm test`: 182/182 passaram, 0 falhas (232 s).
- Correção do Referrer-Policy (`src/web/seguranca.ts`): `same-origin`, não envia Referer para outros sites.
- `origemConfere`: compara com 127.0.0.1/localhost e a porta; recusa `Origin: null` e outros hosts;
  teste novo `test/web-referrer-policy.test.ts` cobre; todas as rotas POST usam a checagem.
- `src/web/provas.ts` continua com `no-referrer`: página estática sem formulário, não afeta POST
  (baixa; alinhar por consistência).
- Sessão, CSRF e XSS: cookie HttpOnly e SameSite=Strict; CSP sem inline; form-action self;
  frame-ancestors none; hrefSeguro. Força bruta: bloqueio após 5 erros por 15 min.
- Contraste (script): texto 14,1; secundário 7,3; botão principal 7,4; foco 6,3; erro 5,7;
  borda de campo 4,19 (mínimo 3). Todos AA.
- Teclado e 360 px (leitura do CSS): foco visível de 3 px, link de pular navegação, alvos de 44 a 56 px.
- Checklist T1–T8 de `relatorios/e1.md`: conferido; T1, T2 e T4 parciais/manuais, como declarado.
- Isolamento: bateria TSK-0031 passou dentro do npm test.
- Roteiro de aceite: executado pelo fundador como testador substituto (DEC-0011, A5); resultado
  **aprovado** (DEC-0016). Tempos cronometrados: sem registro.

## Pendências
- CEO: capturas de 360 px da agenda e teste de fumaça em navegador real (o login no navegador real
  foi confirmado pelo fundador no aceite).
- Fase 2 (sem reabrir): TSK-0036 (isolamento no Neon) e TSK-0037 (endurecimento do login).
