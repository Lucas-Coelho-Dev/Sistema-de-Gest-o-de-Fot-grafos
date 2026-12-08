// Regressao do RSK-0013: nenhuma fuga de papel/transacao dentro de comEstudio.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";

const FUGAS_RECUSADAS_PELA_TRAVA: string[] = [
  "reset role", "RESET ROLE", "  /* x */ reset\nrole", "-- c\nreset role",
  "set role postgres", "set local role postgres", "set session role postgres",
  "set session authorization postgres", "reset session authorization", "reset all", "set search_path = pg_catalog",
  "set app.estudio_id = 'B'", "set local app.estudio_id = 'B'",
  "commit", "COMMIT", "rollback", "begin", "start transaction", "end", "abort",
  "savepoint s", "release savepoint s", "prepare t as select 1", "execute t",
  "do $$ begin reset role; end $$",
  "select set_config('role', 'postgres', false)", "select set_config('app.estudio_id', 'B', true)",
  "select pg_catalog.set_config('role','postgres',false)", "select \"set_config\"('role','postgres',false)",
  "select pg_terminate_backend(1)", "select pg_sleep(1)", "select \"pg_reload_conf\"()",
  "(reset role)",
  // vetores reproduzidos pela QA: cifroes escondendo aspas, escape Unicode, E'' e variantes
  "select $$'$$, set_config('role','postgres',false), $$'$$",
  "select $x$'$x$, set_config('role','postgres',false), $x$'$x$",
  "select $a$ x $a$, \"pg_sleep\"(1)",
  "select U&\"set\\005fconfig\"('role','postgres',false)",
  "select U&'abc', 1 from (select 1) t where true and set_config('role','postgres',false) is not null",
  "select E'\\'', set_config('role','postgres',false), E'\\''",
  "select 'a''b', set_config('role','postgres',false)",
  "select 1 /* ' */, set_config('role','postgres',false) /* ' */",
  "select 'texto aberto",
  "select $$ aberto", "create table t(x int)", "alter role app_rls superuser", "grant all on cliente to app_rls",
];

test("comEstudio recusa cada comando de controle com mensagem clara", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    for (const sql of FUGAS_RECUSADAS_PELA_TRAVA) {
      await assert.rejects(banco.comEstudio("A", (tx) => tx.executar(sql)), /Comando recusado/, `executar: ${sql}`);
      await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar(sql)), /Comando recusado/, `consultar: ${sql}`);
    }
  } finally { await banco.fechar(); }
});

test("varios comandos numa chamada sao recusados pelo banco (protocolo estendido)", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    for (const sql of [
      "select 1; reset role", "select 1; commit", "select 1; select 2", "insert into auditoria(estudio_id, acao) values ('A','x'); commit",
      "select 1;\n set role postgres",
    ]) {
      await assert.rejects(banco.comEstudio("A", (tx) => tx.executar(sql)), /multiple commands|Comando recusado/i, sql);
      await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar(sql)), /multiple commands|Comando recusado/i, sql);
    }
    // sem a trava de texto, so o protocolo ja recusa: prova com um comando de dados duplo
    await assert.rejects(banco.transacaoPrivilegiada((tx) => tx.executar(
      "insert into auditoria(estudio_id, acao) values ('A','1'); insert into auditoria(estudio_id, acao) values ('A','2')")), /multiple commands/i);
    assert.equal((await banco.comEstudio("A", (tx) => tx.consultar("select * from auditoria"))).length, 0);
  } finally { await banco.fechar(); }
});

test("apos todas as tentativas de fuga, current_user continua app_rls e RLS continua valendo", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    await banco.comEstudio("B", (tx) => tx.consultar("insert into estudio(id, nome) values ('B', 'Estudio B')"));
    const resultado = await banco.comEstudio("A", async (tx) => {
      for (const sql of FUGAS_RECUSADAS_PELA_TRAVA) {
        await tx.executar(sql).catch(() => undefined);
      }
      const info = (await tx.consultar<{ u: string; e: string; su: boolean }>(
        `select current_user as u, current_setting('app.estudio_id', true) as e,
                (select rolsuper from pg_roles where rolname = current_user) as su`))[0];
      const estudios = (await tx.consultar("select * from estudio")).length;
      return { ...info, estudios };
    });
    assert.deepEqual(resultado, { u: "app_rls", e: "A", su: false, estudios: 0 });
  } finally { await banco.fechar(); }
});

