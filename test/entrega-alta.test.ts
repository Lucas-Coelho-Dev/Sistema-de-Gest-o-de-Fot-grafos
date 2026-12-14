// G12 (TSK-0064, SEGURANCA): entrega final em alta. Pelas ROTAS REAIS (HTTP em memoria), banco real (PGlite), relogio simulado nos links.
// Exigencia central (ameaca F4): antes da liberacao, depois do prazo e para foto nao marcada como entregue NENHUMA rota entrega a alta, e a consulta
// direta como app_cliente devolve 0 linhas da alta (camada 2, RLS). Dados 100% ficticios.
import test from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { abrirSessao, api, cenario, gerarLink, publicada, type App } from "./ajuda-cliente.ts";
import { putHttp } from "./ajuda-galeria.ts";
import { jpegSintetico, trioDeFoto } from "./jpeg-sintetico.ts";
import { resumoToken } from "../src/nucleo/autenticacao.ts";
import { assinarLink, verificarLink, type TipoSessao, type Variante } from "../src/nucleo/links-assinados.ts";
import { VALIDADE_LINK_ALTA_SEG } from "../src/web/rotas-cliente-api.ts";

const ORIGEM_PADRAO = "application/x-www-form-urlencoded";

// ---------------------------------------------------------------------------------------------
// ajudantes
// ---------------------------------------------------------------------------------------------
const tokenDe = (cookie: string) => cookie.split("=")[1];
const idsAlta = (app: App) => app.priv<{ id: string; foto_id: string; galeria_id: string; bytes: number }>("select id, foto_id, galeria_id, bytes from objeto where variante = 'alta' and estado = 'gravado' order by criado_em, id");

async function marcar(app: App, galeriaId: string, ids: string[], acao = "salvar", cookie = app.cookieA) {
  const corpo = new URLSearchParams([["acao", acao], ...ids.map((i) => ["foto", i] as [string, string])]).toString();
  return app.pedirCru(`/galerias/${galeriaId}/entrega/marcar`, { metodo: "POST", cookie, tipo: ORIGEM_PADRAO, corpo });
}
const liberar = (app: App, galeriaId: string, campos: Record<string, string> = { pagamento_conferido: "1", dias: "20" }, cookie = app.cookieA) =>
  app.pedir(`/galerias/${galeriaId}/entrega/liberar`, { metodo: "POST", cookie, campos });
const prorrogar = (app: App, galeriaId: string, dias: string, cookie = app.cookieA) =>
  app.pedir(`/galerias/${galeriaId}/entrega/prorrogar`, { metodo: "POST", cookie, campos: { dias } });

/** Link de download de UMA foto (um clique): devolve o caminho /arquivos/<token>. */
async function pedirLink(app: App, cookie: string, fotoId: string) {
  const r = await api(app, "entrega", { metodo: "POST", cookie, corpo: { foto_id: fotoId } });
  return { ...r, link: r.json?.download?.link as string | undefined };
}

/** Link de alta forjado por quem tem a chave de teste (para provar que a rota nega mesmo com assinatura valida). */
async function forjar(app: App, o: { galeriaId: string; objetoId: string; variante: Variante; tipo: TipoSessao; cookie: string; validadeSeg?: number; agora?: Date }) {
  const t = await assinarLink(app.chaves, { estudioId: app.estudioA, galeriaId: o.galeriaId, objetoId: o.objetoId, variante: o.variante, tipo: o.tipo, sessaoId: await resumoToken(tokenDe(o.cookie)), validadeSeg: o.validadeSeg ?? 60 }, o.agora ?? new Date());
  return `/arquivos/${t}`;
}

const eh404 = async (app: App, caminho: string, cookie: string | undefined, rotulo: string) => {
  const r = await app.pedir(caminho, { cookie });
  assert.equal(r.status, 404, `${rotulo}: esperava 404 e veio ${r.status}`);
  const corpo = new Uint8Array(await r.arrayBuffer());
  assert.ok(corpo.length < 64, `${rotulo}: corpo de negacao pequeno (${corpo.length} bytes)`);
};

async function cenarioComAlta(o: { fotos?: number } = {}) {
  const c = await cenario({ fotos: o.fotos ?? 3 });
  const altas = await idsAlta(c.app);
  assert.equal(altas.length, o.fotos ?? 3);
  return { ...c, altas, altaDe: (fotoId: string) => altas.find((a) => a.foto_id === fotoId)! };
}

