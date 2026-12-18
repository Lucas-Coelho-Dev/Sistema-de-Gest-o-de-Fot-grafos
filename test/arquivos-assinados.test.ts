// G02 (TSK-0054): rota /arquivos/<token> ponta a ponta no manipulador (sem rede), com banco real (PGlite), sessoes reais da
// cliente (sessao_cliente_criar) e da fotografa (login), relogio simulado e armazenamento espionado.
// Regra do teste: toda negacao devolve 404 IGUAL e o armazenamento NAO e consultado (nada e lido de disco).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { Autenticacao, gerarToken, resumoToken } from "../src/nucleo/autenticacao.ts";
import { criarManipulador } from "../src/nucleo/manipulador.ts";
import { ArmazenamentoMemoria } from "../src/nucleo/armazenamento-memoria.ts";
import type { ArmazenamentoObjetos } from "../src/nucleo/armazenamento.ts";
import { ChavesLinks, assinarLink, type TipoSessao, type Variante } from "../src/nucleo/links-assinados.ts";
import { COOKIE_CLIENTE } from "../src/web/arquivos.ts";
import { COOKIE } from "../src/web/rotas-auth.ts";
import { fluxoDe, lerTudo, uuid } from "./contrato-armazenamento.ts";
import { jpegSintetico } from "./jpeg-sintetico.ts";

const PORTA = 4331;
const ORIGEM = `http://127.0.0.1:${PORTA}`;
const SEGREDO = new Uint8Array(32).map((_, i) => (i * 11 + 3) & 255); // FICTICIO
const T0 = new Date("2027-01-10T12:00:00.000Z");

// objetos: [numero, galeria (X/Y/B), foto, variante]
const OBJETOS: Array<[number, "X" | "Y" | "B", string, Variante]> = [
  [1, "X", "foto-x1", "previa"], [2, "X", "foto-x1", "miniatura"], [3, "X", "foto-x1", "alta"], [4, "X", "foto-x2", "previa"],
  [5, "Y", "foto-y1", "previa"], [6, "B", "foto-b1", "previa"],
];
// a alta (objeto 3) e servida pela limpeza de GPS (G17-08), que exige um JPEG de verdade: estrutura minima, 64 bytes, sem metadados
const conteudo = (n: number) => (n === 3 ? jpegSintetico({ largura: 10, altura: 10, bytes: 64, semente: 3 }) : new Uint8Array(64).map((_, i) => (n * 31 + i) & 255));

