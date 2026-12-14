// G01 (TSK-0053): migracoes 0015-0020, papel app_cliente e comGaleria. Dados ficticios.
// Testes DIRETOS no banco (sem passar por rota): o papel app_cliente nao ve dado de cliente/saude/etc., uma galeria nao ve
// a outra do mesmo estudio, a alta so aparece na janela de entrega, acesso_galeria e somente insercao e as funcoes
// SECURITY DEFINER cuidam de tentativas de codigo e sessao.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes, PASTA_MIGRACOES } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { protegerExecutor, type ExecutorSql } from "../src/nucleo/banco.ts";

const A = "estudio-a";
const B = "estudio-b";
const GX = "galeria-x"; // estudio A
const GY = "galeria-y"; // estudio A (mesmo estudio de X)
const GB = "galeria-b"; // estudio B
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SHA = "a".repeat(64);
const NEGADO = /permission denied|permiss/i;
const RLS = /row-level security/i;

type Banco = BancoPGlite;
const priv = <T = Record<string, unknown>>(b: Banco, sql: string, p: unknown[] = []) => b.transacaoPrivilegiada((tx) => tx.consultar<T>(sql, p));
const script = (b: Banco, sql: string) => b.transacaoPrivilegiada((tx) => tx.script(sql));
const cliente = <T = Record<string, unknown>>(b: Banco, e: string, g: string, sql: string, p: unknown[] = []) => b.comGaleria(e, g, (tx) => tx.consultar<T>(sql, p));

async function semear(): Promise<Banco> {
  const b = await BancoPGlite.abrir();
  await b.migrar(lerMigracoes());
  for (const [e, u, gal, ens, cli] of [[A, "usuaria-a", [GX, GY], ["ens-x", "ens-y"], "cli-a"], [B, "usuaria-b", [GB], ["ens-b"], "cli-b"]] as const) {
    await priv(b, "insert into estudio(id, nome) values ($1, $2)", [e, `Estudio ficticio ${e}`]);
    await priv(b, "insert into usuario(id, estudio_id, email, nome, senha_hash) values ($1, $2, $3, 'Fotografa Teste', 'hash-ficticio')", [u, e, `${u}@exemplo.test`]);
    await priv(b, "insert into cliente(id, estudio_id, nome, whatsapp) values ($1, $2, 'Cliente Ficticia', '5511999990001')", [cli, e]);
    await priv(b, "insert into cliente_saude(estudio_id, cliente_id, observacoes_saude) values ($1, $2, 'dado sensivel ficticio')", [e, cli]);
    await priv(b, "insert into auditoria(estudio_id, usuario_id, acao) values ($1, $2, 'login')", [e, u]);
    await priv(b, "insert into sessao(id, estudio_id, usuario_id, expira_em) values ($1, $2, $3, now() + interval '1 day')", [`sessao-${e}`, e, u]);
    for (let i = 0; i < gal.length; i++) {
      await priv(b, `insert into ensaio(id, estudio_id, cliente_id, tipo, inicio, fim, duracao_min, local_tipo)
        values ($1, $2, $3, 'familia', now(), now() + interval '1 hour', 60, 'estudio')`, [ens[i], e, cli]);
      await priv(b, `insert into galeria(id, estudio_id, ensaio_id, cliente_id, titulo, estado, texto_marca, previas_expira_em)
        values ($1, $2, $3, $4, $5, 'publicada', 'Cliente Ficticia', now() + interval '30 days')`, [gal[i], e, ens[i], cli, `Galeria ${gal[i]}`]);
    }
  }
  // fotos: X tem 2, Y tem 1, B tem 1
  const fotos: Array<[string, string, string, string]> = [["foto-x1", A, GX, "x1.jpg"], ["foto-x2", A, GX, "x2.jpg"], ["foto-y1", A, GY, "y1.jpg"], ["foto-b1", B, GB, "b1.jpg"]];
  for (const [id, e, g, nome] of fotos) {
    await priv(b, "insert into foto(id, estudio_id, galeria_id, nome_exibicao, largura, altura, semente_marca, estado) values ($1, $2, $3, $4, 2048, 1365, 424242, 'pronta')", [id, e, g, nome]);
  }
  // objetos: previa/miniatura/alta
  const objetos: Array<[number, string, string, string, string]> = [
    [1, A, GX, "foto-x1", "previa"], [2, A, GX, "foto-x1", "miniatura"], [3, A, GX, "foto-x1", "alta"],
    [4, A, GX, "foto-x2", "previa"], [5, A, GX, "foto-x2", "alta"],
    [6, A, GY, "foto-y1", "previa"], [7, A, GY, "foto-y1", "alta"], [8, B, GB, "foto-b1", "previa"],
  ];
  for (const [n, e, g, f, v] of objetos) {
    await priv(b, `insert into objeto(id, estudio_id, galeria_id, foto_id, variante, bytes_reservados, bytes, sha256, estado)
      values ($1, $2, $3, $4, $5, 1000, 900, $6, 'gravado')`, [uid(n), e, g, f, v, SHA]);
  }
  await priv(b, "update foto set entregue = true where id = 'foto-x1'");
  await priv(b, "insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, 'foto-x1'), ($1, $3, 'foto-y1')", [A, GX, GY]);
  return b;
}

async function ids(b: Banco, e: string, g: string, tabela: "galeria" | "foto" | "objeto" | "favorito"): Promise<string[]> {
  const col = tabela === "favorito" ? "foto_id" : "id";
  const sql = { galeria: "select id from galeria order by id", foto: "select id from foto order by id", objeto: "select id from objeto order by id", favorito: "select foto_id as id from favorito order by 1" }[tabela];
  void col;
  return (await cliente<{ id: string }>(b, e, g, sql)).map((r) => r.id);
}

// ---------------------------------------------------------------------------------------------
// Criterio 1: migracoes aplicam do zero, sao idempotentes e 0001-0014 ficam inalteradas
// ---------------------------------------------------------------------------------------------
const RESUMO_0001_0014: Record<number, string> = {
  1: "6519451e5bedef4742279ca732d8e1e47218fa697e2f0d4a2bf357a64f93fc6c", 2: "43684788d19b3811e26c1b65d1bf90cc263ffd791771a1cbb99548867200649a",
  3: "d44c3d2913d1168d64ae9ccf725d499fb9960e77cc4a12da1daef01a777ccba5", 4: "dfcc8accf00830a5d469bd2c19b6b00b79faac8d26fb1d2206a2b464e99c98d6",
  5: "ec59264bc4b1b954e2ff0b1c22eb05194acd51554c44696369e71b2e738f6652", 6: "557d7634d0f3bba8da564e379ea345c80e91e13f0dd1018232c0c70e183b54e8",
  7: "ec5d500fbbd8d17d7decd06c18aba820939e68d057db3da478a318aa39909358", 8: "b2a5ab3bbb5c7b1bfbd5d764abe8a6371ef352c846bb96d911530bf88c4636ac",
  9: "080fcffa22c8e0272bda47d9efb0ad844829ef955f26ef81857fc22d7e6adfcd", 10: "bfe4cc25264e7367d74a8f94963169afc5d9cf3e698e6087df425df6575f269f",
  11: "7eefdb126b83ee211f428f11f4d73ea2204a8de0a158e51d855dab3896fb9b46", 12: "d93275b145042d30bf2d78e877eafaaad270d59dae58c3837cd9cd6731fe2baf",
  13: "aad86330f654948f39d3da0bde632eaa2c7445fcb5f7cf08725cf2ea522eda83", 14: "536dfc0be077f39c6a9e2907331e67c50322d9785a2de54e5a09a0a704246a5e",
};

