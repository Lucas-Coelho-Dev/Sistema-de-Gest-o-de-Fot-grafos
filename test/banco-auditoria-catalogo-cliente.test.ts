// G01 (TSK-0053, QA item 4): auditoria do catalogo estendida ao papel app_cliente (a 0020 revoga o que 0003-0005 revogaram).
// Mesma consulta de banco-auditoria-catalogo.test.ts, parametrizada pelo papel; cada verificacao tem caso negativo proposital.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";

const consultaAuditoria = (papel: "app_rls" | "app_cliente") => `
  select p.oid::regprocedure::text as funcao, p.prosrc as simbolo
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'pg_catalog'
    and has_function_privilege('${papel}', p.oid, 'execute')
    and (p.prosrc ~ '(query_to_xml|cursor_to_xml|table_to_xml|schema_to_xml|database_to_xml|ts_stat|tsquery_rewrite_query|set_config)'
         or p.proname ~ '(_to_xml|^ts_stat$|^ts_rewrite$|^set_config$|^dblink)')
  order by 1`;
const CLIENTE = consultaAuditoria("app_cliente");
const RLS_ = consultaAuditoria("app_rls");

async function migrado() {
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  return banco;
}
const priv = <T = Record<string, unknown>>(b: BancoPGlite, sql: string) => b.transacaoPrivilegiada((tx) => tx.consultar<T>(sql));
const script = (b: BancoPGlite, sql: string) => b.transacaoPrivilegiada((tx) => tx.script(sql));

test("catalogo (app_cliente): nenhuma funcao de SQL dinamico/configuracao executavel (e app_rls segue limpo)", async () => {
  const banco = await migrado();
  try {
    assert.deepEqual(await priv(banco, CLIENTE), []);
    assert.deepEqual(await priv(banco, RLS_), []);
  } finally { await banco.fechar(); }
});

test("catalogo (app_cliente) CASO NEGATIVO: com EXECUTE concedido de volta a set_config, ts_stat e query_to_xml a consulta acusa", async () => {
  const banco = await migrado();
  try {
    await script(banco, `
      grant execute on function set_config(text, text, boolean) to app_cliente;
      grant execute on function ts_stat(text) to app_cliente;
      grant execute on function query_to_xml(text, boolean, boolean, text) to app_cliente;`);
    const achadas = (await priv<{ funcao: string }>(banco, CLIENTE)).map((a) => a.funcao).join(" ");
    assert.match(achadas, /set_config/);
    assert.match(achadas, /ts_stat/);
    assert.match(achadas, /query_to_xml/);
    assert.deepEqual(await priv(banco, RLS_), [], "o grant do outro papel nao afeta app_rls");
  } finally { await banco.fechar(); }
});

test("catalogo (app_cliente) CASO NEGATIVO: a consulta enxerga as funcoes de risco antes das revogacoes (nao e vazia por engano)", async () => {
  const banco = await BancoPGlite.abrir();
  try {
    await banco.migrar(lerMigracoes().slice(0, 2)); // 0001-0002: set_config/ts_stat ainda executaveis por PUBLIC
    await script(banco, "create role app_cliente nologin nosuperuser nobypassrls");
    const nomes = (await priv<{ funcao: string }>(banco, CLIENTE)).map((a) => a.funcao).join(" ");
    assert.match(nomes, /set_config/);
    assert.match(nomes, /ts_stat/);
    assert.match(nomes, /query_to_xml/);
  } finally { await banco.fechar(); }
});

const PRIVILEGIOS = `
  select c.relname as tabela,
    has_table_privilege('app_cliente', c.oid, 'select') as sel, has_table_privilege('app_cliente', c.oid, 'insert') as ins,
    has_table_privilege('app_cliente', c.oid, 'update') as upd, has_table_privilege('app_cliente', c.oid, 'delete') as del,
    has_table_privilege('app_cliente', c.oid, 'truncate') as trunc, has_table_privilege('app_cliente', c.oid, 'references') as refs,
    has_table_privilege('app_cliente', c.oid, 'trigger') as trg,
    has_any_column_privilege('app_cliente', c.oid, 'select') as col_sel, has_any_column_privilege('app_cliente', c.oid, 'insert') as col_ins,
    has_any_column_privilege('app_cliente', c.oid, 'update') as col_upd
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') order by 1`;

/** Unico conjunto de privilegios que app_cliente pode ter, por tabela (qualquer outro = falha). */
const PERMITIDO: Record<string, string> = {
  galeria: "col_sel", foto: "col_sel", objeto: "col_sel", galeria_link: "col_sel", sessao_cliente: "col_sel",
  favorito: "sel ins del col_sel col_ins", selecao_envio: "sel ins col_sel col_ins", acesso_galeria: "ins col_ins",
};