async function montar() {
  const banco = await BancoPGlite.abrir();
  await banco.migrar(lerMigracoes());
  const auth = new Autenticacao(banco, { iteracoes: 1000 });
  const A = await auth.criarEstudio("Estudio Ficticio A");
  const B = await auth.criarEstudio("Estudio Ficticio B");
  const uA = await auth.criarUsuario(A, { email: "ana.teste@exemplo.test", nome: "Ana Teste", senha: "Senha-Ficticia-A-123" });
  await auth.criarUsuario(B, { email: "bia.teste@exemplo.test", nome: "Bia Teste", senha: "Senha-Ficticia-B-456" });
  const loginA = await auth.login("ana.teste@exemplo.test", "Senha-Ficticia-A-123");
  const loginB = await auth.login("bia.teste@exemplo.test", "Senha-Ficticia-B-456");
  assert.ok(loginA.ok && loginB.ok);
  const tokenFotografaA = (loginA as { token: string }).token;
  const tokenFotografaB = (loginB as { token: string }).token;
  const priv = <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => banco.transacaoPrivilegiada((tx) => tx.consultar<T>(sql, p));
  const G = { X: "galeria-x", Y: "galeria-y", B: "galeria-b" };
  const EST = { X: A, Y: A, B };
  for (const [e, cli] of [[A, "cli-a"], [B, "cli-b"]] as const) {
    await priv("insert into cliente(id, estudio_id, nome, whatsapp) values ($1, $2, 'Cliente Ficticia', '5511999990001')", [cli, e]);
  }
  for (const k of ["X", "Y", "B"] as const) {
    const cli = k === "B" ? "cli-b" : "cli-a";
    await priv(`insert into ensaio(id, estudio_id, cliente_id, tipo, inicio, fim, duracao_min, local_tipo) values ($1, $2, $3, 'familia', now(), now() + interval '1 hour', 60, 'estudio')`, [`ens-${k}`, EST[k], cli]);
    await priv(`insert into galeria(id, estudio_id, ensaio_id, cliente_id, titulo, estado, texto_marca, exige_codigo, previas_expira_em)
      values ($1, $2, $3, $4, $5, 'publicada', 'Cliente Ficticia', false, now() + interval '30 days')`, [G[k], EST[k], `ens-${k}`, cli, `Galeria ${k}`]);
  }
  for (const f of [["foto-x1", "X"], ["foto-x2", "X"], ["foto-y1", "Y"], ["foto-b1", "B"]] as const) {
    await priv("insert into foto(id, estudio_id, galeria_id, nome_exibicao, largura, altura, semente_marca, estado, entregue) values ($1, $2, $3, 'x.jpg', 2048, 1365, 1, 'pronta', $4)",
      [f[0], EST[f[1]], G[f[1]], f[0] === "foto-x1"]);
  }
  const memoria = new ArmazenamentoMemoria();
  for (const [n, k, foto, variante] of OBJETOS) {
    await memoria.reservar(uuid(n), 1000);
    await memoria.gravar(uuid(n), fluxoDe(conteudo(n)));
    await priv(`insert into objeto(id, estudio_id, galeria_id, foto_id, variante, bytes_reservados, bytes, sha256, estado) values ($1, $2, $3, $4, $5, 1000, 64, $6, 'gravado')`,
      [uuid(n), EST[k], G[k], foto, variante, "a".repeat(64)]);
  }
  // links e sessoes de cliente (sem codigo)
  let seq = 0;
  const novaSessao = async (k: "X" | "Y" | "B") => {
    seq++;
    const linkId = `link-${k}-${seq}`;
    const usuarioCriador = k === "B" ? "ub" : "ua";
    void usuarioCriador;
    const criador = (await priv<{ id: string }>("select id from usuario where estudio_id = $1 limit 1", [EST[k]]))[0].id;
    await priv(`insert into galeria_link(id, estudio_id, galeria_id, token_hash, expira_em, criado_por, criado_em) values ($1, $2, $3, $4, now() + interval '30 days', $5, now() - interval '1 minute')`,
      [linkId, EST[k], G[k], (await resumoToken(`link-${linkId}`)), criador]);
    const cookie = gerarToken();
    const hashLink = await resumoToken(`link-${linkId}`);
    const hashSessao = await resumoToken(cookie);
    const r = await banco.semEstudio((tx) => tx.consultar<{ resultado: string }>(
      "select * from sessao_cliente_criar($1, null, $2, 'aparelho-teste-1', 'web', 604800, 900)", [hashLink, hashSessao]));
    assert.equal(r[0].resultado, "ok");
    return { cookie, id: await resumoToken(cookie), linkId };
  };
  const sX = await novaSessao("X");
  const sX2 = await novaSessao("X"); // outro aparelho da mesma galeria
  const sY = await novaSessao("Y");
  const sB = await novaSessao("B");

  const relogio = { t: new Date(T0) };
  const chaves = await ChavesLinks.derivar(SEGREDO);
  const lidos: string[] = [];
  const espiao: ArmazenamentoObjetos = {
    reservar: (c, n) => memoria.reservar(c, n), gravar: (c, f) => memoria.gravar(c, f), tamanhoReal: (c) => memoria.tamanhoReal(c), excluir: (c) => memoria.excluir(c),
    ler: (c) => { lidos.push(c); return memoria.ler(c); },
  };
  const manipulador = criarManipulador({ porta: PORTA, autenticacao: auth, banco, arquivos: { armazenamento: espiao, chaves, agora: () => relogio.t } });
  const pedir = (caminho: string, o: { cookie?: string; metodo?: string; host?: string } = {}) => {
    const headers: Record<string, string> = { host: o.host ?? `127.0.0.1:${PORTA}` };
    if (o.cookie) headers.cookie = o.cookie;
    return manipulador(new Request(`${ORIGEM}${caminho}`, { method: o.metodo ?? "GET", headers }));
  };
  const emitir = (d: { estudioId: string; galeriaId: string; objetoId: string; variante: Variante; tipo: TipoSessao; sessaoId: string }, validadeSeg = 300) =>
    assinarLink(chaves, { ...d, validadeSeg }, relogio.t);
  const ck = (s: { cookie: string }) => `${COOKIE_CLIENTE}=${s.cookie}`;
  const cliente = (n: number, k: "X" | "Y" | "B", s: { id: string }, variante: Variante, validade?: number) =>
    emitir({ estudioId: EST[k], galeriaId: G[k], objetoId: uuid(n), variante, tipo: "cliente", sessaoId: s.id }, validade);
  return { banco, auth, A, B, G, EST, priv, pedir, emitir, cliente, ck, relogio, lidos, chaves, memoria, sX, sX2, sY, sB, tokenFotografaA, tokenFotografaB, uA, ckFotografa: (t: string) => `${COOKIE}=${t}` };
}
type App = Awaited<ReturnType<typeof montar>>;

