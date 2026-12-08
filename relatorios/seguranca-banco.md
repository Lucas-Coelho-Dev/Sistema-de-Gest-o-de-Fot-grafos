# Segurança do banco: isolamento entre estúdios (TSK-0017, risco RSK-0013)

## Limitação conhecida (Fase 1, PGlite)
A sessão do PGlite é do superusuário. Dentro de `comEstudio` o código roda com `SET LOCAL ROLE app_rls`, mas um
superusuário que executasse `RESET ROLE`, `SET ROLE postgres` ou `SET SESSION AUTHORIZATION` voltaria a ter
privilégio total e ignoraria a RLS. Também um `executar()` com vários comandos poderia incluir `COMMIT`, encerrando
a transação e o papel restrito.

## Proteções implementadas
1. **Um comando por chamada.** A interface de dados (`ExecutorSql`) usa o protocolo estendido do PGlite
   (`query` com parâmetros), que o PostgreSQL recusa quando há mais de um comando ("cannot insert multiple
   commands into a prepared statement"). Scripts com vários comandos existem só em `ExecutorPrivilegiado.script`,
   usado apenas pelas migrações e nunca entregue ao código de dados.
2. **Trava de comandos de controle** (`validarComandoDeDados`, `src/nucleo/banco.ts`), executada antes de enviar ao
   banco, com mensagem clara ("Comando recusado: ..."). Recusa: SET/RESET (inclui ROLE, SESSION AUTHORIZATION, ALL,
   parâmetros), COMMIT, ROLLBACK, BEGIN/START, END/ABORT, SAVEPOINT/RELEASE, PREPARE/EXECUTE, DO, CREATE/ALTER/DROP,
   GRANT/REVOKE, TRUNCATE, COPY e afins, `set_config` e funções `pg_*(...)`. Comentários e textos entre aspas são
   ignorados na análise (não escondem nem disparam falsos positivos). O executor bruto (usado só por
   `prepararSessaoDoEstudio`) nunca chega ao código de dados.
3. **Privilégio mínimo de `app_rls`** (migração 0002): sem acesso a `schema_migracoes`, sem CREATE no schema,
   sem UPDATE/DELETE/TRUNCATE em `auditoria`.
4. **Auditoria somente inserção:** `app_rls` só tem SELECT/INSERT, e gatilhos recusam UPDATE/DELETE/TRUNCATE
   até para o dono do banco.
5. **Meta-teste do esquema** (`auditarEsquema`): falha se uma tabela do schema `public` não tiver `estudio_id`
   NOT NULL, RLS habilitada, RLS forçada e ao menos uma política. Exceções explícitas: `estudio` (raiz) e
   `schema_migracoes` (controle). Testado com tabelas erradas propositais.

## CAUSA RAIZ PERSISTE na Fase 1 (decisão A6 do fundador)
O risco não era "teórico": era trivial de explorar. A QA reproduziu duas fugas que deixavam `current_user = postgres`
e liberavam `schema_migracoes`: (1) `select $$'$$, set_config('role','postgres',false), $$'$$` (a lista de bloqueio
não entendia texto entre cifrões) e (2) `select U&"set\005fconfig"(...)` (identificador com escape Unicode).
Ambas foram corrigidas na trava, mas uma lista de bloqueio por texto nunca será suficiente.

**Solução de raiz investigada e inviável no PGlite 0.6.2.** O construtor aceita `username`, mas o código
(`dist/chunk-BZXAP3ON.js`) só faz `SET ROLE <username>` depois de iniciar a instância; `session_user` continua
`postgres` (superusuário) e `RESET ROLE` volta a ele. Isto está provado por teste
(`limitacao do PGlite: opcao username...`). Não há como servir dados no PGlite com sessão não superusuária.
Plano B (PostgreSQL portátil) não foi aplicado, por decisão A6.

**Camadas extras mantidas (nenhuma é a causa raiz):**
- Trava por texto, agora com leitura de `$$`/`$tag$`, `E'...'` com escape, comentários, e recusa de `U&`; texto
  entre aspas/cifrões não terminado é recusado (falha fechada).
- Conferência após cada comando (`protegerExecutor`): `current_user` deve continuar `app_rls` e `session_user` não
  pode mudar; se mudar, lança erro e o adaptador desfaz a transação (`db.transaction` com rollback). Limite: um único
  comando que eleve o papel já foi executado antes da conferência (o efeito de papel de `set_config` só vale para
  comandos seguintes, mas a conferência é detecção e não prevenção).
- Privilégio mínimo de `app_rls` e RLS forçada.

**Conclusão:** na Fase 1 (PGlite), a garantia de isolamento depende de a aplicação usar só `comEstudio` e dessas
camadas extras; não há barreira do próprio banco contra um comando SQL malicioso. Código que monte SQL a partir de
entrada do usuário é proibido (use sempre parâmetros).

## Vetor RSK-0015: SQL dinâmico dentro de funções nativas (TSK-0035)
**Vetor (QA):** `query_to_xml`, `query_to_xml_and_xmlschema`, `cursor_to_xml` e afins executam SQL recebido como
texto. A lista de bloqueio não enxerga o texto montado (`'select set_c'||'onfig(...)'`). Com
`set_config('app.estudio_id','B',true)` dentro delas, `comEstudio('A')` passava a ler dados de B **sem trocar de
papel**, então a conferência de `current_user`/`session_user` não detectava. Trocar `app.estudio_id` não exige
superusuário: **o Neon não elimina este vetor**.

**Defesas (três camadas, todas testadas em `test/banco-seguranca.test.ts`):**
1. **Estrutural (a preferida):** migração `0003_revoga_sql_dinamico.sql` revoga EXECUTE de PUBLIC e de `app_rls` em
   todas as funções `query|cursor|table|schema|database_to_xml*` do `pg_catalog`. Funciona no PGlite: o teste roda com
   o papel `app_rls` e a trava de texto desligada e recebe "permission denied". Sem alterar migrações já aplicadas.
2. **Trava de texto:** `validarComandoDeDados` também recusa essas funções (e `dblink`, `xpath_table`).
3. **Conferência pós-comando de `app.estudio_id`:** `protegerExecutor(bruto, estudioId)` lê `current_setting('app.estudio_id', true)`
   após cada comando; se for diferente do estúdio da transação, lança "Violacao de isolamento" e a transação é
   desfeita. Provado com uma função maliciosa criada só pelo teste (sem `set_config` no texto do comando).
Limite: a conferência é detecção após o comando; a prevenção é a revogação (1). Funções de SQL dinâmico de
extensões futuras precisam ser revogadas do mesmo modo ao instalar a extensão.

**Reteste no Neon (TSK-0036):** deve incluir este vetor (`query_to_xml` com `set_config('app.estudio_id',...)`),
pois o usuário sem superusuário não o impede; a migração 0003 e a conferência de `app.estudio_id` devem estar ativas.

## Correção da CLASSE (2ª reprovação da QA, migração 0004)
**Vetor novo:** `select word from ts_stat($$select to_tsvector(set_config('app.estudio_id','B',true)||(select string_agg(nome,' ') from estudio)||set_config('app.estudio_id','A',true))$$)`.
O texto entre `$$` é ignorado pela trava, o GUC volta para A antes do fim do comando (a conferência pós-comando não
vê) e `ts_stat(text)`, `ts_stat(text,text)`, `ts_rewrite(tsquery,text)` e `set_config` eram executáveis por `app_rls`.
**Causa da classe:** `app_rls` podia (a) executar SQL em texto por funções nativas e (b) alterar `app.estudio_id`.
**Correção:** (b) é cortada na raiz: migração `0004_revoga_set_config_e_spi.sql` revoga EXECUTE de PUBLIC/`app_rls` em
`set_config` (todas as assinaturas); `prepararSessaoDoEstudio` agora define o estúdio ANTES de `SET LOCAL ROLE app_rls`
(ainda como superusuário). Assim `app_rls` não consegue mudar o estúdio pela função `set_config` nem pelas funções revogadas. Observação (revisão QA, DEC-0014): o PostgreSQL ainda permite a qualquer papel o comando `SET`/`SET LOCAL` de configuração customizada; contra isso as barreiras são a lista de comandos permitidos, a recusa de `;` e o teste estático de SQL literal, não o banco. (a) é cortada por
revogação em `ts_stat` (todas), `ts_rewrite` (inclui a de `text`) e `*_to_xml*`.
**Auditoria sistemática do catálogo** (`test/banco-auditoria-catalogo.test.ts`, roda a cada `npm test`). Método:
```sql
select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'pg_catalog' and has_function_privilege('app_rls', p.oid, 'execute')
  and (p.prosrc ~ '(query_to_xml|cursor_to_xml|table_to_xml|schema_to_xml|database_to_xml|ts_stat|tsquery_rewrite_query|set_config)'
       or p.proname ~ '(_to_xml|^ts_stat$|^ts_rewrite$|^set_config$|^dblink)')
```
Antes das revogações (medido com só as migrações 0001 e 0002): 19 funções executáveis: 15 `*_to_xml*`
(cursor/database/query/schema/table, com `_and_xmlschema` e `xmlschema`), `set_config(text,text,boolean)`,
`ts_rewrite(tsquery,text)`, `ts_rewrite(tsquery,tsquery,tsquery)`, `ts_stat(text)`, `ts_stat(text,text)`. Depois da
0004: 0 (o teste exige lista vazia e há meta-teste de que a consulta acha as 19 antes da revogação).
**Não coberto (honesto):** o método identifica SPI por nome/símbolo C conhecidos (lista de risco conhecida). Restam
cerca de 535 funções internas/C do `pg_catalog` com argumento `text`/`cstring` executáveis (formatação, conversão,
`to_tsvector` etc.); não foram revisadas uma a uma e funções de extensões futuras também não. Não existe garantia de
catálogo contra uma função SPI que não conheçamos.
**Barreira final da Fase 1:** todo SQL é literal no código (teste estático): um ataque exigiria código malicioso
escrito no próprio sistema. As camadas do banco (revogações, trava, conferências, RLS forçada) reduzem, mas não
substituem, essa regra.
**Para a TSK-0036 (Neon):** verificar se é possível revogar EXECUTE de `set_config` de PUBLIC/`app_rls` (o dono do
banco no Neon não é superusuário, mas `pg_catalog.set_config` pertence ao bootstrap; pode exigir privilégio que o dono
não tem). Se não for possível, alternativas: (1) política RLS que não dependa de GUC alterável (ex.: `current_user`
distinto por estúdio via papéis/`SET ROLE`), (2) conexão por estúdio com parâmetro de conexão fixo, (3) manter só a
conferência de `app.estudio_id` + teste estático. Reexecutar todos os vetores desta seção e da anterior.

## Modelo de ameaça e endurecimento final (DEC-0014, migração 0005)
**Modelo de ameaça:** a RLS protege contra bugs e **parâmetros** maliciosos, não contra SQL arbitrário escrito no
código. Contra SQL arbitrário valem o teste estático (todo SQL é literal) e a revisão de código; um ataque exigiria
código malicioso dentro do próprio sistema.
**Contorno por `;` (QA, 3ª reprovação):** `;do $$ begin set local app.estudio_id='B'; ... end $$` e
`;create function pg_temp.f() ...` passavam pela lista de bloqueio porque o primeiro token era vazio; DO/CREATE e blocos
plpgsql rodavam e liam dados de B.
**Fato:** no PostgreSQL, `app_rls` PODE fazer `SET`/`SET LOCAL`/`RESET app.estudio_id` (parâmetro de usuário, não há
como revogar) e, na sessão superusuária do PGlite, até `SET ROLE postgres`. Logo a trava de texto e o teste estático
são as barreiras contra SQL arbitrário; as revogações só cobrem funções.
**Endurecimento implementado:**
1. A trava passou a **lista de permitidos**: o primeiro token deve ser SELECT, INSERT, UPDATE, DELETE ou WITH (comentários
   e espaços ignorados); qualquer outra coisa é recusada ("Comando recusado"). Também é recusado `;` fora de literais
   (inclusive o final) e, portanto, qualquer texto depois do comando. A lista antiga de bloqueio continua como camada extra.
2. Migração `0005_revoga_temp_e_linguagens.sql`: revoga TEMPORARY no banco e USAGE nas linguagens confiáveis (`plpgsql`,
   `sql`) de PUBLIC e `app_rls`. Sem isso o papel não cria tabela temporária, função em `pg_temp` nem bloco `DO`. Funções e
   gatilhos já existentes continuam funcionando (testado). **Não permitido pelo PostgreSQL/PGlite:** REVOKE em
   linguagens não confiáveis (`c`, `internal`); elas já são só de superusuário, mas `app_rls` ainda poderia chamar
   funções internas existentes (ver "Não coberto" acima).
3. Testes (`test/banco-seguranca.test.ts`): `;do...`, `;create...`, `;set...`, `do $$...$$`, `create function pg_temp...`,
   comentários antes do comando, `;` final; permitidos com `;` dentro de texto; parâmetro malicioso
   (`B'; set local app.estudio_id='B'...` como `$1`) vira só texto e o estúdio continua A; sem a trava de texto, o banco
   dá "permission denied" para DO, `create function` (plpgsql/sql/c) e tabela temporária.
**Alternativa para avaliar na Fase 2:** papel por estúdio (um papel de banco por estúdio, políticas RLS por `current_user`
em vez de GUC alterável), o que tira de `app_rls` a possibilidade de trocar de estúdio com `SET`. Custo: gestão de papéis
e conexões; avaliar na TSK-0036 junto com a pergunta sobre `set_config`.

## Regra do teste estático: SQL só literal, valores só como parâmetros (TSK-0035, DEC-0013)
`test/banco-sql-estatico.test.ts` varre `app/src` e reprova toda chamada `.executar(...)`/`.consultar(...)` cujo
primeiro argumento não seja texto literal fixo: template com `${...}`, concatenação (`+`), variável ou expressão.
Valores entram só por `$1, $2...`. Exceção rara e visível em revisão: comentário `sql-dinamico-permitido: motivo` na
mesma linha ou na anterior (hoje só o próprio `protegerExecutor`, que valida antes). Meta-teste: o arquivo proposital
`test/fixtures/sql-concatenado.exemplo.txt` deve gerar 5 violações. `script()` (privilegiado, só migrações) não é varrido.
Limite: análise textual, não entende fluxo; não substitui revisão nem a revogação acima.

## Login antes de saber o estúdio (TSK-0020, migração 0006)

Problema: a RLS impede ler `usuario`/`sessao` sem estúdio, mas o login só tem o e-mail (e a sessão só tem o token).
A RLS **não foi desligada**. Caminho mínimo e auditável:

- `login_buscar(p_email)`: `SECURITY DEFINER`, `search_path = pg_catalog, public`, tabelas qualificadas (`public.usuario`), `limit 1`.
  Devolve só `usuario_id, estudio_id, senha_hash, ativo, tentativas_falhas, bloqueado_ate` (sem nome nem e-mail).
- `sessao_localizar(p_id)`: idem; recebe o **resumo** SHA-256 do token e devolve só `usuario_id, estudio_id`.
- `REVOKE ALL ... FROM PUBLIC`; `EXECUTE` só para `app_rls`. Teste confere `prosecdef`, `proconfig` e privilégios no catálogo.
- A aplicação chama as funções em `banco.semEstudio(...)`: mesma transação `app_rls`, mas com `app.estudio_id = ''`
  (a RLS não mostra nenhuma linha; teste prova `select id from usuario` vazio). Depois do estúdio conhecido, tudo segue por `comEstudio`.
- SQL das funções chamado com literal fixo e parâmetros (passa pelo teste estático e pela lista de permitidos: `SELECT` chamando função).
- Enumeração: a mensagem e a página são idênticas para e-mail inexistente, senha errada e conta bloqueada; o e-mail inexistente
  gasta uma derivação de senha de mesmo custo (hash falso) para manter tempo semelhante (teste de razão de tempo 0,5 a 2).
- Limitações: (1) tentativa com e-mail inexistente não gera linha de auditoria (a auditoria exige estúdio) nem contador;
  limitação por IP/global fica para a Fase 2. (2) Na Fase 2 (Neon) a função precisa pertencer a um papel com BYPASSRLS dedicado
  (as tabelas têm FORCE RLS; só o superusuário do PGlite as ignora): incluir no reteste da TSK-0036.
  (3) O protótipo `login-bloqueado.html` mostra tela própria; foi trocado pela mensagem única acima (a tela própria revelaria que a conta existe).

### Senha, sessão e origem
- Senha: PBKDF2-HMAC-SHA256 (WebCrypto), sal aleatório de 16 bytes por senha, 256 bits de saída, formato
  `pbkdf2-sha256$iterações$sal$hash`; as iterações ficam no próprio hash (permite aumentar depois). Padrão **600.000**
  (mínimo OWASP para PBKDF2-HMAC-SHA256: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
  Fonte conhecida do desenvolvedor, **não reconsultada nesta sessão (sem acesso à rede)**: conferir data/valor antes do piloto real.
  Comparação em tempo constante. RSK-0011: 600.000 pode estourar 10 ms de CPU no Workers Free; configurável.
- Sessão: token de 256 bits (`crypto.getRandomValues`); o banco guarda só o SHA-256 (`sessao.id`). Cookie `sessao`
  `HttpOnly; SameSite=Strict; Path=/` (sem `Secure` em http://127.0.0.1; `cookieSeguro: true` na Fase 2 com https).
  Expiração deslizante por inatividade (padrão 30 min) com teto absoluto (12 h); logout apaga a linha no banco.
- Bloqueio: 5 erros seguidos (padrão) bloqueiam por 15 min (configuráveis); auditoria: `login_falha`, `login_bloqueado`,
  `login_recusado_bloqueio`, `login_ok`, `logout`, `sessao_expirada` (sem senha nos detalhes).
- Origem: todo POST exige `Origin` (ou, sem ele, `Referer`) igual a `http://127.0.0.1:porta` ou `http://localhost:porta`; senão 403.
  Não há token anti-CSRF separado: `SameSite=Strict` + checagem de origem; reavaliar com a QA (TSK-0033).

## Fase 2 (Neon)
Na Fase 2 o Neon conecta com usuário **sem superusuário** (e sem poder assumir papel de superusuário), o que
elimina a causa raiz: não haverá "voltar a superusuário". A trava e o privilégio mínimo permanecem como camadas
extras. O adaptador Neon deve implementar `ExecutorSql` com um comando por chamada e usar `protegerExecutor`.

## Pendência de projeto
`usuario.email` é único globalmente (login ainda sem informar o estúdio); a busca de usuário por e-mail antes de
conhecer o estúdio precisará de desenho próprio na TSK de login (sob RLS ela não enxerga outros estúdios).
