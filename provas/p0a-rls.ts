// Prova P0-A (F1-E1-02): PGlite suporta RLS forcada com papel sem privilegio?
// Uso: node provas/p0a-rls.ts   (exit 0 = funciona, 1 = nao funciona)
import { PGlite } from "@electric-sql/pglite";

const resultados: { nome: string; ok: boolean; detalhe: string }[] = [];
function registrar(nome: string, ok: boolean, detalhe: string) {
  resultados.push({ nome, ok, detalhe });
  console.log(`${ok ? "PASSOU" : "FALHOU"} - ${nome}: ${detalhe}`);
}

const t0 = performance.now();
const db = new PGlite(); // em memoria
await db.waitReady;
const msInit = performance.now() - t0;
console.log(`Tempo de inicializacao do banco (new PGlite + waitReady): ${msInit.toFixed(0)} ms`);
console.log(`Versao: ${(await db.query<{ v: string }>("select version() as v")).rows[0].v}`);

// Preparacao (como dono/superusuario do banco)
await db.exec(`
  create role app_rls nologin nosuperuser nobypassrls;
  create table cliente (
    id serial primary key,
    estudio_id text not null,
    nome text not null
  );
  alter table cliente enable row level security;
  alter table cliente force row level security;
  create policy iso on cliente
    using (estudio_id = current_setting('app.estudio_id', true))
    with check (estudio_id = current_setting('app.estudio_id', true));
  grant select, insert, update, delete on cliente to app_rls;
  grant usage on sequence cliente_id_seq to app_rls;
`);
const papel = (await db.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
  "select rolsuper, rolbypassrls from pg_roles where rolname='app_rls'")).rows[0];
registrar("papel app_rls sem superusuario e sem BYPASSRLS", !papel.rolsuper && !papel.rolbypassrls, JSON.stringify(papel));
const flags = (await db.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
  "select relrowsecurity, relforcerowsecurity from pg_class where relname='cliente'")).rows[0];
registrar("RLS ativada e forcada em cliente", flags.relrowsecurity && flags.relforcerowsecurity, JSON.stringify(flags));

// Transacao como estudio X, com papel sem privilegio
async function comoEstudio<T>(estudio: string | null, fn: (tx: any) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role app_rls");
    if (estudio !== null) await tx.query("select set_config('app.estudio_id', $1, true)", [estudio]);
    return fn(tx);
  });
}

await comoEstudio("A", async (tx) => {
  await tx.query("insert into cliente(estudio_id, nome) values ('A','Ana (A)'),('A','Bia (A)')");
});
await comoEstudio("B", async (tx) => {
  await tx.query("insert into cliente(estudio_id, nome) values ('B','Caio (B)')");
});

const usuario = await comoEstudio("A", async (tx) =>
  (await tx.query("select current_user as u, (select rolsuper from pg_roles where rolname=current_user) as su")).rows[0]);
registrar("transacao roda como papel sem privilegio", usuario.u === "app_rls" && usuario.su === false, JSON.stringify(usuario));

// 1) A le B
const aVeB = await comoEstudio("A", async (tx) =>
  (await tx.query("select count(*)::int as n from cliente where estudio_id='B'")).rows[0].n);
registrar("estudio A le 0 linhas de B (filtro explicito por B)", aVeB === 0, `linhas=${aVeB}`);
const aVeTudo = await comoEstudio("A", async (tx) => (await tx.query("select estudio_id from cliente")).rows);
registrar("estudio A sem filtro enxerga so as proprias (2)", aVeTudo.length === 2 && aVeTudo.every((r: any) => r.estudio_id === "A"), `linhas=${aVeTudo.length}`);
const bVeTudo = await comoEstudio("B", async (tx) => (await tx.query("select estudio_id from cliente")).rows);
registrar("estudio B sem filtro enxerga so a propria (1)", bVeTudo.length === 1 && bVeTudo[0].estudio_id === "B", `linhas=${bVeTudo.length}`);
const semEstudio = await comoEstudio(null, async (tx) => (await tx.query("select 1 from cliente")).rows.length);
registrar("sem estudio definido: 0 linhas", semEstudio === 0, `linhas=${semEstudio}`);

// 2) insercao com estudio errado recusada
let erro = "";
try {
  await comoEstudio("A", async (tx) => { await tx.query("insert into cliente(estudio_id, nome) values ('B','Intruso')"); });
} catch (e: any) { erro = e.message; }
registrar("A inserir linha com estudio_id=B e recusado", /row-level security/i.test(erro), erro || "NAO recusou");

// 3) update/delete cross-tenant afetam 0 linhas; update trocando estudio recusado
const upd = await comoEstudio("A", async (tx) => (await tx.query("update cliente set nome='hack' where estudio_id='B'")).affectedRows);
registrar("A atualizar linhas de B afeta 0", upd === 0, `afetadas=${upd}`);
const del = await comoEstudio("A", async (tx) => (await tx.query("delete from cliente where estudio_id='B'")).affectedRows);
registrar("A excluir linhas de B afeta 0", del === 0, `afetadas=${del}`);
erro = "";
try { await comoEstudio("A", async (tx) => { await tx.query("update cliente set estudio_id='B' where nome='Ana (A)'"); }); }
catch (e: any) { erro = e.message; }
registrar("A mover linha propria para B e recusado", /row-level security/i.test(erro), erro || "NAO recusou");

// 4) integridade: B continua com 1 linha intacta (visto como dono, FORCE vale tambem para o dono)
const total = (await db.query<{ n: number; nome: string }>("select count(*)::int as n, min(nome) as nome from cliente where estudio_id='B'")).rows[0];
registrar("B continua com 1 linha intacta (conferido como superusuario)", total.n === 1 && total.nome === "Caio (B)", JSON.stringify(total));

// 5) controle negativo: superusuario ignora RLS (prova de que o papel sem privilegio e necessario)
const su = (await db.query<{ n: number }>("select count(*)::int as n from cliente")).rows[0].n;
console.log(`Controle: superusuario (sessao) ve ${su} linhas (esperado 3; por isso a app usa app_rls)`);

const falhas = resultados.filter((r) => !r.ok).length;
console.log(`\nRESULTADO: ${falhas === 0 ? "FUNCIONA" : "NAO FUNCIONA"} (${resultados.length - falhas}/${resultados.length} verificacoes)`);
console.log(`Tempo de inicializacao: ${msInit.toFixed(0)} ms`);
await db.close();
process.exit(falhas === 0 ? 0 : 1);