async function negado(app: App, caminho: string, cookie: string | undefined, rotulo: string) {
  const antes = app.lidos.length;
  const r = await app.pedir(caminho, { cookie });
  const corpo = await r.text();
  assert.equal(r.status, 404, `${rotulo}: esperado 404, veio ${r.status}`);
  assert.equal(corpo, "Nao encontrado.", `${rotulo}: corpo uniforme`);
  assert.equal(r.headers.get("cache-control"), "no-store", `${rotulo}: negacao nunca e cacheada`);
  assert.equal(app.lidos.length, antes, `${rotulo}: o armazenamento foi consultado numa negacao`);
}

test("cliente: abre a propria previa com bytes exatos e cabecalhos de seguranca (image/jpeg fixo, nosniff, CSP sandbox, private com max-age <= validade)", async () => {
  const app = await montar();
  try {
    const t = await app.cliente(1, "X", app.sX, "previa", 120);
    const r = await app.pedir(`/arquivos/${t}`, { cookie: app.ck(app.sX) });
    assert.equal(r.status, 200);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), conteudo(1));
    const h = (n: string) => r.headers.get(n);
    assert.equal(h("content-type"), "image/jpeg");
    assert.equal(h("x-content-type-options"), "nosniff");
    assert.match(h("content-security-policy") ?? "", /(^|;\s*)sandbox(\s|;|$)/);
    assert.match(h("content-security-policy") ?? "", /default-src 'none'/);
    assert.match(h("content-security-policy") ?? "", /frame-ancestors 'none'/);
    assert.equal(h("x-robots-tag"), "noindex");
    assert.equal(h("content-length"), "64");
    assert.equal(h("content-disposition"), "inline");
    assert.equal(h("vary"), "Cookie");
    const m = /^private, max-age=(\d+)$/.exec(h("cache-control") ?? "");
    assert.ok(m, `cache-control: ${h("cache-control")}`);
    assert.ok(Number(m[1]) <= 120, "max-age nao pode passar da validade do link (120 s)");
    // com o relogio andando, o max-age acompanha o que resta de validade
    app.relogio.t = new Date(T0.getTime() + 100_000);
    const r2 = await app.pedir(`/arquivos/${t}`, { cookie: app.ck(app.sX) });
    assert.equal(r2.status, 200);
    assert.ok(Number(/max-age=(\d+)/.exec(r2.headers.get("cache-control") ?? "")![1]) <= 20);
    // miniatura: mesmas regras
    const rm = await app.pedir(`/arquivos/${await app.cliente(2, "X", app.sX, "miniatura")}`, { cookie: app.ck(app.sX) });
    assert.equal(rm.status, 200);
    assert.match(rm.headers.get("cache-control") ?? "", /^private, max-age=\d+$/);
    // HEAD: mesmos cabecalhos, sem corpo
    app.relogio.t = new Date(T0);
    const rh = await app.pedir(`/arquivos/${t}`, { cookie: app.ck(app.sX), metodo: "HEAD" });
    assert.equal(rh.status, 200);
    assert.equal(rh.headers.get("content-type"), "image/jpeg");
    assert.equal((await rh.arrayBuffer()).byteLength, 0);
    // metodos que escrevem: 405
    for (const metodo of ["POST", "PUT", "DELETE", "PATCH"]) assert.equal((await app.pedir(`/arquivos/${t}`, { cookie: app.ck(app.sX), metodo })).status, 405);
  } finally { await app.banco.fechar(); }
});