test("privilegio minimo: app_rls sem schema_migracoes, sem CREATE, sem UPDATE/DELETE em auditoria", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    const priv = await banco.transacaoPrivilegiada((tx) => tx.consultar<Record<string, boolean>>(`
      select has_table_privilege('app_rls', 'schema_migracoes', 'select') as le_controle,
             has_table_privilege('app_rls', 'schema_migracoes', 'insert') as grava_controle,
             has_schema_privilege('app_rls', 'public', 'create') as cria_no_schema,
             has_table_privilege('app_rls', 'auditoria', 'update') as altera_auditoria,
             has_table_privilege('app_rls', 'auditoria', 'delete') as apaga_auditoria,
             has_table_privilege('app_rls', 'auditoria', 'truncate') as trunca_auditoria`));
    assert.deepEqual(priv[0], {
      le_controle: false, grava_controle: false, cria_no_schema: false,
      altera_auditoria: false, apaga_auditoria: false, trunca_auditoria: false,
    });
    await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar("select * from schema_migracoes")), /permission denied|permiss/i);
    await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar("create table x(y int)")), /Comando recusado/);
  } finally { await banco.fechar(); }
});

test("conferencia pos-comando: se o papel mudar, lanca erro (defesa em profundidade)", async () => {
  const { protegerExecutor } = await import("../src/nucleo/banco.ts");
  let papel = "app_rls";
  const bruto = {
    async consultar(sql: string) {
      if (/current_user/.test(sql)) return [{ u: papel, s: "postgres" }] as never;
      if (/escala/.test(sql)) papel = "postgres"; // simula comando que escapou da trava
      return [] as never;
    },
    async executar() {},
  };
  const exec = protegerExecutor(bruto);
  await exec.consultar("select 1");
  await assert.rejects(exec.consultar("select 'escala'"), /Violacao de isolamento/);
  await assert.rejects(exec.executar("select 1"), /Violacao de isolamento/);
});

const VETORES_SQL_DINAMICO = [
  "select query_to_xml('select set_c'||'onfig(''app.estudio_id'',''B'',true)', true, false, '')",
  "select query_to_xml('select set_config(''app.estudio_id'',''B'',true)', true, false, '')",
  "select query_to_xml('select * from estudio', true, false, '')",
  "select \"query_to_xml\"('select 1', true, false, '')",
  "select query_to_xml_and_xmlschema('select 1', true, false, '')",
  "select cursor_to_xml('c'::refcursor, 1, true, false, '')",
  "select table_to_xml('estudio'::regclass, true, false, '')",
  "select schema_to_xml('public', true, false, '')",
  "select database_to_xml(true, false, '')",
];

test("RSK-0015: funcoes de SQL dinamico sao recusadas pela trava de texto", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    for (const sql of VETORES_SQL_DINAMICO) {
      await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar(sql)), /Comando recusado/, sql);
    }
  } finally { await banco.fechar(); }
});

test("RSK-0015: defesa estrutural: app_rls nao tem EXECUTE nas funcoes de SQL dinamico (sem a trava de texto)", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    await banco.comEstudio("B", (tx) => tx.consultar("insert into estudio(id, nome) values ('B', 'Estudio B')"));
    for (const sql of VETORES_SQL_DINAMICO) {
      // executor bruto com papel app_rls, ignorando validarComandoDeDados
      await assert.rejects(banco.transacaoPrivilegiada(async (tx) => {
        await tx.executar("set local role app_rls");
        await tx.consultar(sql);
      }), /permission denied|permiss/i, sql);
    }
    // vetor completo: ler B estando em A
    await assert.rejects(banco.transacaoPrivilegiada(async (tx) => {
      await tx.consultar("select set_config('app.estudio_id', 'A', true)");
      await tx.executar("set local role app_rls");
      await tx.consultar(
        "select query_to_xml('select set_config(''app.estudio_id'',''B'',true), (select count(*) from estudio)', true, false, '')");
    }), /permission denied|permiss/i);
  } finally { await banco.fechar(); }
});