test("G01 migracoes: aplicam do zero (1..25 sem lacunas), sao idempotentes e o resumo de 0001-0014 nao mudou", async () => {
  const lista = lerMigracoes();
  assert.deepEqual(lista.map((m) => m.versao), Array.from({ length: 25 }, (_, i) => i + 1));
  assert.deepEqual(lista.slice(14).map((m) => m.nome), ["cota_estudio", "galeria", "foto_objeto", "link_cliente", "selecao_acesso", "papel_cliente", "galeria_parametros", "cliente_sessao_endurecida", "teto_sessoes_trava_galeria", "entrega_alta_expiracao", "orfaos"]);
  const b = await BancoPGlite.abrir();
  try {
    assert.deepEqual((await b.migrar(lista)).aplicadas, lista.map((m) => m.versao));
    assert.deepEqual((await b.migrar(lista)).aplicadas, [], "segunda execucao nao aplica nada");
    const gravados = await priv<{ versao: number; resumo: string }>(b, "select versao, resumo from schema_migracoes where versao <= 14 order by versao");
    assert.equal(gravados.length, 14);
    for (const g of gravados) assert.equal(g.resumo, RESUMO_0001_0014[Number(g.versao)], `resumo da migracao ${g.versao} mudou`);
    // e o arquivo em disco continua com o mesmo conteudo (o resumo e sha256 do texto)
    for (const m of lista.slice(0, 14)) {
      const arq = readFileSync(join(PASTA_MIGRACOES, `${String(m.versao).padStart(4, "0")}_${m.nome}.sql`), "utf8");
      assert.equal(createHash("sha256").update(arq).digest("hex"), RESUMO_0001_0014[m.versao]);
    }
  } finally { await b.fechar(); }
});

test("G01 migracoes: banco que ja tinha 0001-0014 (como o .dados do fundador) recebe so 0015-0025", async () => {
  const lista = lerMigracoes();
  const b = await BancoPGlite.abrir();
  try {
    assert.deepEqual((await b.migrar(lista.slice(0, 14))).aplicadas.length, 14);
    await b.comEstudio("X", (tx) => tx.consultar("select 1"));
    assert.deepEqual((await b.migrar(lista)).aplicadas, [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]);
    assert.deepEqual((await b.migrar(lista)).aplicadas, []);
  } finally { await b.fechar(); }
});

test("G01 papel app_cliente: sem superusuario, sem BYPASSRLS, sem criar papel/banco, nao herda de ninguem", async () => {
  const b = await semear();
  try {
    const [r] = await priv<Record<string, unknown>>(b, `select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication,
      (select count(*)::int from pg_auth_members m where m.member = r.oid) as membro_de
      from pg_roles r where rolname = 'app_cliente'`);
    assert.deepEqual(r, { rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolcanlogin: false, rolreplication: false, membro_de: 0 });
    const info = await b.comGaleria(A, GX, async (tx) => (await tx.consultar<Record<string, unknown>>(
      "select current_user as u, current_setting('app.estudio_id', true) as e, current_setting('app.galeria_id', true) as g"))[0]);
    assert.deepEqual(info, { u: "app_cliente", e: A, g: GX });
    // o papel e os GUCs nao vazam para a proxima transacao
    const depois = await b.comEstudio(A, async (tx) => (await tx.consultar<{ u: string; g: string | null }>(
      "select current_user as u, nullif(current_setting('app.galeria_id', true), '') as g"))[0]);
    assert.deepEqual(depois, { u: "app_rls", g: null });
  } finally { await b.fechar(); }
});

// ---------------------------------------------------------------------------------------------
// Criterio 3a: app_cliente nao alcanca cliente, saude, consentimento, ensaio, usuario, sessao, auditoria
// ---------------------------------------------------------------------------------------------
const PROIBIDAS = [
  "cliente", "cliente_filho", "cliente_saude", "termo_consentimento", "consentimento_registro", "ensaio", "ensaio_status_historico",
  "ensaio_remarcacao", "usuario", "sessao", "auditoria", "estudio", "config_estudio", "modelo_mensagem", "cota_estudio", "schema_migracoes",
];

test("app_cliente: SELECT, INSERT, UPDATE e DELETE recusados em cliente, saude, consentimento, ensaio, usuario, sessao, auditoria e demais tabelas fora da galeria", async () => {
  const b = await semear();
  try {
    for (const t of PROIBIDAS) {
      await assert.rejects(cliente(b, A, GX, `select * from ${t}`), NEGADO, `${t}: leitura deveria ser negada`);
      await assert.rejects(cliente(b, A, GX, `select count(*) from ${t}`), NEGADO, `${t}: contagem deveria ser negada`);
      await assert.rejects(cliente(b, A, GX, `delete from ${t}`), NEGADO, `${t}: delete deveria ser negado`);
      const k = t === "estudio" ? "id" : t === "schema_migracoes" ? "versao" : "estudio_id";
      await assert.rejects(cliente(b, A, GX, `update ${t} set ${k} = ${k}`), NEGADO, `${t}: update deveria ser negado`);
    }
    // as linhas existem (o teste nao e vazio por engano)
    for (const t of ["cliente", "cliente_saude", "ensaio", "usuario", "sessao", "auditoria"]) {
      assert.ok((await priv<{ n: number }>(b, `select count(*)::int as n from ${t}`))[0].n >= 2, `${t}: semente vazia`);
    }
  } finally { await b.fechar(); }
});

test("app_cliente: defesa em profundidade: MESMO com GRANT indevido, a politica restritiva devolve 0 linhas (cliente, saude, ensaio, usuario, sessao, auditoria...)", async () => {
  const b = await semear();
  try {
    for (const t of PROIBIDAS.filter((x) => x !== "schema_migracoes")) await script(b, `grant select on ${t} to app_cliente`);
    for (const t of PROIBIDAS.filter((x) => x !== "schema_migracoes")) {
      const reais = (await priv<{ n: number }>(b, `select count(*)::int as n from ${t}`))[0].n;
      const vistas = (await cliente<{ n: number }>(b, A, GX, `select count(*)::int as n from ${t}`))[0].n;
      assert.equal(vistas, 0, `${t}: app_cliente viu linhas apesar da politica restritiva (${reais} existem)`);
    }
    // controle: o mesmo GRANT sem a politica mostraria dados (o teste enxerga o vazamento)
    await script(b, "drop policy cliente_nega_app_cliente on cliente");
    assert.ok((await cliente<{ n: number }>(b, A, GX, "select count(*)::int as n from cliente"))[0].n >= 1, "controle: sem a politica restritiva, o GRANT vazaria");
  } finally { await b.fechar(); }
});