test("alta: invisivel antes da liberacao; liberada e no prazo vem com no-store e Content-Disposition attachment; some apos o prazo", async () => {
  const app = await montar();
  try {
    const t = () => app.cliente(3, "X", app.sX, "alta");
    await negado(app, `/arquivos/${await t()}`, app.ck(app.sX), "alta antes da liberacao");
    const usuario = (await app.priv<{ id: string }>("select id from usuario where estudio_id = $1", [app.A]))[0].id;
    await app.priv("update galeria set entrega_liberada_em = now() - interval '1 minute', entrega_liberada_por = $2, entrega_expira_em = now() + interval '20 days' where id = $1", [app.G.X, usuario]);
    const r = await app.pedir(`/arquivos/${await t()}`, { cookie: app.ck(app.sX) });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="[A-Za-z0-9._-]+"; filename\*=UTF-8''[A-Za-z0-9%._-]+$/);
    assert.equal(r.headers.get("content-type"), "image/jpeg");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), conteudo(3));
    // outra foto (x2) nao entregue: nao existe alta dela, e a de Y nunca abre com sessao de X
    await app.priv("update galeria set entrega_expira_em = now() - interval '1 second' where id = $1", [app.G.X]);
    await negado(app, `/arquivos/${await t()}`, app.ck(app.sX), "alta apos entrega_expira_em");
    // a fotografa (sessao do painel) continua vendo a alta do proprio estudio mesmo antes da liberacao
    await app.priv("update galeria set entrega_liberada_em = null, entrega_liberada_por = null where id = $1", [app.G.X]);
    const tf = await app.emitir({ estudioId: app.A, galeriaId: app.G.X, objetoId: uuid(3), variante: "alta", tipo: "fotografa", sessaoId: await resumoToken(app.tokenFotografaA) });
    const rf = await app.pedir(`/arquivos/${tf}`, { cookie: app.ckFotografa(app.tokenFotografaA) });
    assert.equal(rf.status, 200);
    assert.equal(rf.headers.get("cache-control"), "no-store");
    assert.match(rf.headers.get("content-disposition") ?? "", /^attachment/);
  } finally { await app.banco.fechar(); }
});