// ---------------------------------------------------------------------------------------------
// 1) F4 camada 1 (aplicacao): ANTES DA LIBERACAO nenhuma rota entrega a alta, por rota e por variante
// ---------------------------------------------------------------------------------------------
test("F4 / camada 1: antes da liberacao nenhuma rota da cliente devolve a alta (nem o id, nem link) e todo pedido direto e negado", async () => {
  const { app, g, cookie, altas } = await cenarioComAlta({ fotos: 3 });
  const proibidos = altas.map((a) => a.id);
  const rotas = ["/galeria", "/galeria/entrega", "/api/v1/cliente/galeria", "/api/v1/cliente/fotos", "/api/v1/cliente/favoritos", "/api/v1/cliente/selecao", "/api/v1/cliente/entrega"];
  for (const rota of rotas) {
    const r = await app.pedir(rota, { cookie });
    const texto = await r.text();
    for (const id of proibidos) assert.ok(!texto.includes(id), `${rota}: contem o id de uma alta`);
    for (const m of texto.matchAll(/\/arquivos\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43})/g)) {
      const v = await verificarLink(app.chaves, m[1], new Date());
      assert.ok(v.ok && v.dados.variante !== "alta", `${rota}: link de alta na resposta`);
    }
  }
  // a API de entrega informa "nao liberada" e nao lista nada
  const e = await api(app, "entrega", { cookie });
  assert.equal(e.status, 200);
  assert.deepEqual(e.json.entrega, { liberada: false, expira_em: null });
  assert.deepEqual(e.json.fotos, []);
  // pedir o download: 403 entrega_indisponivel para TODA foto (marcada ou nao); nada registrado
  for (const f of g.fotos) {
    const r = await pedirLink(app, cookie, f);
    assert.equal(r.status, 403, `foto ${f}`);
    assert.equal(r.json.erro, "entrega_indisponivel");
    assert.equal(r.link, undefined);
  }
  assert.equal((await app.priv("select 1 from acesso_galeria where tipo = 'baixou_alta'")).length, 0);
  // links ASSINADOS de verdade (chave valida, vinculo valido) para a alta, em todas as combinacoes de objeto x variante x tipo: tudo 404
  const todos = await app.priv<{ id: string; variante: string; foto_id: string }>("select id, variante, foto_id from objeto where estado = 'gravado'");
  for (const o of todos) {
    for (const variante of ["alta", "previa", "miniatura"] as const) {
      const caminho = await forjar(app, { galeriaId: g.galeriaId, objetoId: o.id, variante, tipo: "cliente", cookie });
      const permitido = o.variante !== "alta" && o.variante === variante;
      const r = await app.pedir(caminho, { cookie });
      assert.equal(r.status, permitido ? 200 : 404, `objeto ${o.variante} com link ${variante}: ${r.status}`);
      await r.arrayBuffer();
    }
  }
  // sessao de fotografa no tipo "previa" ou tipo errado para a cookie: tambem nada
  for (const a of altas) {
    await eh404(app, await forjar(app, { galeriaId: g.galeriaId, objetoId: a.id, variante: "alta", tipo: "previa", cookie: app.cookieA.replace("sessao=", "x=") }), app.cookieA, "tipo previa (fotografa) pedindo alta");
    await eh404(app, await forjar(app, { galeriaId: g.galeriaId, objetoId: a.id, variante: "alta", tipo: "fotografa", cookie }), cookie, "tipo fotografa com cookie da cliente");
    await eh404(app, await forjar(app, { galeriaId: g.galeriaId, objetoId: a.id, variante: "alta", tipo: "cliente", cookie }), undefined, "sem cookie");
  }
});

// ---------------------------------------------------------------------------------------------
// 2) F4 camada 2 (banco, RLS): a consulta direta como app_cliente devolve 0 linhas da alta
// ---------------------------------------------------------------------------------------------
test("F4 / camada 2: como app_cliente, a alta devolve 0 linhas antes da liberacao, depois do prazo, para foto nao entregue, despublicada e em outra galeria", async () => {
  const { app, g, altas } = await cenarioComAlta({ fotos: 3 });
  const naAlta = (galeriaId = g.galeriaId) => app.banco.comGaleria(app.estudioA, galeriaId, (tx) => tx.consultar<{ id: string; foto_id: string; variante: string }>("select id, foto_id, variante from objeto where variante = 'alta'"));
  const todasAsLinhas = (galeriaId = g.galeriaId) => app.banco.comGaleria(app.estudioA, galeriaId, (tx) => tx.consultar<{ variante: string }>("select variante from objeto"));
  // 1) antes da liberacao (e sem foto marcada)
  assert.equal((await naAlta()).length, 0, "antes da liberacao");
  assert.ok((await todasAsLinhas()).every((l) => l.variante !== "alta") && (await todasAsLinhas()).length === 6, "so previas e miniaturas");
  // 2) liberada pelo estado do banco, mas NENHUMA foto marcada: 0 linhas
  const usuario = app.usuarioA;
  await app.priv("update galeria set entrega_liberada_em = now() - interval '1 minute', entrega_liberada_por = $2, entrega_pagamento_conferido = true, entrega_expira_em = now() + interval '20 days', previas_expira_em = now() + interval '40 days' where id = $1", [g.galeriaId, usuario]);
  assert.equal((await naAlta()).length, 0, "liberada, mas sem foto entregue");
  // 3) so a foto marcada aparece (e so ela)
  await app.priv("update foto set entregue = true where id = $1", [g.fotos[0]]);
  const so = await naAlta();
  assert.equal(so.length, 1);
  assert.equal(so[0].foto_id, g.fotos[0]);
  // 4) depois do prazo: 0 linhas
  await app.priv("update galeria set entrega_expira_em = now() - interval '1 second' where id = $1", [g.galeriaId]);
  assert.equal((await naAlta()).length, 0, "depois do prazo");
  // 5) prazo de volta, liberacao futura (ainda nao liberada): 0 linhas
  await app.priv("update galeria set entrega_expira_em = now() + interval '20 days', entrega_liberada_em = now() + interval '1 hour' where id = $1", [g.galeriaId]);
  assert.equal((await naAlta()).length, 0, "liberacao no futuro");
  await app.priv("update galeria set entrega_liberada_em = now() - interval '1 minute' where id = $1", [g.galeriaId]);
  assert.equal((await naAlta()).length, 1, "controle: liberada, no prazo e marcada");
  // 6) despublicada e previas vencidas: 0 linhas (a alta acompanha a galeria)
  await app.priv("update galeria set estado = 'despublicada' where id = $1", [g.galeriaId]);
  assert.equal((await naAlta()).length, 0, "galeria despublicada");
  await app.priv("update galeria set estado = 'publicada', previas_expira_em = now() - interval '1 second' where id = $1", [g.galeriaId]);
  assert.equal((await naAlta()).length, 0, "previas vencidas");
  await app.priv("update galeria set previas_expira_em = now() + interval '40 days' where id = $1", [g.galeriaId]);
  // 7) objeto excluido nao volta; foto desmarcada: 0 linhas
  await app.priv("update foto set entregue = false where id = $1", [g.fotos[0]]);
  assert.equal((await naAlta()).length, 0, "foto desmarcada");
  // 8) outra galeria (mesmo estudio) liberada NAO mostra a alta desta; e a desta nao aparece na outra
  const outra = await publicada(app, { fotos: 1, nome: "Helena Prado", data: "2027-03-12", prefixo: "OUT" });
  await app.priv("update galeria set entrega_liberada_em = now() - interval '1 minute', entrega_liberada_por = $2, entrega_pagamento_conferido = true, entrega_expira_em = now() + interval '20 days' where id = $1", [outra.galeriaId, usuario]);
  await app.priv("update foto set entregue = true");
  const dela = await naAlta(outra.galeriaId);
  assert.equal(dela.length, 1);
  assert.ok(!altas.some((a) => a.id === dela[0].id), "a alta da outra galeria nao e a desta");
  assert.equal((await naAlta(g.galeriaId)).length, 3, "esta galeria: as 3 fotos agora marcadas e liberada");
  assert.ok((await naAlta(g.galeriaId)).every((l) => altas.some((a) => a.id === l.id)));
  // 9) outro estudio: a sessao de banco de B (mesmo com o id da galeria de A) nao ve nada
  const viuB = await app.banco.comGaleria(app.estudioB, g.galeriaId, (tx) => tx.consultar("select id from objeto"));
  assert.equal(viuB.length, 0);
  // 10) colunas sensiveis seguem ocultas
  await assert.rejects(() => app.banco.comGaleria(app.estudioA, g.galeriaId, (tx) => tx.consultar("select sha256 from objeto")), /permission denied/);
});