test("app_cliente: nao enxerga funcoes de login nem as de link/sessao que so o app_rls usa (EXECUTE revogado)", async () => {
  const b = await semear();
  try {
    await assert.rejects(cliente(b, A, GX, "select * from login_buscar('a@b.c')"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "select * from sessao_localizar('x')"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "select * from galeria_link_localizar('x')"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "select * from sessao_cliente_criar('x','x','x','x','web',60,60)"), NEGADO);
    // 0022: as funcoes de 1 argumento (descoberta pelo cookie) so servem ao app_rls; dentro de comGaleria vale a que confere a galeria da transacao
    await assert.rejects(cliente(b, A, GX, "select * from sessao_cliente_localizar('x')"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "select sessao_cliente_tocar('x', 60)"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "select sessao_cliente_encerrar('x')"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "select set_config('app.galeria_id', 'galeria-y', true)"), /Comando recusado/); // trava de texto
    await assert.rejects(b.transacaoPrivilegiada(async (tx) => {
      await tx.consultar("select set_config('app.estudio_id', $1, true)", [A]);
      await tx.consultar("select set_config('app.galeria_id', $1, true)", [GX]);
      await tx.executar("set local role app_cliente");
      await tx.consultar("select set_config('app.galeria_id', 'galeria-y', true)"); // 2a barreira: privilegio do banco
    }), NEGADO);
  } finally { await b.fechar(); }
});

// ---------------------------------------------------------------------------------------------
// Criterio 3b: galeria X nao ve Y (mesmo estudio) nem B (outro estudio)
// ---------------------------------------------------------------------------------------------
test("galeria X so ve fotos, objetos e favoritos de X; Y so os de Y (mesmo estudio); B nao cruza", async () => {
  const b = await semear();
  try {
    assert.deepEqual(await ids(b, A, GX, "galeria"), [GX]);
    assert.deepEqual(await ids(b, A, GX, "foto"), ["foto-x1", "foto-x2"]);
    assert.deepEqual(await ids(b, A, GX, "objeto"), [uid(1), uid(2), uid(4)].sort()); // sem alta (nao liberada)
    assert.deepEqual(await ids(b, A, GX, "favorito"), ["foto-x1"]);
    assert.deepEqual(await ids(b, A, GY, "galeria"), [GY]);
    assert.deepEqual(await ids(b, A, GY, "foto"), ["foto-y1"]);
    assert.deepEqual(await ids(b, A, GY, "objeto"), [uid(6)]);
    assert.deepEqual(await ids(b, A, GY, "favorito"), ["foto-y1"]);
    assert.deepEqual(await ids(b, B, GB, "foto"), ["foto-b1"]);
    // combinacoes erradas de GUCs: estudio de um, galeria do outro => nada
    for (const [e, g] of [[B, GX], [A, GB], [B, GY], ["inexistente", GX], [A, "inexistente"]] as const) {
      for (const t of ["galeria", "foto", "objeto", "favorito"] as const) assert.deepEqual(await ids(b, e, g, t), [], `${e}/${g}/${t}`);
    }
    // busca direta pelo id da outra galeria: 0 linhas (leitura e escrita)
    assert.equal((await cliente(b, A, GX, "select 1 from foto where galeria_id = $1", [GY])).length, 0);
    assert.equal((await cliente(b, A, GX, "select 1 from foto where id = 'foto-y1'")).length, 0);
    assert.equal((await cliente(b, A, GX, "select 1 from objeto where id = $1", [uid(6)])).length, 0);
    assert.equal((await cliente(b, A, GX, "select 1 from galeria where id = $1", [GY])).length, 0);
    // linha inteira (x::text) exige todas as colunas: negado, porque semente_marca esta oculta
    await assert.rejects(cliente(b, A, GX, "select 1 from foto x where x::text like '%foto-y1%'"), NEGADO);
    assert.equal((await cliente(b, A, GX, "select 1 from foto where nome_exibicao like '%y1%'")).length, 0);
    // join/subconsulta nao contorna a politica
    assert.equal((await cliente(b, A, GX, "select 1 from objeto o join foto f on f.id = o.foto_id where f.galeria_id = $1", [GY])).length, 0);
  } finally { await b.fechar(); }
});

test("app_cliente nao altera fotos, objetos, galerias, links nem sessoes (sem INSERT/UPDATE/DELETE)", async () => {
  const b = await semear();
  try {
    await assert.rejects(cliente(b, A, GX, "update galeria set titulo = 'x'"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "update foto set ordem = 9"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "delete from foto"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "update objeto set variante = 'alta'"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "insert into foto(estudio_id, galeria_id, nome_exibicao, largura, altura, semente_marca) values ('estudio-a','galeria-x','n',1,1,1)"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "insert into galeria_link(estudio_id, galeria_id, token_hash, expira_em, criado_por) values ('estudio-a','galeria-x','x',now(),'usuaria-a')"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "update galeria_link set revogado_em = null, tentativas_codigo = 0, bloqueado_ate = null"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "update sessao_cliente set expira_em = now() + interval '10 years'"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "insert into sessao_cliente(id, estudio_id, galeria_id, link_id, aparelho_id, expira_em) values ('x','estudio-a','galeria-x','l','aparelho-1',now())"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "insert into cota_estudio(estudio_id, cota_base_bytes) values ('estudio-a', 1)"), NEGADO);
  } finally { await b.fechar(); }
});

test("colunas ocultas por grant: semente_marca, sha256, bytes_reservados, token_hash, codigo_hash, id da sessao e dados internos da galeria", async () => {
  const b = await semear();
  try {
    for (const sql of [
      "select semente_marca from foto", "select * from foto", "select sha256 from objeto", "select bytes_reservados from objeto", "select * from objeto",
      "select excluir_apos from objeto", "select token_hash from galeria_link", "select codigo_hash from galeria_link", "select tentativas_codigo from galeria_link",
      "select id from sessao_cliente", "select * from sessao_cliente", "select cliente_id from galeria", "select ensaio_id from galeria",
      "select exige_codigo from galeria", "select entrega_liberada_por from galeria", "select * from galeria",
    ]) await assert.rejects(cliente(b, A, GX, sql), NEGADO, sql);
    // as colunas permitidas funcionam
    assert.equal((await cliente(b, A, GX, "select id, nome_exibicao, largura, altura, ordem, entregue from foto")).length, 2);
    assert.equal((await cliente(b, A, GX, "select id, variante, bytes from objeto")).length, 3);
    assert.equal((await cliente(b, A, GX, "select titulo, texto_marca, intensidade_marca, estado from galeria")).length, 1);
  } finally { await b.fechar(); }
});