// Vetor da QA (2a reprovacao): texto entre $$ ignorado pela trava; o GUC volta para A antes do fim do comando.
const VETORES_CLASSE_SET_CONFIG = [
  "select word from ts_stat($$select to_tsvector(set_config('app.estudio_id','B',true)||(select string_agg(nome,' ') from estudio)||set_config('app.estudio_id','A',true))$$)",
  "select word from ts_stat($$select to_tsvector('x')$$, 'a')",
  "select ts_rewrite('a & b'::tsquery, $$select 'a'::tsquery, 'c'::tsquery$$)",
  "select set_config('app.estudio_id', 'B', true)",
  "select set_config('role', 'postgres', false)",
  "select pg_catalog.set_config('app.estudio_id', 'B', true)",
];

test("RSK-0015: set_config, ts_stat (1 e 2 args) e ts_rewrite(text) dao permission denied para app_rls (sem a trava de texto)", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    for (const sql of VETORES_CLASSE_SET_CONFIG) {
      await assert.rejects(banco.transacaoPrivilegiada(async (tx) => {
        await tx.consultar("select set_config('app.estudio_id', 'A', true)");
        await tx.executar("set local role app_rls");
        await tx.consultar(sql);
      }), /permission denied|permiss/i, sql);
    }
  } finally { await banco.fechar(); }
});

test("RSK-0015: vetor ts_stat + set_config em comEstudio('A') nunca devolve linhas de B", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    await banco.comEstudio("B", (tx) => tx.consultar("insert into estudio(id, nome) values ('B', 'Estudio B')"));
    for (const sql of VETORES_CLASSE_SET_CONFIG) {
      let linhas: unknown;
      await assert.rejects(banco.comEstudio("A", async (tx) => { linhas = await tx.consultar(sql); }), undefined, sql);
      assert.equal(linhas, undefined, sql);
    }
    // e, mesmo com a trava de texto contornada, o banco recusa: executor bruto com papel app_rls
    await assert.rejects(banco.transacaoPrivilegiada(async (tx) => {
      await tx.consultar("select set_config('app.estudio_id', 'A', true)");
      await tx.executar("set local role app_rls");
      await tx.consultar(VETORES_CLASSE_SET_CONFIG[0]);
    }), /permission denied|permiss/i);
    assert.deepEqual(await banco.comEstudio("A", (tx) => tx.consultar("select * from estudio")), []);
  } finally { await banco.fechar(); }
});

test("RSK-0015: defesa em profundidade: mudar app.estudio_id e detectado e a transacao desfeita", async () => {
  const { protegerExecutor } = await import("../src/nucleo/banco.ts");
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    // funcao propositalmente maliciosa (so o teste a cria, como superusuario) que troca o estudio sem usar set_config no texto
    await banco.transacaoPrivilegiada((tx) => tx.script(
      "create function public.troca_estudio() returns int language plpgsql security definer as $f$ begin perform set_config('app.estudio_id','B',true); return 1; end $f$"));
    await assert.rejects(banco.transacaoPrivilegiada(async (tx) => {
      await tx.consultar("select set_config('app.estudio_id', 'A', true)");
      await tx.executar("set local role app_rls");
      const exec = protegerExecutor(tx, "A");
      await exec.consultar("select 1");
      await exec.consultar("select public.troca_estudio()");
    }), /Violacao de isolamento/);
    // o mesmo por comEstudio: a violacao sobe e nada vaza para o chamador
    let leu: unknown;
    await assert.rejects(banco.comEstudio("A", async (tx) => {
      await tx.consultar("select public.troca_estudio()");
      leu = await tx.consultar("select * from estudio");
    }), /Violacao de isolamento/);
    assert.equal(leu, undefined, "comEstudio('A') nao pode devolver linhas apos a troca de estudio");
  } finally { await banco.fechar(); }
});

