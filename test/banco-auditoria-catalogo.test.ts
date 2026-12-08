// Auditoria sistematica do catalogo (RSK-0015/TSK-0035): lista funcoes executaveis por app_rls que executam SQL
// dinamico (SPI) ou alteram configuracao. O teste falha se alguma sobrar executavel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";

/** Consulta de auditoria (a mesma documentada em relatorios/seguranca-banco.md). */
export const CONSULTA_AUDITORIA = `
  select p.oid::regprocedure::text as funcao, p.prosrc as simbolo
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'pg_catalog'
    and has_function_privilege('app_rls', p.oid, 'execute')
    and (p.prosrc ~ '(query_to_xml|cursor_to_xml|table_to_xml|schema_to_xml|database_to_xml|ts_stat|tsquery_rewrite_query|set_config)'
         or p.proname ~ '(_to_xml|^ts_stat$|^ts_rewrite$|^set_config$|^dblink)')
  order by 1`;

test("auditoria do catalogo: nenhuma funcao de SQL dinamico/configuracao executavel por app_rls", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes());
    const sobras = await banco.transacaoPrivilegiada((tx) => tx.consultar<{ funcao: string }>(CONSULTA_AUDITORIA));
    assert.deepEqual(sobras, []);
  } finally { await banco.fechar(); }
});

test("auditoria: a consulta enxerga funcoes de risco antes da revogacao (nao e vazia por engano)", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    // so a migracao 0001 e 0002 aplicadas: set_config/ts_stat ainda executaveis
    const todas = lerMigracoes();
    await banco.migrar(todas.slice(0, 2));
    const achadas = await banco.transacaoPrivilegiada((tx) => tx.consultar<{ funcao: string }>(CONSULTA_AUDITORIA));
    const nomes = achadas.map((a) => a.funcao).join(" ");
    assert.match(nomes, /set_config/);
    assert.match(nomes, /ts_stat/);
    assert.match(nomes, /query_to_xml/);
  } finally { await banco.fechar(); }
});
