// G01 (TSK-0053, QA item 4): meta-teste de esquema estendido ao papel app_cliente.
// Tabela com galeria_id exige politica para app_cliente, e TODA politica permissiva que valha para app_cliente
// (inclusive a sem "TO", que vale para PUBLIC) exige estudio_id E galeria_id. Cada regra tem caso negativo proposital.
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

const TABELA_G = "create table errada_g (id int primary key, estudio_id text not null, galeria_id text not null);";
const BASE_G = `
  alter table errada_g enable row level security; alter table errada_g force row level security;
  create policy p_rls on errada_g to app_rls using (estudio_id = current_setting('app.estudio_id', true));`;
const CLI_OK = "using (estudio_id = current_setting('app.estudio_id', true) and galeria_id = current_setting('app.galeria_id', true))";

test("meta-teste de galeria: tabelas reais (galeria, foto, objeto, link, sessao, favorito, selecao, acesso) estao conformes", async () => {
  const banco = await bancoMigrado();
  try {
    const tabelas = await banco.transacaoPrivilegiada((tx) => tx.consultar<{ t: string }>(
      "select c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'galeria_id' where c.relkind = 'r' order by 1"));
    assert.deepEqual(tabelas.map((x) => x.t), ["acesso_galeria", "favorito", "foto", "galeria_link", "objeto", "selecao_envio", "sessao_cliente"]);
    assert.deepEqual(await auditarEsquema(banco), []);
  } finally { await banco.fechar(); }
});

test("meta-teste de galeria FALHA para tabela errada proposital: galeria_id sem politica para app_cliente", async () => {
  const banco = await bancoMigrado();
  try {
    await criar(banco, `${TABELA_G} ${BASE_G}`);
    assert.deepEqual(await auditarEsquema(banco), ["errada_g: tabela de galeria sem politica para app_cliente"]);
  } finally { await banco.fechar(); }
});

test("meta-teste de galeria FALHA: politica de app_cliente que exige so o estudio ou so a galeria", async () => {
  const banco = await bancoMigrado();
  try {
    await criar(banco, `${TABELA_G} ${BASE_G}
      create policy p_cli on errada_g for select to app_cliente using (estudio_id = current_setting('app.estudio_id', true));`);
    assert.deepEqual(await auditarEsquema(banco), ["errada_g: politica p_cli (vale para app_cliente) nao exige app.estudio_id E app.galeria_id"]);
    await criar(banco, `drop policy p_cli on errada_g;
      create policy p_cli2 on errada_g for select to app_cliente using (galeria_id = current_setting('app.galeria_id', true));`);
    assert.deepEqual(await auditarEsquema(banco), ["errada_g: politica p_cli2 (vale para app_cliente) nao exige app.estudio_id E app.galeria_id"]);
  } finally { await banco.fechar(); }
});

test("meta-teste de galeria FALHA: politica SEM 'TO' (vale para PUBLIC, logo para app_cliente) so com estudio liberaria a galeria do vizinho", async () => {
  const banco = await bancoMigrado();
  try {
    await criar(banco, `${TABELA_G} ${BASE_G}
      create policy p_ok on errada_g for select to app_cliente ${CLI_OK};
      create policy p_publica on errada_g using (estudio_id = current_setting('app.estudio_id', true));`);
    assert.deepEqual(await auditarEsquema(banco), ["errada_g: politica p_publica (vale para app_cliente) nao exige app.estudio_id E app.galeria_id"]);
  } finally { await banco.fechar(); }
});

test("meta-teste de galeria PASSA para tabela correta proposital (controle positivo); so politica restritiva nao conta como acesso", async () => {
  const banco = await bancoMigrado();
  try {
    await criar(banco, `${TABELA_G} ${BASE_G}
      create policy p_cli on errada_g for select to app_cliente ${CLI_OK};
      create policy p_ins on errada_g for insert to app_cliente with check (estudio_id = current_setting('app.estudio_id', true) and galeria_id = current_setting('app.galeria_id', true));
      create policy p_restr on errada_g as restrictive to app_cliente using (true);`);
    assert.deepEqual(await auditarEsquema(banco), []);
    await criar(banco, `create table errada_h (id int primary key, estudio_id text not null, galeria_id text not null);
      alter table errada_h enable row level security; alter table errada_h force row level security;
      create policy r on errada_h as restrictive to app_cliente using (true);`);
    assert.deepEqual(await auditarEsquema(banco), ["errada_h: tabela de galeria sem politica para app_cliente"]);
  } finally { await banco.fechar(); }
});

test("meta-teste de galeria: a propria tabela 'galeria' (sem coluna galeria_id) tambem exige politica de app_cliente com os dois GUCs", async () => {
  const banco = await bancoMigrado();
  try {
    await criar(banco, `drop policy galeria_cliente_leitura on galeria;
      create policy galeria_cliente_leitura on galeria for select to app_cliente using (estudio_id = current_setting('app.estudio_id', true));`);
    assert.deepEqual(await auditarEsquema(banco), ["galeria: politica galeria_cliente_leitura (vale para app_cliente) nao exige app.estudio_id E app.galeria_id"]);
    await criar(banco, "drop policy galeria_cliente_leitura on galeria;");
    assert.deepEqual(await auditarEsquema(banco), ["galeria: tabela de galeria sem politica para app_cliente"]);
  } finally { await banco.fechar(); }
});
