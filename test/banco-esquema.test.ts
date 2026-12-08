import { test } from "node:test";
import assert from "node:assert/strict";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { auditarEsquema } from "../src/nucleo/banco-esquema.ts";

async function bancoMigrado() {
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  return banco;
}
const criar = (banco: BancoPGlite, sql: string) => banco.transacaoPrivilegiada((tx) => tx.script(sql));

test("esquema real: meta-teste nao encontra problemas", async () => {
  const banco = await bancoMigrado();
  try { assert.deepEqual(await auditarEsquema(banco), []); } finally { await banco.fechar(); }
});

test("meta-teste FALHA para tabela errada proposital: sem estudio_id", async () => {
  const banco = await bancoMigrado();
  try {
    await criar(banco, `create table errada1 (id int primary key, x text);
      alter table errada1 enable row level security; alter table errada1 force row level security;
      create policy p on errada1 using (true);`);
    assert.deepEqual(await auditarEsquema(banco), ["errada1: sem coluna estudio_id"]);
  } finally { await banco.fechar(); }
});

test("meta-teste FALHA para tabela errada proposital: RLS sem FORCE / sem RLS / sem politica / estudio_id nulo", async () => {
  const banco = await bancoMigrado();
  try {
    await criar(banco, `
      create table errada2 (id int primary key, estudio_id text not null);
      alter table errada2 enable row level security; create policy p on errada2 using (true);
      create table errada3 (id int primary key, estudio_id text not null);
      create table errada4 (id int primary key, estudio_id text not null);
      alter table errada4 enable row level security; alter table errada4 force row level security;
      create table errada5 (id int primary key, estudio_id text);
      alter table errada5 enable row level security; alter table errada5 force row level security;
      create policy p on errada5 using (true);`);
    const p = await auditarEsquema(banco);
    assert.deepEqual(p, [
      "errada2: RLS nao forcada (FORCE ROW LEVEL SECURITY)",
      "errada3: RLS nao habilitada",
      "errada3: RLS nao forcada (FORCE ROW LEVEL SECURITY)",
      "errada3: sem nenhuma politica RLS",
      "errada4: sem nenhuma politica RLS",
      "errada5: estudio_id deve ser NOT NULL",
    ]);
  } finally { await banco.fechar(); }
});

test("auditoria: so insercao; banco recusa UPDATE e DELETE (app_rls e ate o dono)", async () => {
  const banco = await bancoMigrado();
  try {
    await banco.comEstudio("A", (tx) => tx.consultar("insert into auditoria(estudio_id, acao) values ($1, $2)", ["A", "login"]));
    await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar("update auditoria set acao = 'x'")), /permission denied|permiss/i);
    await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar("delete from auditoria")), /permission denied|permiss/i);
    await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar("insert into auditoria(estudio_id, acao) values ($1, $2)", ["B", "x"])), /row-level security/);
    // gatilho: recusa ate no acesso privilegiado (dono)
    await assert.rejects(banco.transacaoPrivilegiada((tx) => tx.consultar("update auditoria set acao = 'x'")), /somente insercao/);
    await assert.rejects(banco.transacaoPrivilegiada((tx) => tx.consultar("delete from auditoria")), /somente insercao/);
    await assert.rejects(banco.transacaoPrivilegiada((tx) => tx.script("truncate auditoria")), /somente insercao/);
    assert.equal((await banco.comEstudio("A", (tx) => tx.consultar("select * from auditoria"))).length, 1);
    assert.equal((await banco.comEstudio("B", (tx) => tx.consultar("select * from auditoria"))).length, 0);
  } finally { await banco.fechar(); }
});

test("isolamento entre estudios em usuario e sessao; sessao nao cruza estudios", async () => {
  const banco = await bancoMigrado();
  try {
    for (const e of ["A", "B"]) {
      await banco.comEstudio(e, async (tx) => {
        await tx.consultar("insert into estudio(id, nome) values ($1, $2)", [e, `Estudio ${e}`]);
        await tx.consultar("insert into usuario(id, estudio_id, email, nome, senha_hash) values ($1,$2,$3,'N','h')", [`u${e}`, e, `${e}@x.com`]);
      });
    }
    await banco.comEstudio("A", async (tx) => {
      assert.equal((await tx.consultar("select * from usuario")).length, 1);
      assert.equal((await tx.consultar("select * from estudio")).length, 1);
    });
    // sessao de A apontando para usuario de B: recusada pela chave composta
    await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar(
      "insert into sessao(id, estudio_id, usuario_id, expira_em) values ('s', 'A', 'uB', now())")), /foreign key|violates/i);
    // e-mail repetido entre estudios e recusado
    await assert.rejects(banco.comEstudio("A", (tx) => tx.consultar(
      "insert into usuario(estudio_id, email, nome, senha_hash) values ('A','A@X.com','N','h')")), /unique|duplicate/i);
  } finally { await banco.fechar(); }
});