test("fotografa: token do tipo 'fotografa' abre previa do proprio estudio; cookie da cliente nao serve e vice-versa; tipo de sessao vem do token", async () => {
  const app = await montar();
  try {
    const idF = await resumoToken(app.tokenFotografaA);
    const tf = await app.emitir({ estudioId: app.A, galeriaId: app.G.X, objetoId: uuid(1), variante: "previa", tipo: "fotografa", sessaoId: idF });
    const r = await app.pedir(`/arquivos/${tf}`, { cookie: app.ckFotografa(app.tokenFotografaA) });
    assert.equal(r.status, 200);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), conteudo(1));
    // cookie da cliente em token de fotografa; cookie da fotografa em token de cliente; os dois cookies juntos nao misturam
    await negado(app, `/arquivos/${tf}`, app.ck(app.sX), "cookie de cliente em token de fotografa");
    const tc = await app.cliente(1, "X", app.sX, "previa");
    await negado(app, `/arquivos/${tc}`, app.ckFotografa(app.tokenFotografaA), "cookie de fotografa em token de cliente");
    await negado(app, `/arquivos/${tc}`, undefined, "sem cookie");
    await negado(app, `/arquivos/${tf}`, undefined, "sem cookie (fotografa)");
    // fotografa de B com token de A (vinculo e estudio errados)
    await negado(app, `/arquivos/${tf}`, app.ckFotografa(app.tokenFotografaB), "fotografa de outro estudio");
    // fotografa de B com token emitido para o objeto de A, mas assinado com a sessao de B: estudio do token != estudio da sessao
    const tb = await app.emitir({ estudioId: app.A, galeriaId: app.G.X, objetoId: uuid(1), variante: "previa", tipo: "fotografa", sessaoId: await resumoToken(app.tokenFotografaB) });
    await negado(app, `/arquivos/${tb}`, app.ckFotografa(app.tokenFotografaB), "sessao de B, token dizendo estudio A");
    // fotografa de A pedindo objeto de B com estudio de B no token: sessao de A nao e de B
    const ta = await app.emitir({ estudioId: app.B, galeriaId: app.G.B, objetoId: uuid(6), variante: "previa", tipo: "fotografa", sessaoId: idF });
    await negado(app, `/arquivos/${ta}`, app.ckFotografa(app.tokenFotografaA), "fotografa de A, objeto de B");
    // fotografa de A, estudio A no token, mas objeto de B (id de B): RLS nao devolve linha
    const tc2 = await app.emitir({ estudioId: app.A, galeriaId: app.G.B, objetoId: uuid(6), variante: "previa", tipo: "fotografa", sessaoId: idF });
    await negado(app, `/arquivos/${tc2}`, app.ckFotografa(app.tokenFotografaA), "objeto de B com estudio A");
    // logout da fotografa derruba o link na hora
    await app.auth.sair(app.tokenFotografaA);
    await negado(app, `/arquivos/${tf}`, app.ckFotografa(app.tokenFotografaA), "apos logout");
  } finally { await app.banco.fechar(); }
});

test("NEGADO (cliente): 1 caractere alterado, vencido (relogio simulado), cookie/sessao diferente do vinculo, outro estudio, outra galeria, variante trocada", async () => {
  const app = await montar();
  try {
    const t = await app.cliente(1, "X", app.sX, "previa", 300);
    const c = app.ck(app.sX);
    // controle: o original abre
    assert.equal((await app.pedir(`/arquivos/${t}`, { cookie: c })).status, 200);
    // 1 caractere alterado (varias posicoes, inclusive o ultimo)
    for (const i of [0, 5, 20, t.indexOf(".") - 1, t.indexOf(".") + 1, t.length - 10, t.length - 2, t.length - 1]) {
      const ch = t[i] === "A" ? "B" : "A";
      await negado(app, `/arquivos/${t.slice(0, i) + ch + t.slice(i + 1)}`, c, `caractere ${i} alterado`);
    }
    // vencido
    app.relogio.t = new Date(T0.getTime() + 300_000);
    await negado(app, `/arquivos/${t}`, c, "vencido");
    app.relogio.t = new Date(T0);
    // cookie diferente do vinculo: outro aparelho da MESMA galeria, sessao da outra galeria, sessao de outro estudio, cookie inventado
    await negado(app, `/arquivos/${t}`, app.ck(app.sX2), "cookie de outro aparelho da mesma galeria");
    await negado(app, `/arquivos/${t}`, app.ck(app.sY), "sessao da galeria Y");
    await negado(app, `/arquivos/${t}`, app.ck(app.sB), "sessao de outro estudio");
    await negado(app, `/arquivos/${t}`, `${COOKIE_CLIENTE}=${gerarToken()}`, "cookie inventado");
    await negado(app, `/arquivos/${t}`, `${COOKIE_CLIENTE}=lixo`, "cookie com formato invalido");
    await negado(app, `/arquivos/${t}`, `${COOKIE}=${app.sX.cookie}`, "token de sessao no cookie errado (da fotografa)");
    // outro estudio / outra galeria no token, mas com o vinculo da sessao de X
    for (const [rot, d] of [
      ["estudio de B + galeria de B + objeto de B com sessao X", { estudioId: app.B, galeriaId: app.G.B, objetoId: uuid(6), variante: "previa" as Variante }],
      ["estudio de B + galeria de X", { estudioId: app.B, galeriaId: app.G.X, objetoId: uuid(1), variante: "previa" as Variante }],
      ["galeria Y (mesmo estudio) com objeto de Y e sessao X", { estudioId: app.A, galeriaId: app.G.Y, objetoId: uuid(5), variante: "previa" as Variante }],
      ["galeria X com objeto de Y", { estudioId: app.A, galeriaId: app.G.X, objetoId: uuid(5), variante: "previa" as Variante }],
      ["galeria Y com objeto de X", { estudioId: app.A, galeriaId: app.G.Y, objetoId: uuid(1), variante: "previa" as Variante }],
      ["objeto inexistente", { estudioId: app.A, galeriaId: app.G.X, objetoId: uuid(99), variante: "previa" as Variante }],
      ["variante trocada (token diz miniatura, objeto e previa)", { estudioId: app.A, galeriaId: app.G.X, objetoId: uuid(1), variante: "miniatura" as Variante }],
      ["variante alta para objeto previa", { estudioId: app.A, galeriaId: app.G.X, objetoId: uuid(1), variante: "alta" as Variante }],
    ] as const) {
      await negado(app, `/arquivos/${await app.emitir({ ...d, tipo: "cliente", sessaoId: app.sX.id })}`, c, rot);
    }
    // sessao de Y com o token da propria galeria Y funciona; a mesma sessao em objeto de X nao
    assert.equal((await app.pedir(`/arquivos/${await app.cliente(5, "Y", app.sY, "previa")}`, { cookie: app.ck(app.sY) })).status, 200);
    await negado(app, `/arquivos/${await app.cliente(1, "X", app.sY, "previa")}`, app.ck(app.sY), "sessao Y pedindo objeto de X");
  } finally { await app.banco.fechar(); }
});