// ---------------------------------------------------------------------------------------------
// 3) Liberacao manual com confirmacao registrada (DEC-0025 D3)
// ---------------------------------------------------------------------------------------------
test("liberacao: sem a confirmacao 'pagamento conferido' nada muda; com ela fica registrada (quem, quando, confirmacao) e a selecao e a marcacao padrao", async () => {
  const { app, g, cookie } = await cenarioComAlta({ fotos: 3 });
  // a cliente escolhe a foto 2 e envia a selecao
  await api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[1], favorita: true } });
  assert.equal((await api(app, "selecao", { metodo: "POST", cookie })).status, 201);
  // sem confirmacao
  const sem = await liberar(app, g.galeriaId, { dias: "20" });
  assert.equal(sem.status, 400);
  assert.match(await sem.text(), /pagamento foi conferido/);
  const antes = (await app.priv<{ entrega_liberada_em: string | null; entrega_pagamento_conferido: boolean }>("select entrega_liberada_em, entrega_pagamento_conferido from galeria where id = $1", [g.galeriaId]))[0];
  assert.equal(antes.entrega_liberada_em, null);
  assert.equal(antes.entrega_pagamento_conferido, false);
  assert.equal((await app.priv("select 1 from auditoria where acao = 'entrega_liberada'")).length, 0);
  // valor estranho na confirmacao (so "1" vale) e dias invalidos
  assert.equal((await liberar(app, g.galeriaId, { pagamento_conferido: "sim", dias: "20" })).status, 400);
  for (const dias of ["0", "-3", "91", "abc", "", "1.5"]) assert.equal((await liberar(app, g.galeriaId, { pagamento_conferido: "1", dias })).status, 400, `dias=${dias}`);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from galeria where entrega_liberada_em is not null"))[0].n, 0);
  // com confirmacao e SEM marcar nada: a selecao da cliente vira a marcacao (padrao)
  const ok = await liberar(app, g.galeriaId, { pagamento_conferido: "1", dias: "20" });
  assert.equal(ok.status, 303);
  const [gal] = await app.priv<{ liberada: boolean; por: string; conferido: boolean; dias: number; previas_depois: boolean }>(
    "select entrega_liberada_em is not null as liberada, entrega_liberada_por as por, entrega_pagamento_conferido as conferido, round(extract(epoch from entrega_expira_em - entrega_liberada_em) / 86400)::int as dias, previas_expira_em > entrega_expira_em as previas_depois from galeria where id = $1", [g.galeriaId]);
  assert.deepEqual(gal, { liberada: true, por: app.usuarioA, conferido: true, dias: 20, previas_depois: true });
  const marcadas = await app.priv<{ id: string }>("select id from foto where entregue order by id");
  assert.deepEqual(marcadas.map((m) => m.id), [g.fotos[1]], "so a foto escolhida pela cliente");
  const [aud] = await app.priv<{ usuario_id: string; entidade_id: string; detalhes: Record<string, unknown>; criado_em: string }>("select usuario_id, entidade_id, detalhes, criado_em from auditoria where acao = 'entrega_liberada'");
  assert.equal(aud.usuario_id, app.usuarioA);
  assert.equal(aud.entidade_id, g.galeriaId);
  assert.equal(aud.detalhes.pagamento_conferido, true);
  assert.equal(aud.detalhes.dias, 20);
  assert.equal(aud.detalhes.fotos, 1);
  assert.equal(aud.detalhes.marcadas_pela_selecao, true);
  assert.ok(aud.criado_em);
  // repetir: 409 (nao reinicia o prazo)
  assert.equal((await liberar(app, g.galeriaId)).status, 409);
  assert.equal((await app.priv("select 1 from auditoria where acao = 'entrega_liberada'")).length, 1);
  // a tela de auditoria mostra
  const tela = await (await app.pedir("/auditoria", { cookie: app.cookieA })).text();
  assert.match(tela, /Entrega em alta liberada/);
  assert.match(tela, /pagamento conferido/);
});