async function violacoes(banco: BancoPGlite): Promise<string[]> {
  const linhas = await priv<Record<string, unknown>>(banco, PRIVILEGIOS);
  const problemas: string[] = [];
  for (const l of linhas) {
    const tem = Object.entries(l).filter(([k, v]) => k !== "tabela" && v === true).map(([k]) => k).sort().join(" ");
    const permitido = (PERMITIDO[String(l.tabela)] ?? "").split(" ").filter(Boolean).sort().join(" ");
    if (tem !== permitido) problemas.push(`${l.tabela}: tem [${tem}] permitido [${permitido}]`);
  }
  return problemas;
}

test("catalogo (app_cliente): privilegios por tabela sao EXATAMENTE a lista permitida; caso negativo: GRANTs indevidos sao acusados", async () => {
  const banco = await migrado();
  try {
    assert.deepEqual(await violacoes(banco), []);
    await script(banco, `grant select on cliente to app_cliente; grant update on foto to app_cliente;
      grant truncate on acesso_galeria to app_cliente; grant select, insert on galeria_link to app_cliente;`);
    const p = await violacoes(banco);
    assert.equal(p.length, 4, JSON.stringify(p));
    for (const t of ["cliente", "foto", "acesso_galeria", "galeria_link"]) assert.ok(p.some((x) => x.startsWith(`${t}:`)), t);
  } finally { await banco.fechar(); }
});

const FUNCOES_PUBLIC = `select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype and has_function_privilege('app_cliente', p.oid, 'execute') order by 1`;

test("catalogo (app_cliente): colunas sensiveis ocultas e funcoes de aplicacao executaveis so as previstas (caso negativo: funcao nova aparece)", async () => {
  const banco = await migrado();
  try {
    const colunas = await priv<{ t: string; c: string }>(banco,
      `select c.relname as t, a.attname as c from pg_class c join pg_attribute a on a.attrelid = c.oid
        where c.relname in ('foto', 'objeto', 'galeria_link', 'sessao_cliente', 'galeria') and a.attnum > 0 and not a.attisdropped
          and has_column_privilege('app_cliente', c.oid, a.attnum, 'select') order by 1, 2`);
    const vistas = colunas.map((x) => `${x.t}.${x.c}`);
    for (const oculta of ["foto.semente_marca", "objeto.sha256", "objeto.bytes_reservados", "objeto.excluir_apos", "galeria_link.token_hash", "galeria_link.codigo_hash",
      "galeria_link.tentativas_codigo", "sessao_cliente.id", "galeria.cliente_id", "galeria.ensaio_id", "galeria.exige_codigo", "galeria.entrega_liberada_por"]) {
      assert.ok(!vistas.includes(oculta), `${oculta} nao pode ser legivel por app_cliente`);
    }
    for (const visivel of ["foto.nome_exibicao", "objeto.variante", "galeria.titulo", "galeria.previas_expira_em"]) assert.ok(vistas.includes(visivel), visivel);
    assert.deepEqual((await priv<{ f: string }>(banco, FUNCOES_PUBLIC)).map((x) => x.f), ["galeria_travar_cliente()", "sessao_cliente_da_galeria(text)", "sessao_cliente_renovar(text,integer)"]);
    await script(banco, "create function public.nova_fn() returns int language sql as 'select 1'");
    assert.ok((await priv<{ f: string }>(banco, FUNCOES_PUBLIC)).some((x) => x.f === "nova_fn()"), "o controle enxerga funcao nova executavel");
  } finally { await banco.fechar(); }
});

test("catalogo (app_cliente): sem TEMP no banco, sem USAGE em linguagens, sem CREATE no schema, sem schema_migracoes; caso negativo: TEMP concedido e acusado", async () => {
  const banco = await migrado();
  try {
    const [r] = await priv<Record<string, boolean>>(banco,
      `select has_database_privilege('app_cliente', current_database(), 'temporary') as temp,
              has_schema_privilege('app_cliente', 'public', 'create') as cria,
              has_schema_privilege('app_cliente', 'public', 'usage') as usa,
              has_table_privilege('app_cliente', 'schema_migracoes', 'select') as ctl,
              (select bool_or(has_language_privilege('app_cliente', lanname, 'usage')) from pg_language where lanpltrusted) as linguagem`);
    assert.deepEqual(r, { temp: false, cria: false, usa: true, ctl: false, linguagem: false });
    await script(banco, "grant temporary on database template1 to app_cliente");
    const [r2] = await priv<Record<string, boolean>>(banco, "select has_database_privilege('app_cliente', 'template1', 'temporary') as temp");
    assert.equal(r2.temp, true);
  } finally { await banco.fechar(); }
});