// ---------------------------------------------------------------------------------------------
// QA item 4: galeria publicada e previas dentro do prazo
// ---------------------------------------------------------------------------------------------
test("fotos e objetos exigem galeria PUBLICADA e previas_expira_em > now() (rascunho, despublicada, encerrada, vencida, sem prazo)", async () => {
  const b = await semear();
  try {
    const base = async () => ({ g: (await ids(b, A, GX, "galeria")).length, f: (await ids(b, A, GX, "foto")).length, o: (await ids(b, A, GX, "objeto")).length });
    assert.deepEqual(await base(), { g: 1, f: 2, o: 3 });
    for (const estado of ["rascunho", "despublicada", "encerrada"]) {
      await priv(b, "update galeria set estado = $1 where id = $2", [estado, GX]);
      assert.deepEqual(await base(), { g: 0, f: 0, o: 0 }, `estado ${estado}`);
    }
    await priv(b, "update galeria set estado = 'publicada', previas_expira_em = now() - interval '1 second' where id = $1", [GX]);
    assert.deepEqual(await base(), { g: 1, f: 0, o: 0 }, "previas vencidas: galeria visivel (mensagem 'vencida'), fotos e objetos nao");
    await priv(b, "update galeria set previas_expira_em = null where id = $1", [GX]);
    assert.deepEqual(await base(), { g: 1, f: 0, o: 0 }, "sem prazo definido: previas invisiveis");
    await priv(b, "update galeria set previas_expira_em = now() + interval '1 day' where id = $1", [GX]);
    assert.deepEqual(await base(), { g: 1, f: 2, o: 3 });
    // foto/objeto que nao estao prontos/gravados tambem nao aparecem
    await priv(b, "update foto set estado = 'enviando' where id = 'foto-x2'");
    assert.deepEqual((await ids(b, A, GX, "foto")), ["foto-x1"]);
    await priv(b, "update objeto set estado = 'excluido' where id = $1", [uid(2)]);
    assert.deepEqual(await ids(b, A, GX, "objeto"), [uid(1)]);
  } finally { await b.fechar(); }
});

// ---------------------------------------------------------------------------------------------
// Criterio 3c: alta invisivel antes da liberacao e apos entrega_expira_em
// ---------------------------------------------------------------------------------------------
test("objeto 'alta': invisivel antes da liberacao; visivel so liberada, dentro do prazo e para foto entregue; some apos entrega_expira_em", async () => {
  const b = await semear();
  try {
    const altas = async () => (await cliente<{ id: string }>(b, A, GX, "select id from objeto where variante = 'alta' order by id")).map((r) => r.id);
    assert.deepEqual(await altas(), [], "antes da liberacao");
    // liberada, mas sem prazo definido: continua invisivel
    await priv(b, "update galeria set entrega_liberada_em = now() - interval '1 minute', entrega_liberada_por = 'usuaria-a' where id = $1", [GX]);
    assert.deepEqual(await altas(), [], "liberada sem entrega_expira_em");
    // liberada e dentro do prazo: so a foto marcada como entregue (x1); a x2 (entregue = false) segue oculta
    await priv(b, "update galeria set entrega_expira_em = now() + interval '20 days' where id = $1", [GX]);
    assert.deepEqual(await altas(), [uid(3)], "liberada e no prazo");
    // liberacao agendada para o futuro: invisivel
    await priv(b, "update galeria set entrega_liberada_em = now() + interval '1 hour' where id = $1", [GX]);
    assert.deepEqual(await altas(), [], "liberacao no futuro");
    await priv(b, "update galeria set entrega_liberada_em = now() - interval '1 minute' where id = $1", [GX]);
    assert.deepEqual(await altas(), [uid(3)]);
    // outra galeria do mesmo estudio nunca ve a alta de X, nem com X liberada
    assert.deepEqual((await cliente<{ id: string }>(b, A, GY, "select id from objeto where variante = 'alta'")), []);
    // apos entrega_expira_em
    await priv(b, "update galeria set entrega_expira_em = now() - interval '1 second' where id = $1", [GX]);
    assert.deepEqual(await altas(), [], "apos entrega_expira_em");
    assert.equal((await ids(b, A, GX, "objeto")).length, 3, "previas e miniatura seguem visiveis");
    // liberacao revertida
    await priv(b, "update galeria set entrega_expira_em = now() + interval '20 days' where id = $1", [GX]);
    assert.deepEqual(await altas(), [uid(3)]);
    await priv(b, "update galeria set entrega_liberada_em = null, entrega_liberada_por = null where id = $1", [GX]);
    assert.deepEqual(await altas(), []);
    // busca direta pela chave da alta: 0 linhas
    assert.equal((await cliente(b, A, GX, "select 1 from objeto where id = $1", [uid(3)])).length, 0);
    // o fotografo (app_rls) continua vendo tudo do proprio estudio
    assert.equal((await b.comEstudio(A, (tx) => tx.consultar("select 1 from objeto where variante = 'alta'"))).length, 3);
  } finally { await b.fechar(); }
});

// ---------------------------------------------------------------------------------------------
// favoritos, selecao e acesso_galeria
// ---------------------------------------------------------------------------------------------
test("favorito: app_cliente favorita e desfavorita so na propria galeria e so ate enviar a selecao", async () => {
  const b = await semear();
  try {
    await b.comGaleria(A, GX, (tx) => tx.executar("insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, 'foto-x2')", [A, GX]));
    assert.deepEqual(await ids(b, A, GX, "favorito"), ["foto-x1", "foto-x2"]);
    // em galeria alheia (mesmo estudio): recusado pela RLS; foto alheia na propria galeria: recusado
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, 'foto-y1')", [A, GY])), RLS);
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, 'foto-y1')", [A, GX])), /foreign key|violates/i);
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, 'foto-b1')", [B, GB])), RLS);
    // apagar favorito alheio: 0 linhas
    const apagados = await b.comGaleria(A, GX, (tx) => tx.consultar("delete from favorito where galeria_id = $1 returning 1 as x", [GY]));
    assert.equal(apagados.length, 0);
    assert.deepEqual(await ids(b, A, GY, "favorito"), ["foto-y1"]);
    // desfavoritar o proprio
    assert.equal((await b.comGaleria(A, GX, (tx) => tx.consultar("delete from favorito where foto_id = 'foto-x2' returning 1 as x"))).length, 1);
    // previas vencidas: nao favorita foto que ela nao ve
    await priv(b, "update galeria set previas_expira_em = now() - interval '1 second' where id = $1", [GX]);
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, 'foto-x2')", [A, GX])), RLS);
    await priv(b, "update galeria set previas_expira_em = now() + interval '1 day' where id = $1", [GX]);
    // selecao enviada: congela (nao favorita, nao desfavorita) e nao reenvia
    await b.comGaleria(A, GX, (tx) => tx.executar("insert into selecao_envio(estudio_id, galeria_id, total, lista_congelada) values ($1, $2, 1, '[\"foto-x1\"]'::jsonb)", [A, GX]));
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, 'foto-x2')", [A, GX])), RLS);
    assert.equal((await b.comGaleria(A, GX, (tx) => tx.consultar("delete from favorito returning 1 as x"))).length, 0);
    assert.deepEqual(await ids(b, A, GX, "favorito"), ["foto-x1"]);
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into selecao_envio(estudio_id, galeria_id, total, lista_congelada) values ($1, $2, 2, '[]'::jsonb)", [A, GX])), /duplicate|unique/i);
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into selecao_envio(estudio_id, galeria_id, total, lista_congelada) values ($1, $2, 1, '[]'::jsonb)", [A, GY])), RLS);
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("update selecao_envio set total = 9")), NEGADO);
    await assert.rejects(priv(b, "update selecao_envio set total = 9"), /somente insercao/);
    // a selecao de X nao aparece em Y
    assert.equal((await cliente(b, A, GY, "select 1 from selecao_envio")).length, 0);
  } finally { await b.fechar(); }
});

