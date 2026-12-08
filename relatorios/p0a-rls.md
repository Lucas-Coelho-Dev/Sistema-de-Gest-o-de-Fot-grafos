# Prova P0-A: PGlite + RLS (F1-E1-02)

Data: 2026-12-07. Versao: PGlite 0.6.2 (PostgreSQL 19.0 em WASM), Node 26.

## Veredito: FUNCIONA

RLS ativada e forcada funciona no PGlite com papel sem privilegio. Plano B (decisao A6) nao e necessario.

## O que a prova faz (`provas/p0a-rls.ts`)
- Cria papel `app_rls` (NOSUPERUSER, NOBYPASSRLS), tabela `cliente` com `estudio_id`, `ENABLE` + `FORCE ROW LEVEL SECURITY` e politica `USING/WITH CHECK (estudio_id = current_setting('app.estudio_id', true))`.
- Cada transacao faz `SET LOCAL ROLE app_rls` e `set_config('app.estudio_id', X, true)`.

## Resultados (12/12 verificacoes; saida completa em `relatorios/p0a-rls-saida.txt`)
- Estudio A le 0 linhas de B (filtro explicito); sem filtro, A ve so as 2 proprias e B so a 1 propria.
- Sem estudio definido: 0 linhas.
- Inserir com estudio_id errado: recusado (`new row violates row-level security policy for table "cliente"`).
- Mover linha propria para outro estudio (UPDATE): recusado com o mesmo erro.
- UPDATE/DELETE em linhas de B por A: 0 linhas afetadas; B segue intacto.
- Controle: o superusuario da sessao ve as 3 linhas, logo o isolamento vem do papel + RLS, nao de acaso.

## Tempo de inicializacao (new PGlite() em memoria + waitReady)
3 execucoes isoladas: 3227 ms, 2468 ms, 2430 ms (maquina do fundador, Windows 10). Dentro do `npm test`, o teste todo levou ~3,5 s.

## Limitacoes / observacoes
- A conexao do PGlite e unica e a sessao inicial e superusuario; o isolamento depende de a camada de banco (F1-E1-05) SEMPRE abrir transacao com `SET LOCAL ROLE app_rls` + estudio. O meta-teste (F1-E1-06) deve garantir isso.
- Testado so em memoria; persistencia em disco nao foi avaliada nesta prova.
- Reexecutar: `node provas/p0a-rls.ts` (exit 0 = funciona); tambem coberto por `test/p0a-rls.test.ts`.