test("liberacao: so galeria publicada, so com foto marcada e so com alta guardada; marcar e desmarcar fica na auditoria", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 2 });
  // sem selecao e sem marca: nada para liberar
  const semFoto = await liberar(app, g.galeriaId);
  assert.equal(semFoto.status, 409);
  assert.match(await semFoto.text(), /Marque pelo menos uma foto/);
  // marcar so uma foto
  assert.equal((await marcar(app, g.galeriaId, [g.fotos[0]])).status, 303);
  assert.deepEqual((await app.priv<{ id: string }>("select id from foto where entregue")).map((f) => f.id), [g.fotos[0]]);
  // uma foto marcada cuja alta nao esta guardada: recusa
  await app.priv("update objeto set estado = 'excluido' where foto_id = $1 and variante = 'alta'", [g.fotos[0]]);
  const sem = await liberar(app, g.galeriaId);
  assert.equal(sem.status, 409);
  assert.match(await sem.text(), /arquivo em alta/);
  await app.priv("update objeto set estado = 'gravado' where foto_id = $1 and variante = 'alta'", [g.fotos[0]]);
  // despublicada: recusa
  await app.pedir(`/galerias/${g.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  assert.equal((await liberar(app, g.galeriaId)).status, 409);
  await app.pedir(`/galerias/${g.galeriaId}/publicar`, { metodo: "POST", cookie: app.cookieA, campos: { confirmar_nome: g.nome } });
  assert.equal((await liberar(app, g.galeriaId)).status, 303);
  // desmarcar depois de liberar tambem fica registrado
  assert.equal((await marcar(app, g.galeriaId, [g.fotos[1]])).status, 303);
  const aud = await app.priv<{ detalhes: { origem: string; adicionadas: number; removidas: number; entregues: number } }>("select detalhes from auditoria where acao = 'entrega_marcada' order by id");
  assert.deepEqual(aud.map((a) => [a.detalhes.adicionadas, a.detalhes.removidas, a.detalhes.entregues]), [[1, 0, 1], [1, 1, 1]]);
  // o botao "marcar as escolhidas pela cliente" sem selecao enviada nao marca nada
  assert.equal((await marcar(app, g.galeriaId, [], "selecao")).status, 303);
  assert.deepEqual((await app.priv<{ id: string }>("select id from foto where entregue")).map((f) => f.id), [g.fotos[1]], "sem selecao enviada, nada e desmarcado");
});

// ---------------------------------------------------------------------------------------------
// 4) Download: link novo a cada clique, vinculado a sessao, attachment + no-store, 'baixou_alta'
// ---------------------------------------------------------------------------------------------
test("download: cada clique gera um link NOVO, vinculado a sessao, com attachment e no-store; registra baixou_alta; foto nao marcada e sempre 404", async () => {
  const { app, g, l, cookie, altas, altaDe } = await cenarioComAlta({ fotos: 3 });
  const trioBytes = (semente: number) => trioDeFoto(semente).alta;
  assert.equal((await marcar(app, g.galeriaId, [g.fotos[0], g.fotos[1]])).status, 303);
  assert.equal((await liberar(app, g.galeriaId)).status, 303);
  // lista da cliente: so as marcadas, com miniatura (nunca a alta)
  const lista = await api(app, "entrega", { cookie });
  assert.equal(lista.status, 200);
  assert.equal(lista.json.entrega.liberada, true);
  assert.deepEqual(lista.json.fotos.map((f: { id: string }) => f.id), [g.fotos[0], g.fotos[1]]);
  for (const f of lista.json.fotos as Array<{ miniatura: string }>) {
    const v = await verificarLink(app.chaves, f.miniatura.slice("/arquivos/".length), new Date());
    assert.ok(v.ok && v.dados.variante === "miniatura");
  }
  for (const a of altas) assert.ok(!lista.texto.includes(a.id), "a lista nao revela o id da alta");
  // dois cliques na mesma foto: dois links diferentes, os dois validos (por 60 s), cada um registrado
  const um = await pedirLink(app, cookie, g.fotos[0]);
  const dois = await pedirLink(app, cookie, g.fotos[0]);
  assert.equal(um.status, 201);
  assert.equal(dois.status, 201);
  assert.notEqual(um.link, dois.link, "link novo a cada clique");
  assert.equal(um.json.download.validade_seg, VALIDADE_LINK_ALTA_SEG);
  const v1 = await verificarLink(app.chaves, um.link!.slice("/arquivos/".length), new Date());
  assert.ok(v1.ok);
  if (v1.ok) {
    assert.equal(v1.dados.variante, "alta");
    assert.equal(v1.dados.tipo, "cliente");
    assert.equal(v1.dados.objetoId, altaDe(g.fotos[0]).id);
    assert.ok(v1.dados.expiraEm - Math.floor(Date.now() / 1000) <= VALIDADE_LINK_ALTA_SEG, "validade curta");
  }
  for (const link of [um.link!, dois.link!]) {
    const r = await app.pedir(link, { cookie });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="IMG_0001\.jpg"; filename\*=UTF-8''IMG_0001\.jpg$/);
    assert.equal(r.headers.get("content-type"), "image/jpeg");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("accept-ranges"), "none");
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), trioBytes(1), "e a alta (nao a previa)");
  }
  // vinculo a sessao: outro aparelho do mesmo link, e sem cookie, nao abrem
  const outro = await abrirSessao(app, l);
  await eh404(app, um.link!, outro, "outro aparelho");
  await eh404(app, um.link!, undefined, "sem cookie");
  await eh404(app, um.link!, app.cookieA, "cookie da fotografa");
  // registro: um 'baixou_alta' por clique, com a foto e o aparelho da SESSAO
  const regs = await app.priv<{ foto_id: string; canal: string; aparelho_id: string; tipo_aparelho: string }>("select foto_id, canal, aparelho_id, tipo_aparelho from acesso_galeria where tipo = 'baixou_alta' order by id");
  assert.equal(regs.length, 2);
  assert.ok(regs.every((r) => r.foto_id === g.fotos[0] && r.canal === "web"));
  assert.equal(regs[0].aparelho_id, regs[1].aparelho_id);
  // foto NAO marcada (a 3a), foto inexistente, de outra galeria e id malformado: a MESMA resposta 404
  const outra = await publicada(app, { fotos: 1, nome: "Helena Prado", data: "2027-03-12", prefixo: "OUT" });
  const recusas = [] as string[];
  for (const id of [g.fotos[2], crypto.randomUUID(), outra.fotos[0], "../../x", "123", ""]) {
    const r = await pedirLink(app, cookie, id);
    assert.equal(r.status, 404, `foto ${id}`);
    assert.equal(r.json.erro, "foto_nao_encontrada");
    recusas.push(r.texto);
  }
  assert.equal(new Set(recusas).size, 1, "mesma resposta para todos os casos");
  assert.equal((await app.priv("select 1 from acesso_galeria where tipo = 'baixou_alta'")).length, 2, "nenhum pedido recusado foi registrado");
  // a alta da foto nao marcada, mesmo com link assinado valido, e negada
  await eh404(app, await forjar(app, { galeriaId: g.galeriaId, objetoId: altaDe(g.fotos[2]).id, variante: "alta", tipo: "cliente", cookie }), cookie, "alta de foto nao marcada");
  // campos de identidade no corpo continuam recusados; so POST/GET/HEAD
  const lixo = await api(app, "entrega", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0], canal: "app_android" } });
  assert.equal(lixo.status, 422);
  assert.equal((await app.pedirCru("/api/v1/cliente/entrega", { metodo: "DELETE", cookie })).status, 405);
  assert.equal((await api(app, "entrega", { metodo: "POST", cookie, origin: "http://evil.example" })).status, 403);
  assert.equal((await api(app, "entrega", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0] }, tipo: "text/plain" })).status, 403);
  assert.equal((await app.pedirCru("/api/v1/cliente/entrega")).status, 401, "sem sessao da cliente");
  assert.equal((await app.pedirCru("/api/v1/cliente/entrega", { cookie: app.cookieA })).status, 401, "a sessao da fotografa nao vale");
});

test("download: validade curta do link de alta (60 s), com relogio simulado", async () => {
  let agora = new Date("2027-03-20T12:00:00.000Z");
  const app = await montarApp({ agora: () => agora });
  const g = await publicada(app, { fotos: 1 });
  const l = await gerarLink(app, g.galeriaId);
  const cookie = await abrirSessao(app, l);
  await marcar(app, g.galeriaId, [g.fotos[0]]);
  await liberar(app, g.galeriaId);
  const { link } = await pedirLink(app, cookie, g.fotos[0]);
  assert.equal((await app.pedir(link!, { cookie })).status, 200);
  agora = new Date(agora.getTime() + 59_000);
  assert.equal((await app.pedir(link!, { cookie })).status, 200, "59 s depois ainda vale");
  agora = new Date(agora.getTime() + 2_000);
  await eh404(app, link!, cookie, "61 s depois");
  const novo = await pedirLink(app, cookie, g.fotos[0]);
  assert.equal((await app.pedir(novo.link!, { cookie })).status, 200, "um clique novo traz um link novo");
});

// ---------------------------------------------------------------------------------------------
// 5) O contorno por /arquivos/<token>: link de alta ja emitido deixa de valer na hora
// ---------------------------------------------------------------------------------------------
test("contorno por /arquivos: o link de alta emitido ANTES deixa de abrir apos revogar o link da cliente, fim do prazo, desmarcacao ou despublicacao", async () => {
  const { app, g, l, cookie: c0 } = await cenarioComAlta({ fotos: 2 });
  await marcar(app, g.galeriaId, g.fotos);
  await liberar(app, g.galeriaId);
  let cookie = c0;
  const aberto = async (rotulo: string, f = g.fotos[0]) => {
    const { link } = await pedirLink(app, cookie, f);
    assert.ok(link, `${rotulo}: link emitido`);
    const r = await app.pedir(link, { cookie });
    assert.equal(r.status, 200, `${rotulo}: controle, o link novo abre`);
    await r.arrayBuffer();
    return link;
  };
  // (a) revogacao do link da cliente
  const a = await aberto("revogacao");
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/link/revogar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 303);
  await eh404(app, a, cookie, "apos revogar o link da cliente");
  assert.equal((await api(app, "entrega", { cookie })).status, 401);
  const novoLink = await gerarLink(app, g.galeriaId);
  cookie = await abrirSessao(app, novoLink);
  // (b) desmarcacao da foto (a outra continua)
  const b = await aberto("desmarcacao");
  const b2 = await aberto("desmarcacao 2", g.fotos[1]);
  await marcar(app, g.galeriaId, [g.fotos[1]]);
  await eh404(app, b, cookie, "apos desmarcar a foto");
  assert.equal((await app.pedir(b2, { cookie })).status, 200, "a foto que continua marcada segue abrindo");
  assert.equal((await pedirLink(app, cookie, g.fotos[0])).status, 404, "e nao se emite link novo da desmarcada");
  await marcar(app, g.galeriaId, g.fotos);
  // (c) fim do prazo
  const c = await aberto("prazo");
  await app.priv("update galeria set entrega_expira_em = now() - interval '1 second' where id = $1", [g.galeriaId]);
  await eh404(app, c, cookie, "apos o fim do prazo");
  const apos = await pedirLink(app, cookie, g.fotos[0]);
  assert.equal(apos.status, 403);
  assert.equal(apos.json.erro, "entrega_indisponivel");
  assert.deepEqual((await api(app, "entrega", { cookie })).json.entrega, { liberada: false, expira_em: null });
  // prorrogar (reabrir) devolve o acesso com link NOVO; o link velho segue morto
  assert.equal((await prorrogar(app, g.galeriaId, "7")).status, 303);
  assert.equal((await pedirLink(app, cookie, g.fotos[0])).status, 201);
  // documentado: o link antigo so volta a abrir porque o estado voltou a permitir E ainda esta dentro dos 60 s de validade (por isso a validade e curta)
  assert.equal((await app.pedir(c, { cookie })).status, 200, "dentro dos 60 s, reaberta a entrega, o mesmo link volta a valer");
  // (d) despublicacao
  const d = await aberto("despublicacao");
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 303);
  await eh404(app, d, cookie, "apos despublicar");
  assert.equal((await api(app, "entrega", { cookie })).status, 404);
  assert.equal((await pedirLink(app, cookie, g.fotos[0])).status, 404);
  // (e) a sessao encerrada por tempo: expira a sessao no banco
  await app.pedir(`/galerias/${g.galeriaId}/publicar`, { metodo: "POST", cookie: app.cookieA, campos: { confirmar_nome: g.nome } });
  const novoLink2 = await gerarLink(app, g.galeriaId);
  cookie = await abrirSessao(app, novoLink2);
  const e = await aberto("sessao vencida");
  await app.priv("update sessao_cliente set expira_em = now() - interval '1 second'");
  await eh404(app, e, cookie, "sessao vencida");
  void l;
});

// ---------------------------------------------------------------------------------------------
// 6) Prazo "Baixe ate dd/mm" e prorrogacao registrada
// ---------------------------------------------------------------------------------------------
test("prazo: mostra 'Baixe ate dd/mm', prorroga (7 ou 14 dias), reabre depois do fim e registra tudo na auditoria", async () => {
  const { app, g, cookie } = await cenarioComAlta({ fotos: 2 });
  await marcar(app, g.galeriaId, g.fotos);
  await liberar(app, g.galeriaId, { pagamento_conferido: "1", dias: "10" });
  const painel = await (await app.pedir(`/galerias/${g.galeriaId}/entrega`, { cookie: app.cookieA })).text();
  const [{ expira }] = await app.priv<{ expira: string }>("select entrega_expira_em as expira from galeria where id = $1", [g.galeriaId]);
  const dd = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(new Date(expira));
  assert.match(painel, new RegExp(`Baixe até ${dd}`), "painel: Baixe ate dd/mm");
  assert.match(await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text(), new RegExp(`Baixe até ${dd}`), "ficha: Baixe ate dd/mm");
  // a API informa o fim do prazo para a cliente mostrar "Baixe ate dd/mm"
  const e = await api(app, "entrega", { cookie });
  assert.equal(new Date(e.json.entrega.expira_em).toISOString(), new Date(expira).toISOString());
  // prorrogar 7 dias: o fim sobe 7 dias, as previas ficam depois do fim da entrega, tudo registrado
  assert.equal((await prorrogar(app, g.galeriaId, "7")).status, 303);
  const [d1] = await app.priv<{ dias: number; prorrogacoes: number; previas_depois: boolean }>(
    "select round(extract(epoch from entrega_expira_em - $2::timestamptz) / 86400)::int as dias, entrega_prorrogacoes as prorrogacoes, previas_expira_em > entrega_expira_em as previas_depois from galeria where id = $1", [g.galeriaId, expira]);
  assert.deepEqual(d1, { dias: 7, prorrogacoes: 1, previas_depois: true });
  const [aud] = await app.priv<{ usuario_id: string; detalhes: { dias: number; de: string; para: string } }>("select usuario_id, detalhes from auditoria where acao = 'entrega_prorrogada'");
  assert.equal(aud.usuario_id, app.usuarioA);
  assert.equal(aud.detalhes.dias, 7);
  assert.equal(new Date(aud.detalhes.de).toISOString(), new Date(expira).toISOString());
  assert.ok(new Date(aud.detalhes.para).getTime() > new Date(aud.detalhes.de).getTime());
  assert.match(await (await app.pedir("/auditoria", { cookie: app.cookieA })).text(), /Prazo de download prorrogado/);
  // dias invalidos e sessao errada
  for (const dias of ["0", "61", "x", "", "-1"]) assert.equal((await prorrogar(app, g.galeriaId, dias)).status, 400, `dias=${dias}`);
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/entrega/prorrogar`, { metodo: "POST", cookie, campos: { dias: "7" } })).status, 303, "cookie da cliente no painel vai ao login");
  assert.equal((await app.priv<{ n: number }>("select entrega_prorrogacoes as n from galeria"))[0].n, 1, "a cliente nao prorrogou nada");
  // prazo encerrado: "Reabrir download" conta a partir de AGORA
  await app.priv("update galeria set entrega_expira_em = now() - interval '2 days' where id = $1", [g.galeriaId]);
  const encerrado = await (await app.pedir(`/galerias/${g.galeriaId}/entrega`, { cookie: app.cookieA })).text();
  assert.match(encerrado, /Prazo encerrado/);
  assert.match(encerrado, /Reabrir download/);
  assert.equal((await prorrogar(app, g.galeriaId, "14")).status, 303);
  const [r] = await app.priv<{ dias: number }>("select round(extract(epoch from entrega_expira_em - now()) / 86400)::int as dias from galeria where id = $1", [g.galeriaId]);
  assert.equal(r.dias, 14);
  assert.equal((await pedirLink(app, cookie, g.fotos[0])).status, 201, "a cliente volta a baixar");
  // se a alta ja foi apagada, nao ha o que reabrir
  await app.priv("update galeria set entrega_expira_em = now() - interval '1 day' where id = $1", [g.galeriaId]);
  await app.priv("update objeto set estado = 'excluido' where variante = 'alta'");
  const sem = await prorrogar(app, g.galeriaId, "7");
  assert.equal(sem.status, 409);
  assert.match(await sem.text(), /já foram apagados/);
});