test("acesso_galeria: sem coluna de IP; app_cliente so insere na propria galeria (sem ler, alterar ou apagar)", async () => {
  const b = await semear();
  try {
    const cols = (await priv<{ column_name: string }>(b, "select column_name from information_schema.columns where table_name = 'acesso_galeria'")).map((c) => c.column_name);
    assert.ok(cols.length >= 7);
    assert.deepEqual(cols.filter((c) => /(^|_)ip(_|$)|address|endereco|user_agent|geo/i.test(c)), [], "acesso_galeria nao pode guardar IP/endereco");
    const ins = (e: string, g: string, tipo: string, canal = "web") => b.comGaleria(e, g, (tx) => tx.executar(
      "insert into acesso_galeria(estudio_id, galeria_id, tipo, canal, aparelho_id) values ($1, $2, $3, $4, 'aparelho-123')", [e, g, tipo, canal]));
    await ins(A, GX, "abriu_link");
    await ins(A, GX, "print_detectado", "app_android"); // aceito pelo banco (preparacao do app); nenhuma rota web grava
    await assert.rejects(ins(A, GX, "tipo_inventado"), /check|violates/i);
    await assert.rejects(ins(A, GX, "abriu_link", "satelite"), /check|violates/i);
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into acesso_galeria(estudio_id, galeria_id, tipo, aparelho_id) values ($1, $2, 'abriu_link', 'aparelho-123')", [A, GY])), RLS);
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into acesso_galeria(estudio_id, galeria_id, tipo, aparelho_id) values ($1, $2, 'abriu_link', 'aparelho-123')", [B, GB])), RLS);
    await assert.rejects(b.comGaleria(A, GX, (tx) => tx.executar("insert into acesso_galeria(estudio_id, galeria_id, tipo, aparelho_id) values ($1, $2, 'abriu_link', 'aparelho-123')", [B, GX])), RLS);
    await assert.rejects(cliente(b, A, GX, "select * from acesso_galeria"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "update acesso_galeria set tipo = 'abriu_link'"), NEGADO);
    await assert.rejects(cliente(b, A, GX, "delete from acesso_galeria"), NEGADO);
    // o fotografo le so o proprio estudio, e nao altera
    assert.equal((await b.comEstudio(A, (tx) => tx.consultar("select 1 from acesso_galeria"))).length, 2);
    assert.equal((await b.comEstudio(B, (tx) => tx.consultar("select 1 from acesso_galeria"))).length, 0);
    await assert.rejects(b.comEstudio(A, (tx) => tx.consultar("update acesso_galeria set tipo = 'abriu_foto'")), NEGADO);
    await assert.rejects(b.comEstudio(A, (tx) => tx.consultar("delete from acesso_galeria")), NEGADO);
    await assert.rejects(b.comEstudio(A, (tx) => tx.consultar("insert into acesso_galeria(galeria_id, tipo, aparelho_id) values ('galeria-x', 'abriu_link', 'aparelho-123')")), NEGADO);
  } finally { await b.fechar(); }
});

test("acesso_galeria recusa UPDATE, DELETE e TRUNCATE ate para o dono do banco (gatilhos), mesmo vazio de efeito", async () => {
  const b = await semear();
  try {
    await priv(b, "insert into acesso_galeria(estudio_id, galeria_id, tipo, aparelho_id) values ($1, $2, 'viu_galeria', 'aparelho-123')", [A, GX]);
    await assert.rejects(priv(b, "update acesso_galeria set tipo = 'abriu_foto'"), /somente insercao/);
    await assert.rejects(priv(b, "delete from acesso_galeria"), /somente insercao/);
    await assert.rejects(script(b, "truncate acesso_galeria"), /somente insercao/);
    await assert.rejects(script(b, "truncate acesso_galeria cascade"), /somente insercao/);
    assert.equal((await priv(b, "select 1 from acesso_galeria")).length, 1, "a linha continua la");
    // controle: um gatilho removido deixaria alterar (prova que e o gatilho que protege o dono)
    await script(b, "drop trigger acesso_galeria_sem_alteracao on acesso_galeria");
    await priv(b, "update acesso_galeria set tipo = 'abriu_foto'");
    assert.equal((await priv<{ tipo: string }>(b, "select tipo from acesso_galeria"))[0].tipo, "abriu_foto");
  } finally { await b.fechar(); }
});

// ---------------------------------------------------------------------------------------------
// Funcoes SECURITY DEFINER: link, codigo, sessao
// ---------------------------------------------------------------------------------------------
const TOKEN_H = "1".repeat(64);
const CODIGO_OK = "c".repeat(64);
const CODIGO_RUIM = "d".repeat(64);
const SESSAO_1 = "5".repeat(64);
// 0022: limites FIXOS no banco (5 erros por bloqueio, 3 bloqueios revogam o link); o chamador so informa a validade da sessao e a duracao do bloqueio
const criarSessao = (b: Banco, o: Partial<{ token: string; codigo: string | null; sessao: string; bloqSeg: number; validade: number }> = {}) =>
  b.semEstudio((tx) => tx.consultar<{ resultado: string; estudio_id: string | null; galeria_id: string | null; expira_em: Date | null; bloqueio_fim: Date | null }>(
    "select * from sessao_cliente_criar($1, $2, $3, 'aparelho-web-1', 'web', $4, $5)",
    [o.token ?? TOKEN_H, o.codigo === undefined ? CODIGO_OK : o.codigo, o.sessao ?? SESSAO_1, o.validade ?? 604800, o.bloqSeg ?? 900]));

async function comLink(opts: { exigeCodigo?: boolean; linkDias?: number } = {}): Promise<Banco> {
  const b = await semear();
  await priv(b, "update galeria set exige_codigo = $1 where id = $2", [opts.exigeCodigo ?? true, GX]);
  await priv(b, `insert into galeria_link(id, estudio_id, galeria_id, token_hash, codigo_hash, expira_em, criado_por, criado_em)
    values ('link-1', $1, $2, $3, $4, now() + make_interval(days => $5), 'usuaria-a', now() - interval '1 minute')`, [A, GX, TOKEN_H, CODIGO_OK, opts.linkDias ?? 30]);
  return b;
}