test("NEGADO na proxima chamada: despublicar, previas vencidas, link revogado/vencido, sessao vencida e foto fora do estado pronto/gravado", async () => {
  const app = await montar();
  try {
    const t = await app.cliente(1, "X", app.sX, "previa", 600);
    const c = app.ck(app.sX);
    const abre = async () => (await app.pedir(`/arquivos/${t}`, { cookie: c })).status;
    assert.equal(await abre(), 200);
    await app.priv("update galeria set estado = 'despublicada' where id = $1", [app.G.X]);
    await negado(app, `/arquivos/${t}`, c, "galeria despublicada");
    await app.priv("update galeria set estado = 'publicada' where id = $1", [app.G.X]);
    assert.equal(await abre(), 200);
    await app.priv("update galeria set previas_expira_em = now() - interval '1 second' where id = $1", [app.G.X]);
    await negado(app, `/arquivos/${t}`, c, "previas vencidas");
    await app.priv("update galeria set previas_expira_em = now() + interval '1 day' where id = $1", [app.G.X]);
    assert.equal(await abre(), 200);
    await app.priv("update galeria_link set revogado_em = now() where id = $1", [app.sX.linkId]);
    await negado(app, `/arquivos/${t}`, c, "link revogado");
    await app.priv("update galeria_link set revogado_em = null where id = $1", [app.sX.linkId]);
    assert.equal(await abre(), 200);
    await app.priv("update galeria_link set expira_em = now() - interval '1 second', criado_em = now() - interval '1 day' where id = $1", [app.sX.linkId]);
    await negado(app, `/arquivos/${t}`, c, "link vencido");
    await app.priv("update galeria_link set expira_em = now() + interval '1 day' where id = $1", [app.sX.linkId]);
    assert.equal(await abre(), 200);
    await app.priv("update sessao_cliente set expira_em = now() - interval '1 second' where id = $1", [app.sX.id]);
    await negado(app, `/arquivos/${t}`, c, "sessao vencida");
    await app.priv("update sessao_cliente set expira_em = now() + interval '1 day' where id = $1", [app.sX.id]);
    assert.equal(await abre(), 200);
    await app.priv("update objeto set estado = 'excluido' where id = $1", [uuid(1)]);
    await negado(app, `/arquivos/${t}`, c, "objeto excluido");
    await app.priv("update objeto set estado = 'gravado' where id = $1", [uuid(1)]);
    await app.priv("update foto set estado = 'excluida' where id = 'foto-x1'");
    await negado(app, `/arquivos/${t}`, c, "foto excluida");
  } finally { await app.banco.fechar(); }
});