// ---------------------------------------------------------------------------------------------
// 7) Substituir a alta pela versao editada: a cota fecha certo
// ---------------------------------------------------------------------------------------------
const cota = async (app: App) => (await app.priv<{ usado: number; reservado: number }>("select usado_bytes::int as usado, reservado_bytes::int as reservado from cota_estudio where estudio_id = $1", [app.estudioA]))[0];
const base = (g: { galeriaId: string }, f: string) => `/galerias/${g.galeriaId}/fotos/${f}`;
const reservarSubst = (app: App, g: { galeriaId: string }, f: string, bytes: unknown, cookie = app.cookieA) =>
  app.pedirCru(`${base(g, f)}/substituir-alta`, { metodo: "POST", cookie, tipo: "application/json", corpo: JSON.stringify({ bytes }) });

test("substituir a alta: troca atomica, cota = usado - antigo + novo, arquivo antigo some e a cliente baixa a versao nova", async () => {
  const { app, g, cookie } = await cenarioComAlta({ fotos: 2 });
  await marcar(app, g.galeriaId, g.fotos);
  await liberar(app, g.galeriaId);
  const antes = await cota(app);
  const [antigo] = await app.priv<{ id: string; bytes: number }>("select id, bytes::int from objeto where foto_id = $1 and variante = 'alta' and estado = 'gravado'", [g.fotos[0]]);
  assert.equal(antigo.bytes, 3000);
  const nova = jpegSintetico({ largura: 6000, altura: 4000, bytes: 5000, semente: 99 });
  // 1) reserva: so a reserva sobe; a alta antiga continua valendo e baixavel
  const r = await reservarSubst(app, g, g.fotos[0], nova.length);
  assert.equal(r.status, 201);
  assert.deepEqual(await cota(app), { usado: antes.usado, reservado: antes.reservado + 5000 });
  assert.equal((await pedirLink(app, cookie, g.fotos[0])).status, 201);
  const dur = await app.pedir((await pedirLink(app, cookie, g.fotos[0])).link!, { cookie });
  assert.deepEqual(new Uint8Array(await dur.arrayBuffer()), trioDeFoto(1).alta, "durante o envio, a antiga ainda vale");
  // uma segunda substituicao ao mesmo tempo e recusada
  assert.equal((await reservarSubst(app, g, g.fotos[0], 100)).status, 409);
  // 2) envio do arquivo editado
  const p = await putHttp(app, app.cookieA, g.galeriaId, g.fotos[0], "alta-nova", nova);
  assert.equal(p.status, 200, JSON.stringify(p.json));
  // cota: usado - 3000 + 5000; reserva zerada
  assert.deepEqual(await cota(app), { usado: antes.usado - 3000 + 5000, reservado: antes.reservado });
  const objs = await app.priv<{ id: string; estado: string; bytes: number | null; substitui_id: string | null }>("select id, estado, bytes::int, substitui_id from objeto where foto_id = $1 and variante = 'alta' order by criado_em, id", [g.fotos[0]]);
  assert.equal(objs.length, 2);
  assert.deepEqual(objs.map((o) => [o.estado, o.bytes, o.substitui_id]), [["excluido", 3000, null], ["gravado", 5000, null]]);
  assert.equal(await app.armazenamento.ler(antigo.id), null, "o arquivo antigo saiu do armazenamento");
  assert.ok(await app.armazenamento.ler(objs[1].id));
  // a cliente baixa a versao NOVA; a antiga nao existe mais
  const baixa = await pedirLink(app, cookie, g.fotos[0]);
  const rr = await app.pedir(baixa.link!, { cookie });
  assert.equal(rr.status, 200);
  assert.deepEqual(new Uint8Array(await rr.arrayBuffer()), nova);
  await eh404(app, await forjar(app, { galeriaId: g.galeriaId, objetoId: antigo.id, variante: "alta", tipo: "cliente", cookie }), cookie, "alta antiga");
  // a outra foto nao mudou; uma marcacao nao mudou
  const outra = await app.priv<{ bytes: number }>("select bytes::int from objeto where foto_id = $1 and variante = 'alta' and estado = 'gravado'", [g.fotos[1]]);
  assert.equal(outra[0].bytes, 3000);
  assert.equal((await app.priv("select 1 from foto where entregue")).length, 2);
  // auditoria
  const [aud] = await app.priv<{ usuario_id: string; detalhes: { bytes_antes: number; bytes_depois: number } }>("select usuario_id, detalhes from auditoria where acao = 'alta_substituida'");
  assert.equal(aud.usuario_id, app.usuarioA);
  assert.deepEqual([aud.detalhes.bytes_antes, aud.detalhes.bytes_depois], [3000, 5000]);
  // substituir de novo (menor): a cota desce
  const menor = jpegSintetico({ largura: 6000, altura: 4000, bytes: 2000, semente: 7 });
  assert.equal((await reservarSubst(app, g, g.fotos[0], menor.length)).status, 201);
  assert.equal((await putHttp(app, app.cookieA, g.galeriaId, g.fotos[0], "alta-nova", menor)).status, 200);
  assert.deepEqual(await cota(app), { usado: antes.usado - 3000 + 2000, reservado: antes.reservado });
});