test("galeria_link_localizar: devolve so ids; inexistente, vencido, revogado e galeria nao publicada dao o MESMO resultado (nenhuma linha)", async () => {
  const b = await comLink();
  try {
    const achar = (t: string) => b.semEstudio((tx) => tx.consultar<Record<string, unknown>>("select * from galeria_link_localizar($1)", [t]));
    const [ok] = await achar(TOKEN_H);
    assert.deepEqual({ ...ok, bloqueado_ate: null }, { link_id: "link-1", estudio_id: A, galeria_id: GX, exige_codigo: true, bloqueado_ate: null });
    assert.deepEqual(Object.keys(ok).sort(), ["bloqueado_ate", "estudio_id", "exige_codigo", "galeria_id", "link_id"], "nenhum resumo/segredo na resposta");
    const aleatorio = await achar("9".repeat(64));
    assert.deepEqual(aleatorio, []);
    await priv(b, "update galeria_link set revogado_em = now() where id = 'link-1'");
    assert.deepEqual(await achar(TOKEN_H), [], "revogado = igual a inexistente");
    await priv(b, "update galeria_link set revogado_em = null, expira_em = now() - interval '1 second' where id = 'link-1'");
    assert.deepEqual(await achar(TOKEN_H), [], "vencido = igual a inexistente");
    await priv(b, "update galeria_link set expira_em = now() + interval '1 day' where id = 'link-1'");
    assert.equal((await achar(TOKEN_H)).length, 1);
    await priv(b, "update galeria set estado = 'despublicada' where id = $1", [GX]);
    assert.deepEqual(await achar(TOKEN_H), [], "galeria despublicada");
  } finally { await b.fechar(); }
});

test("sessao_cliente_criar: codigo certo cria a sessao; expira no maximo junto com o link; token invalido nao cria", async () => {
  const b = await comLink({ linkDias: 2 });
  try {
    assert.equal((await criarSessao(b, { token: "9".repeat(64) }))[0].resultado, "invalido");
    assert.equal((await priv(b, "select 1 from sessao_cliente")).length, 0, "nenhuma sessao criada para token invalido");
    assert.equal((await criarSessao(b, { codigo: null }))[0].resultado, "codigo_errado", "codigo ausente conta como erro");
    assert.equal((await criarSessao(b, { codigo: CODIGO_RUIM }))[0].resultado, "codigo_errado");
    assert.equal((await priv(b, "select 1 from sessao_cliente")).length, 0, "nenhuma sessao criada com codigo errado");
    const [r] = await criarSessao(b, { validade: 7 * 86400 });
    assert.equal(r.resultado, "ok");
    assert.deepEqual([r.estudio_id, r.galeria_id], [A, GX]);
    const [linha] = await priv<{ expira_em: Date; link_expira: Date; ok: boolean }>(b, `select s.expira_em, l.expira_em as link_expira, s.expira_em <= l.expira_em as ok
      from sessao_cliente s join galeria_link l on l.id = s.link_id`);
    assert.equal(linha.ok, true, "sessao (7 dias) nunca depois do link (2 dias)");
    assert.equal(+linha.expira_em, +linha.link_expira);
    assert.equal((await priv<{ t: number }>(b, "select tentativas_codigo as t from galeria_link"))[0].t, 0, "acerto zera o contador");
    // validade normal (7 dias) dentro do link de 30 dias
    await priv(b, "delete from sessao_cliente");
    await priv(b, "update galeria_link set expira_em = now() + interval '30 days'");
    await criarSessao(b, { validade: 7 * 86400 });
    const [d] = await priv<{ dias: number }>(b, "select round(extract(epoch from (expira_em - now())) / 86400)::int as dias from sessao_cliente");
    assert.equal(d.dias, 7);
    // parametros absurdos sao recusados
    await assert.rejects(criarSessao(b, { sessao: "6".repeat(64), bloqSeg: 10 }), /parametros invalidos/, "bloqueio menor que 60 s (minimo fixo no banco)");
    await assert.rejects(criarSessao(b, { sessao: "6".repeat(64), bloqSeg: 86401 }), /parametros invalidos/);
    await assert.rejects(criarSessao(b, { sessao: "6".repeat(64), validade: 10 }), /parametros invalidos/);
    // sessao com id fora do formato e recusada pelo banco
    await assert.rejects(criarSessao(b, { sessao: "nao-e-hash" }), /check|violates/i);
  } finally { await b.fechar(); }
});

test("sessao_cliente_criar: tentativa e CONTADA antes de comparar; 5o erro bloqueia; bloqueio vale ate para o codigo certo; teto de bloqueios revoga o link", async () => {
  const b = await comLink();
  try {
    for (let i = 1; i <= 4; i++) {
      assert.equal((await criarSessao(b, { codigo: CODIGO_RUIM }))[0].resultado, "codigo_errado");
      assert.equal((await priv<{ t: number }>(b, "select tentativas_codigo as t from galeria_link"))[0].t, i);
    }
    const quinto = (await criarSessao(b, { codigo: CODIGO_RUIM }))[0];
    assert.equal(quinto.resultado, "bloqueou", "5o erro: este erro acionou o bloqueio");
    assert.deepEqual([quinto.estudio_id, quinto.galeria_id], [A, GX], "a rota recebe o estudio/galeria para registrar 'codigo_errado'");
    assert.ok(quinto.bloqueio_fim && quinto.bloqueio_fim > new Date());
    const [l1] = await priv<{ b: boolean; n: number; t: number; rev: boolean }>(b, "select bloqueado_ate > now() as b, bloqueios_total as n, tentativas_codigo as t, revogado_em is not null as rev from galeria_link");
    assert.deepEqual(l1, { b: true, n: 1, t: 0, rev: false });
    // bloqueado: ate o codigo CERTO e recusado e nenhuma sessao nasce
    assert.equal((await criarSessao(b, { codigo: CODIGO_OK }))[0].resultado, "bloqueado", "ja bloqueado: nao conta de novo");
    assert.equal((await priv(b, "select 1 from sessao_cliente")).length, 0);
    assert.equal((await priv<{ t: number }>(b, "select tentativas_codigo as t from galeria_link"))[0].t, 0, "bloqueado nao acumula tentativas");
    assert.equal((await b.semEstudio((tx) => tx.consultar<{ bloqueado_ate: Date }>("select * from galeria_link_localizar($1)", [TOKEN_H])))[0].bloqueado_ate > new Date(), true);
    // fim do bloqueio: o codigo certo volta a valer; outro ciclo de erros eleva o contador de bloqueios; o 3o revoga o link
    for (let ciclo = 2; ciclo <= 3; ciclo++) {
      await priv(b, "update galeria_link set bloqueado_ate = now() - interval '1 second'");
      for (let i = 0; i < 5; i++) await criarSessao(b, { codigo: CODIGO_RUIM });
      assert.equal((await priv<{ n: number }>(b, "select bloqueios_total as n from galeria_link"))[0].n, ciclo);
    }
    assert.equal((await priv<{ rev: boolean }>(b, "select revogado_em is not null as rev from galeria_link"))[0].rev, true, "3o bloqueio revoga o link");
    await priv(b, "update galeria_link set bloqueado_ate = null");
    assert.equal((await criarSessao(b, { codigo: CODIGO_OK }))[0].resultado, "invalido", "link revogado nao abre nem com o codigo certo");
  } finally { await b.fechar(); }
});

test("sessao_cliente_criar sem exigir codigo: cria direto; o codigo e ignorado", async () => {
  const b = await comLink({ exigeCodigo: false });
  try {
    assert.equal((await criarSessao(b, { codigo: null }))[0].resultado, "ok");
  } finally { await b.fechar(); }
});