test("NEGADO: caminhos com '..', '%2e', barra invertida, C:\\, CON/NUL, ::$DATA, dupla codificacao, NUL ou chave crua (sem token) -> 404 sem tocar no armazenamento", async () => {
  const app = await montar();
  try {
    const t = await app.cliente(1, "X", app.sX, "previa");
    const c = app.ck(app.sX);
    const caminhos = [
      "/arquivos/..", "/arquivos/../.dados/banco", "/arquivos/%2e%2e", "/arquivos/%2e%2e%2f.dados%2fbanco", "/arquivos/%2E%2E/%2E%2E/", "/arquivos/..%5c..%5c.dados",
      "/arquivos/..\\..\\.dados", "/arquivos/C:%5cWindows%5cwin.ini", "/arquivos/C:\\Windows\\win.ini", "/arquivos/CON", "/arquivos/NUL", "/arquivos/COM1.jpg",
      `/arquivos/${uuid(1)}::$DATA`, `/arquivos/${uuid(1)}`, `/arquivos/${uuid(1)}.jpg`, "/arquivos/%252e%252e%252f", "/arquivos/%00", `/arquivos/${t}%00`, `/arquivos/${t}%2f..%2f..`,
      `/arquivos/${t}/extra`, `/arquivos/${t}/`, `/arquivos/${t}?x=1/../..`, `/arquivos//${t}`, `/arquivos/%2e/${t}`, `/arquivos/${t}%20`, `/arquivos/${t.toUpperCase()}`,
      `/arquivos/${t.split(".")[0]}`, "/arquivos/", "/arquivos", "/arquivos/a.b", `/arquivos/${"a".repeat(3000)}.${"b".repeat(43)}`,
    ];
    let leituras = 0;
    for (const caminho of caminhos) {
      // O URL normaliza '..' e '%2e' ANTES do despacho. Tres resultados possiveis: (a) continua sendo exatamente o link assinado
      // (so a query/ponto simples mudou) => abre o MESMO objeto; (b) fica sob /arquivos/ mas nao e o link => 404; (c) sai de /arquivos/ => nunca imagem.
      const pathname = new URL(`${ORIGEM}${caminho}`).pathname;
      const antes = app.lidos.length;
      const r = await app.pedir(caminho, { cookie: c });
      const tipo = r.headers.get("content-type");
      await r.arrayBuffer();
      if (pathname === `/arquivos/${t}`) { assert.equal(r.status, 200, caminho); leituras++; }
      else if (pathname.startsWith("/arquivos/")) { assert.equal(r.status, 404, caminho); assert.equal(app.lidos.length, antes, `${caminho}: tocou no armazenamento`); }
      else { assert.notEqual(tipo, "image/jpeg", caminho); assert.equal(app.lidos.length, antes, `${caminho}: tocou no armazenamento`); }
    }
    assert.ok(leituras >= 1 && leituras <= 3, `so formas equivalentes ao link assinado abrem (${leituras})`);
    // forma normalizada pelo URL (a travessia '..' sai do prefixo /arquivos): cai fora da rota => 404 e nunca serve .dados
    for (const caminho of ["/.dados/banco", "/.dados/objetos/" + uuid(1), "/objetos/" + uuid(1), "/arquivos/../.dados/objetos/" + uuid(1), "/%2e%2edados", "/.env", "/..%2f.env", "/arquivos%2f..%2f.dados"]) {
      const r = await app.pedir(caminho, { cookie: c });
      assert.equal(r.status, 404, caminho);
      await r.arrayBuffer();
    }
    assert.equal(app.lidos.length, leituras, "so as formas equivalentes ao link assinado leram o armazenamento");
  } finally { await app.banco.fechar(); }
});