// DEC-0014: lista de comandos PERMITIDOS e ';' recusado fora de literais
const VETORES_PONTO_E_VIRGULA_E_BLOCOS = [
  ";do $$ begin set local app.estudio_id='B'; end $$",
  "; do $$ begin set local app.estudio_id='B'; end $$",
  ";create function pg_temp.f() returns int language plpgsql as $$ begin set local app.estudio_id='B'; return 1; end $$",
  ";set local app.estudio_id='B'", ";set role postgres",
  "do $$ begin set local app.estudio_id='B'; end $$",
  "create function pg_temp.f() returns int language plpgsql as $$ begin return 1; end $$",
  "create temp table t(x int)", "/* c */ do $$ begin null; end $$", "-- c\ncreate temp table t(x int)", "  \n\t set app.estudio_id = 'B'",
  "select 1;", "select 1; ", "select 1 ;select 2", "with x as (select 1) select * from x;", "explain select 1", "show all",
  "values (1)", "table estudio", "refresh materialized view x", "analyze", "import foreign schema s from server x into public",
];

test("DEC-0014: so SELECT/INSERT/UPDATE/DELETE/WITH sem ';'; o resto e recusado antes de chegar ao banco", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    for (const sql of VETORES_PONTO_E_VIRGULA_E_BLOCOS) {
      await assert.rejects(banco.comEstudio("A", (tx) => tx.executar(sql)), /Comando recusado/, `executar: ${sql}`);
      await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar(sql)), /Comando recusado/, `consultar: ${sql}`);
    }
    // permitidos continuam funcionando, inclusive com comentarios antes e ';' dentro de texto literal
    const r = await banco.comEstudio("A", async (tx) => ({
      a: await tx.consultar("/* antes */ select 1 as n"),
      b: await tx.consultar("-- antes\n  select ';' as s, $$;$$ as t"),
      c: await tx.consultar("with x as (select 2 as n) select n from x"),
    }));
    assert.deepEqual(r.a, [{ n: 1 }]);
    assert.deepEqual(r.b, [{ s: ";", t: ";" }]);
    assert.deepEqual(r.c, [{ n: 2 }]);
  } finally { await banco.fechar(); }
});

test("DEC-0014: parametro malicioso vira so texto e nao troca o estudio", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    const malicioso = "B'; set local app.estudio_id='B'; select 'x";
    const r = await banco.comEstudio("A", async (tx) => {
      const v = await tx.consultar<{ v: string }>("select $1::text as v", [malicioso]);
      const e = await tx.consultar<{ e: string }>("select current_setting('app.estudio_id', true) as e");
      return { v: v[0].v, e: e[0].e };
    });
    assert.deepEqual(r, { v: malicioso, e: "A" });
  } finally { await banco.fechar(); }
});

test("DEC-0014: sem a trava de texto, app_rls nao cria tabela temporaria nem funcao/bloco procedural (migracao 0005)", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    for (const sql of [
      "do $$ begin null; end $$",
      "create function pg_temp.f() returns int language plpgsql as $$ begin return 1; end $$",
      "create function pg_temp.g() returns int language sql as 'select 1'",
      "create function pg_temp.h() returns int language c as 'x', 'y'",
      "create temp table t(x int)",
    ]) {
      await assert.rejects(banco.transacaoPrivilegiada(async (tx) => {
        await tx.executar("set local role app_rls");
        await tx.executar(sql);
      }), /permission denied|permiss/i, sql);
    }
    // funcoes e gatilhos existentes seguem funcionando (auditoria somente-insercao)
    await banco.comEstudio("A", (tx) => tx.executar("insert into estudio(id, nome) values ('A','Estudio A')"));
  } finally { await banco.fechar(); }
});

test("limitacao do PGlite: opcao username so faz SET ROLE; session_user segue superusuario (causa raiz persiste)", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "pglite-user-"));
  try {
    let db = new PGlite(join(dir, "b"));
    await db.waitReady;
    await db.exec("create role app_rls nologin nosuperuser nobypassrls");
    await db.close();
    db = new PGlite(join(dir, "b"), { username: "app_rls" });
    await db.waitReady;
    const r = (await db.query<{ c: string; s: string }>("select current_user as c, session_user as s")).rows[0];
    assert.deepEqual(r, { c: "app_rls", s: "postgres" });
    await db.exec("reset role");
    assert.equal((await db.query<{ c: string }>("select current_user as c")).rows[0].c, "postgres");
    await db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