test("sessao_cliente_localizar e _tocar: link revogado ou vencido derruba a sessao na hora; renovar nunca passa do fim do link", async () => {
  const b = await comLink({ linkDias: 3 });
  try {
    await criarSessao(b);
    const achar = (e: string = A, g: string = GX) => b.comGaleria(e, g, (tx) => tx.consultar<Record<string, unknown>>("select * from sessao_cliente_da_galeria($1)", [SESSAO_1]));
    const tocar = (e: string = A, g: string = GX, seg = 604800) => b.comGaleria(e, g, (tx) => tx.consultar<{ r: boolean }>("select sessao_cliente_renovar($1, $2) as r", [SESSAO_1, seg]));
    const [s] = await achar();
    assert.deepEqual({ e: s.estudio_id, g: s.galeria_id, l: s.link_id, a: s.aparelho_id, c: s.canal }, { e: A, g: GX, l: "link-1", a: "aparelho-web-1", c: "web" });
    assert.deepEqual((await b.semEstudio((tx) => tx.consultar("select * from sessao_cliente_localizar($1)", ["f".repeat(64)]))), []);
    // 0022: a versao de descoberta (app_rls, antes de saber a galeria) acha a mesma sessao; a de dentro de comGaleria so reconhece a galeria da transacao
    assert.deepEqual((await b.semEstudio((tx) => tx.consultar<{ estudio_id: string; galeria_id: string }>("select estudio_id, galeria_id from sessao_cliente_localizar($1)", [SESSAO_1])))[0], { estudio_id: A, galeria_id: GX });
    assert.deepEqual(await achar(A, GY), [], "sessao da galeria X NAO e reconhecida dentro da galeria Y (mesmo estudio)");
    assert.equal((await tocar(A, GY))[0].r, false, "nem renovada por Y");
    assert.deepEqual(await achar(B, GX), [], "nem dentro de outro estudio");
    // renovar: 7 dias pedidos, mas o link acaba em 3
    assert.equal((await tocar())[0].r, true);
    const [x] = await priv<{ ok: boolean }>(b, "select s.expira_em <= l.expira_em as ok from sessao_cliente s join galeria_link l on l.id = s.link_id");
    assert.equal(x.ok, true);
    await assert.rejects(tocar(A, GX, 5), /validade da sessao invalida/);
    // revogar o link derruba a sessao
    await priv(b, "update galeria_link set revogado_em = now()");
    assert.deepEqual(await achar(), []);
    assert.equal((await tocar())[0].r, false);
    // encerrar (troca de sessao no aparelho): so por app_rls, so o id exato
    await priv(b, "update galeria_link set revogado_em = null");
    assert.equal((await b.semEstudio((tx) => tx.consultar<{ r: boolean }>("select sessao_cliente_encerrar($1) as r", ["0".repeat(64)])))[0].r, false);
    assert.equal((await b.semEstudio((tx) => tx.consultar<{ r: boolean }>("select sessao_cliente_encerrar($1) as r", [SESSAO_1])))[0].r, true);
    assert.equal((await priv(b, "select 1 from sessao_cliente")).length, 0);
    await criarSessao(b, {});
    await priv(b, "update galeria_link set revogado_em = now()");
    // link vencido tambem
    await priv(b, "update galeria_link set revogado_em = null");
    assert.equal((await achar()).length, 1);
    await priv(b, "update galeria_link set expira_em = now() - interval '1 second', criado_em = now() - interval '1 day'");
    assert.deepEqual(await achar(), []);
    // sessao vencida (inatividade)
    await priv(b, "update galeria_link set expira_em = now() + interval '1 day'");
    await priv(b, "update sessao_cliente set expira_em = now() - interval '1 second'");
    assert.deepEqual(await achar(), []);
  } finally { await b.fechar(); }
});

test("cota_estudio: app_rls le e so atualiza usado/reservado; nao cria nem altera parametros; check de excesso", async () => {
  const b = await semear();
  try {
    await priv(b, "insert into cota_estudio(estudio_id, cota_base_bytes) values ($1, 1000), ($2, 2000) on conflict (estudio_id) do update set cota_base_bytes = excluded.cota_base_bytes, excedente_bytes = 0", [A, B]);
    assert.equal((await b.comEstudio(A, (tx) => tx.consultar("select * from cota_estudio"))).length, 1);
    assert.equal((await b.comEstudio(A, (tx) => tx.consultar("update cota_estudio set usado_bytes = 10 returning 1 as x"))).length, 1);
    await assert.rejects(b.comEstudio(A, (tx) => tx.consultar("update cota_estudio set cota_base_bytes = 99999999")), NEGADO);
    await assert.rejects(b.comEstudio(A, (tx) => tx.consultar("update cota_estudio set excedente_bytes = 99999999")), NEGADO);
    await assert.rejects(b.comEstudio(A, (tx) => tx.consultar("insert into cota_estudio(estudio_id, cota_base_bytes) values ('x', 1)")), NEGADO);
    await assert.rejects(b.comEstudio(A, (tx) => tx.consultar("delete from cota_estudio")), NEGADO);
    await assert.rejects(b.comEstudio(A, (tx) => tx.consultar("update cota_estudio set usado_bytes = 5000")), /check|violates/i);
    assert.equal((await b.comEstudio(A, (tx) => tx.consultar("update cota_estudio set usado_bytes = 1 where estudio_id = $1 returning 1 as x", [B]))).length, 0, "nao mexe na cota de B");
  } finally { await b.fechar(); }
});

test("texto_marca nao aceita CPF; galeria nao encerrada e unica por ensaio; links e galerias respeitam o estudio (chave composta)", async () => {
  const b = await semear();
  try {
    const nova = (id: string, marca: string, ensaio: string, estado = "rascunho", cli = "cli-a") => priv(b,
      "insert into galeria(id, estudio_id, ensaio_id, cliente_id, titulo, estado, texto_marca) values ($1, $2, $3, $4, 't', $5, $6)", [id, A, ensaio, cli, estado, marca]);
    await assert.rejects(nova("g1", "Maria 123.456.789-09", "ens-x", "encerrada"), /check|violates/i);
    await assert.rejects(nova("g1", "12345678909", "ens-x", "encerrada"), /check|violates/i);
    await assert.rejects(nova("g1", "x".repeat(81), "ens-x", "encerrada"), /check|violates/i);
    await assert.rejects(nova("g1", "Outra", "ens-x"), /unique|duplicate/i, "ja existe galeria ativa para o ensaio");
    await nova("g1", "Maria Ficticia", "ens-x", "encerrada"); // encerrada nao conta
    await assert.rejects(nova("g2", "Maria", "ens-b", "rascunho", "cli-b"), /foreign key|violates/i, "ensaio/cliente de outro estudio");
    await assert.rejects(priv(b, "insert into foto(estudio_id, galeria_id, nome_exibicao, largura, altura, semente_marca) values ($1, $2, 'n', 1, 1, 1)", [A, GB]), /foreign key|violates/i);
    await assert.rejects(priv(b, "insert into objeto(id, estudio_id, galeria_id, foto_id, variante, bytes_reservados) values ('nao-uuid', $1, $2, 'foto-x1', 'previa', 1)", [A, GX]), /check|violates/i);
    await assert.rejects(priv(b, "insert into objeto(id, estudio_id, galeria_id, foto_id, variante, bytes_reservados) values ($1, $2, $3, 'foto-x1', 'previa', 1)", [uid(99), A, GY]), /foreign key|violates/i, "foto de X nao vira objeto de Y");
  } finally { await b.fechar(); }
});