test("tokens assinados com objeto hostil (assinatura valida, conteudo invalido) sao negados e nunca viram caminho", async () => {
  const app = await montar();
  try {
    const c = app.ck(app.sX);
    const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const bruto = async (payload: unknown) => {
      const p = b64u(new TextEncoder().encode(JSON.stringify(payload)));
      const mac = new Uint8Array(await crypto.subtle.sign("HMAC", app.chaves.links, new TextEncoder().encode(`arquivo.v1.${p}`)));
      return `${p}.${b64u(mac)}`;
    };
    const x = Math.floor(T0.getTime() / 1000) + 200;
    for (const o of ["../../.dados/banco", "..\\..\\.dados\\banco", "C:\\Windows\\win.ini", "CON", "NUL", `${uuid(1)}::$DATA`, "%2e%2e%2f", "%252e%252e", `${uuid(1)}\0`, "/etc/passwd"]) {
      await negado(app, `/arquivos/${await bruto({ v: 1, e: app.A, g: app.G.X, o, r: "previa", x, t: "c", s: "AAAA" })}`, c, `objeto ${JSON.stringify(o)}`);
    }
    // controle: o mesmo payload com objeto valido assinado SEM vinculo correto tambem e negado
    await negado(app, `/arquivos/${await bruto({ v: 1, e: app.A, g: app.G.X, o: uuid(1), r: "previa", x, t: "c", s: "AAAA" })}`, c, "vinculo invalido");
  } finally { await app.banco.fechar(); }
});

test("sem configuracao de arquivos a rota nao existe (404) e o Host estranho e recusado (421)", async () => {
  const app = await montar();
  try {
    const t = await app.cliente(1, "X", app.sX, "previa");
    const semArquivos = criarManipulador({ porta: PORTA, autenticacao: app.auth, banco: app.banco });
    const r = await semArquivos(new Request(`${ORIGEM}/arquivos/${t}`, { headers: { host: `127.0.0.1:${PORTA}`, cookie: app.ck(app.sX) } }));
    assert.equal(r.status, 404);
    assert.equal((await app.pedir(`/arquivos/${t}`, { cookie: app.ck(app.sX), host: "evil.example:80" })).status, 421);
    assert.notEqual(COOKIE_CLIENTE, COOKIE, "o cookie da cliente tem nome distinto do cookie da fotografa");
  } finally { await app.banco.fechar(); }
});

test("a rota /arquivos e a unica excecao declarada: grupo proprio no registro, caminho so por casar(), tipo de sessao vem do token", () => {
  const reg = readFileSync(new URL("../src/web/registro-rotas.ts", import.meta.url), "utf8");
  assert.match(reg, /id:\s*"arquivos",\s*grupo:\s*"arquivos"/);
  const fonte = readFileSync(new URL("../src/web/arquivos.ts", import.meta.url), "utf8");
  const usos = (fonte.match(/pathname/g) ?? []).length;
  const permitidos = (fonte.match(/casar\(\s*"arquivos"\s*,\s*url\.pathname\s*\)/g) ?? []).length;
  assert.equal(usos, permitidos, "so casar('arquivos', url.pathname) pode tocar no caminho");
  assert.ok(!/request\.url|\.href\b|new URL\(/.test(fonte));
  assert.match(fonte, /dados\.tipo/, "o tipo de sessao (cliente/fotografa) vem do token verificado");
  // armazenamento recebe o id do OBJETO LIDO DO BANCO, nao o do token
  assert.match(fonte, /armazenamento\.ler\(\s*linha\.id\s*\)/);
});

test("lerTudo de um objeto gravado pelo adaptador de teste confere (sanidade do conjunto de dados)", async () => {
  const app = await montar();
  try { assert.deepEqual(await lerTudo((await app.memoria.ler(uuid(1)))!.fluxo), conteudo(1)); } finally { await app.banco.fechar(); }
});