test("substituir a alta: falha, desistencia e recusas devolvem a reserva e a alta antiga continua valendo; outro estudio nao substitui", async () => {
  const { app, g } = await cenarioComAlta({ fotos: 1 });
  const antes = await cota(app);
  const [antigo] = await app.priv<{ id: string }>("select id from objeto where foto_id = $1 and variante = 'alta' and estado = 'gravado'", [g.fotos[0]]);
  // arquivo que nao e JPEG: o envio falha; a fotografa desiste e a reserva volta
  assert.equal((await reservarSubst(app, g, g.fotos[0], 500)).status, 201);
  assert.deepEqual(await cota(app), { usado: antes.usado, reservado: antes.reservado + 500 });
  const ruim = await putHttp(app, app.cookieA, g.galeriaId, g.fotos[0], "alta-nova", new Uint8Array(500).fill(7));
  assert.equal(ruim.status, 422);
  const canc = await app.pedirCru(`${base(g, g.fotos[0])}/cancelar-substituicao`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}" });
  assert.equal(canc.status, 200);
  assert.deepEqual(await cota(app), antes, "reserva devolvida");
  assert.ok(await app.armazenamento.ler(antigo.id), "a alta antiga segue guardada");
  assert.equal((await app.priv("select 1 from objeto where id = $1 and estado = 'gravado'", [antigo.id])).length, 1);
  assert.equal((await app.pedirCru(`${base(g, g.fotos[0])}/cancelar-substituicao`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}" })).status, 404, "nada pendente");
  // recusas: sem corpo valido, acima do limite por arquivo, cota cheia, outra galeria/estudio
  for (const bytes of [0, -5, 1.5, "10", null]) assert.equal((await reservarSubst(app, g, g.fotos[0], bytes)).status, 400, `bytes=${String(bytes)}`);
  const acima = await reservarSubst(app, g, g.fotos[0], 62914561);
  assert.equal(acima.status, 413);
  await app.priv("update cota_estudio set cota_base_bytes = usado_bytes + 100, excedente_bytes = 0 where estudio_id = $1", [app.estudioA]);
  assert.equal((await reservarSubst(app, g, g.fotos[0], 200)).status, 409, "sem espaco para os dois arquivos ao mesmo tempo");
  assert.deepEqual(await cota(app), antes);
  await app.priv("update cota_estudio set cota_base_bytes = 10737418240, excedente_bytes = 1073741824 where estudio_id = $1", [app.estudioA]);
  assert.equal((await reservarSubst(app, g, g.fotos[0], 500, app.cookieB)).status, 404, "estudio B nao substitui a alta de A");
  assert.equal((await reservarSubst(app, g, crypto.randomUUID(), 500)).status, 404);
  assert.equal((await app.pedirCru(`${base(g, g.fotos[0])}/alta-nova`, { metodo: "PUT", cookie: app.cookieB, tipo: "image/jpeg", corpo: jpegSintetico({ largura: 10, altura: 10, bytes: 400 }) })).status, 404);
  assert.equal((await app.pedirCru(`${base(g, g.fotos[0])}/alta-nova`, { metodo: "PUT", cookie: app.cookieA, tipo: "image/jpeg", corpo: jpegSintetico({ largura: 10, altura: 10, bytes: 400 }) })).status, 404, "sem reserva pendente");
  assert.deepEqual(await cota(app), antes);
  // a cliente (sessao de cliente) nao alcanca essas rotas
  const semLogin = await app.pedirCru(`${base(g, g.fotos[0])}/substituir-alta`, { metodo: "POST", tipo: "application/json", corpo: JSON.stringify({ bytes: 100 }) });
  assert.equal(semLogin.status, 401);
});

// ---------------------------------------------------------------------------------------------
// 8) Isolamento: outro estudio e a cliente nao alcancam as rotas da entrega no painel
// ---------------------------------------------------------------------------------------------
test("isolamento A x B nas rotas da entrega do painel: estudio B (e a cliente) nao ve, nao libera, nao marca, nao prorroga e nada muda", async () => {
  const { app, g, cookie } = await cenarioComAlta({ fotos: 2 });
  const estado = () => app.priv("select entrega_liberada_em, entrega_expira_em, entrega_prorrogacoes, entrega_pagamento_conferido from galeria where id = $1", [g.galeriaId]);
  const antes = JSON.stringify(await estado());
  const fotosAntes = JSON.stringify(await app.priv("select id, entregue from foto order by id"));
  for (const [metodo, caminho, campos] of [
    ["GET", `/galerias/${g.galeriaId}/entrega`, undefined],
    ["POST", `/galerias/${g.galeriaId}/entrega/liberar`, { pagamento_conferido: "1", dias: "20" }],
    ["POST", `/galerias/${g.galeriaId}/entrega/prorrogar`, { dias: "7" }],
    ["POST", `/galerias/${g.galeriaId}/entrega/marcar`, { acao: "salvar", foto: g.fotos[0] }],
    ["POST", `/galerias/${g.galeriaId}/excluir`, { confirmar_nome: g.nome }],
  ] as const) {
    const r = await app.pedir(caminho, { metodo, cookie: app.cookieB, campos: campos as Record<string, string> | undefined });
    assert.equal(r.status, 404, `${metodo} ${caminho} como B`);
    const c = await app.pedir(caminho, { metodo, cookie, campos: campos as Record<string, string> | undefined });
    assert.ok(c.status === 303 || c.status === 401 || c.status === 302, `${metodo} ${caminho} com sessao da cliente: ${c.status}`);
    assert.match(c.headers.get("location") ?? "/entrar", /entrar|\/$/, "vai para o login");
  }
  assert.equal((await app.pedirCru(`/galerias/${g.galeriaId}/fotos/${g.fotos[0]}/excluir`, { metodo: "POST", cookie: app.cookieB, tipo: "application/json", corpo: "{}" })).status, 404);
  assert.equal(JSON.stringify(await estado()), antes);
  assert.equal(JSON.stringify(await app.priv("select id, entregue from foto order by id")), fotosAntes);
  // marcar com ids de OUTRA galeria nao mexe nela
  const outra = await publicada(app, { fotos: 1, nome: "Helena Prado", data: "2027-03-12", prefixo: "OUT" });
  await marcar(app, g.galeriaId, [outra.fotos[0], g.fotos[0]]);
  assert.deepEqual((await app.priv<{ id: string }>("select id from foto where entregue")).map((f) => f.id), [g.fotos[0]]);
  // POST sem origem confiavel
  const semOrigem = await app.pedirCru(`/galerias/${g.galeriaId}/entrega/liberar`, { metodo: "POST", cookie: app.cookieA, tipo: ORIGEM_PADRAO, corpo: "pagamento_conferido=1&dias=20", origin: "http://evil.example" });
  assert.equal(semOrigem.status, 403);
  assert.equal((await app.priv("select 1 from galeria where entrega_liberada_em is not null")).length, 0);
  // pagina do painel em 404 uniforme para id inexistente
  assert.equal((await app.pedir(`/galerias/${crypto.randomUUID()}/entrega`, { cookie: app.cookieA })).status, 404);
});