// ---------------------------------------------------------------------------------------------
// Criterio 5: comGaleria aborta se o papel ou qualquer GUC mudar dentro da transacao
// ---------------------------------------------------------------------------------------------
test("comGaleria: define os dois GUCs ANTES do papel; ids invalidos recusados antes de qualquer consulta", async () => {
  const b = await semear();
  try {
    let chamou = false;
    for (const ruim of ["", "   ", undefined, null, 5] as unknown[]) {
      await assert.rejects(b.comGaleria(ruim as string, GX, async () => { chamou = true; }), /estudioId/);
      await assert.rejects(b.comGaleria(A, ruim as string, async () => { chamou = true; }), /galeriaId/);
    }
    assert.equal(chamou, false);
    // erro dentro da transacao desfaz tudo
    await assert.rejects(b.comGaleria(A, GX, async (tx) => {
      await tx.executar("insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, 'foto-x2')", [A, GX]);
      throw new Error("falha proposital");
    }), /falha proposital/);
    assert.deepEqual(await ids(b, A, GX, "favorito"), ["foto-x1"]);
  } finally { await b.fechar(); }
});

test("comGaleria ABORTA se o papel mudar, se app.estudio_id mudar ou se app.galeria_id mudar dentro da transacao (banco real)", async () => {
  const b = await semear();
  try {
    // funcoes propositalmente maliciosas (so o teste as cria, como superusuario, e libera EXECUTE a app_cliente)
    await script(b, `
      create function public.troca_galeria() returns int language plpgsql security definer as $f$ begin perform set_config('app.galeria_id','galeria-y',true); return 1; end $f$;
      create function public.troca_estudio() returns int language plpgsql security definer as $f$ begin perform set_config('app.estudio_id','estudio-b',true); return 1; end $f$;
      create function public.limpa_galeria() returns int language plpgsql security definer as $f$ begin perform set_config('app.galeria_id','',true); return 1; end $f$;
      create function public.sobe_papel() returns int language plpgsql as $f$ begin set local role app_rls; return 1; end $f$;
      grant execute on function public.troca_galeria(), public.troca_estudio(), public.limpa_galeria(), public.sobe_papel() to app_cliente;`);
    for (const [fn, msg] of [["troca_galeria", /app\.galeria_id\) mudou/], ["troca_estudio", /app\.estudio_id\) mudou/], ["limpa_galeria", /app\.galeria_id\) mudou/], ["sobe_papel", /permission denied to set role|app_rls/]] as const) {
      let leu: unknown;
      await assert.rejects(b.comGaleria(A, GX, async (tx) => {
        await tx.consultar(`select public.${fn}()`);
        leu = await tx.consultar("select * from foto"); // nunca deve devolver linhas apos a troca
      }), msg, fn);
      assert.equal(leu, undefined, `${fn}: dados devolvidos apos a troca`);
    }
    // a transacao que abortou nao deixa estado para a proxima chamada
    assert.deepEqual(await ids(b, A, GX, "foto"), ["foto-x1", "foto-x2"]);
  } finally { await b.fechar(); }
});

test("protegerExecutor com papel esperado: app_cliente x app_rls trocados, GUC alterado e papel invalido (casos negativos propositais, executor simulado)", async () => {
  const mk = (estado: { u: string; e: string; g: string }) => ({
    estado,
    bruto: {
      async consultar(sql: string) {
        if (/current_user/.test(sql)) return [{ u: estado.u, s: "postgres", e: estado.e, g: estado.g }] as never;
        if (/muda_galeria/.test(sql)) estado.g = "galeria-y";
        if (/muda_estudio/.test(sql)) estado.e = "estudio-b";
        if (/muda_papel/.test(sql)) estado.u = "app_rls";
        if (/muda_papel_postgres/.test(sql)) estado.u = "postgres";
        return [] as never;
      },
      async executar() {},
    } as ExecutorSql,
  });
  // normal: nenhum erro
  const ok = mk({ u: "app_cliente", e: A, g: GX });
  const exOk = protegerExecutor(ok.bruto, A, { papel: "app_cliente", galeriaId: GX });
  await exOk.consultar("select 1");
  // sessao no papel errado para o esperado: recusado ja no 1o comando
  const errado = mk({ u: "app_rls", e: A, g: GX });
  await assert.rejects(protegerExecutor(errado.bruto, A, { papel: "app_cliente", galeriaId: GX }).consultar("select 1"), /papel da sessao mudou/);
  const errado2 = mk({ u: "app_cliente", e: A, g: GX });
  await assert.rejects(protegerExecutor(errado2.bruto, A).consultar("select 1"), /papel da sessao mudou/, "sem opcoes o papel esperado continua app_rls");
  // mudancas durante a transacao
  for (const [marca, esperado] of [["muda_galeria", /galeria da sessao/], ["muda_estudio", /estudio da sessao/], ["muda_papel", /papel da sessao mudou/], ["muda_papel_postgres", /papel da sessao mudou/]] as const) {
    const m = mk({ u: "app_cliente", e: A, g: GX });
    const ex = protegerExecutor(m.bruto, A, { papel: "app_cliente", galeriaId: GX });
    await ex.consultar("select 1");
    await assert.rejects(ex.consultar(`select '${marca}'`), esperado, marca);
    await assert.rejects(ex.executar("select 1"), /Violacao de isolamento/, `${marca}: depois da violacao nada mais executa`);
  }
  // app_rls tambem passa a vigiar app.galeria_id
  const rls = mk({ u: "app_rls", e: A, g: "" });
  const exRls = protegerExecutor(rls.bruto, A);
  await exRls.consultar("select 1");
  await assert.rejects(exRls.consultar("select 'muda_galeria'"), /galeria da sessao/);
  // configuracao invalida
  assert.throws(() => protegerExecutor(ok.bruto, A, { papel: "postgres" }), /papel esperado invalido/);
  assert.throws(() => protegerExecutor(ok.bruto, A, { papel: "app_cliente" }), /galeriaId obrigatorio/);
});

test("trava de texto vale tambem em comGaleria (SET ROLE, set_config, ';', funcoes de SQL dinamico)", async () => {
  const b = await semear();
  try {
    for (const sql of ["set local role app_rls", "reset role", "set role postgres", "select set_config('app.galeria_id','galeria-y',true)", "select 1; select 2",
      "select query_to_xml('select * from cliente', true, false, '')", "do $$ begin null; end $$", "select 1 from foto; set role postgres"]) {
      await assert.rejects(b.comGaleria(A, GX, (tx) => tx.consultar(sql)), /Comando recusado/, sql);
    }
  } finally { await b.fechar(); }
});
