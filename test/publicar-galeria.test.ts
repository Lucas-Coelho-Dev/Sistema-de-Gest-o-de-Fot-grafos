// G06 (TSK-0058): publicar (>= 1 foto pronta + confirmacao com o NOME DA CLIENTE), despublicar e "ver como a cliente".
// Plano galeria.md secao 11 item 9: "ver como a cliente" usa a sessao da FOTOGRAFA e NUNCA cria link nem sessao de cliente;
// despublicar com a galeria aberta faz a API e /arquivos recusarem ja na proxima chamada. Dados e imagens ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { enviarFotoHttp, galeriaPronta, reservarHttp, putHttp } from "./ajuda-galeria.ts";
import { trioDeFoto } from "./jpeg-sintetico.ts";
import { assinarLink, verificarLink } from "../src/nucleo/links-assinados.ts";
import { resumoToken } from "../src/nucleo/autenticacao.ts";

type App = Awaited<ReturnType<typeof montarApp>>;
const publicar = (app: App, cookie: string, id: string, nome: string) => app.pedir(`/galerias/${id}/publicar`, { metodo: "POST", cookie, campos: { confirmar_nome: nome } });
const despublicar = (app: App, cookie: string, id: string) => app.pedir(`/galerias/${id}/despublicar`, { metodo: "POST", cookie, campos: {} });
const estadoDe = async (app: App, id: string) => (await app.priv<{ estado: string; previas_expira_em: Date | string | null; entrega_expira_em: Date | string | null }>("select estado, previas_expira_em, entrega_expira_em from galeria where id = $1", [id]))[0];
const linksDe = (html: string) => [...html.matchAll(/src="(\/arquivos\/[^"]+)"/g)].map((m) => m[1]);

test("criterio 1: publicar EXIGE pelo menos 1 foto PRONTA (galeria vazia e foto so reservada nao bastam)", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const vazia = await publicar(app, app.cookieA, g.galeriaId, g.nome);
  assert.equal(vazia.status, 409); assert.equal((await estadoDe(app, g.galeriaId)).estado, "rascunho");
  // a ficha nem oferece o formulario sem foto pronta
  const ficha = await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text();
  assert.match(ficha, /Envie pelo menos uma foto/); assert.ok(!ficha.includes(`action="/galerias/${g.galeriaId}/publicar"`));
  // foto apenas reservada/enviando (nao concluida) nao conta
  const trio = trioDeFoto(1);
  const r = await reservarHttp(app, app.cookieA, g.galeriaId, trio);
  const fotoId = (r.json as { foto: { id: string } }).foto.id;
  await putHttp(app, app.cookieA, g.galeriaId, fotoId, "previa", trio.previa);
  assert.equal((await publicar(app, app.cookieA, g.galeriaId, g.nome)).status, 409);
  assert.equal((await estadoDe(app, g.galeriaId)).estado, "rascunho");
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 2);
  assert.equal((await publicar(app, app.cookieA, g.galeriaId, g.nome)).status, 303);
});

test("criterio 1: confirmacao com o NOME DA CLIENTE (digitado); nome errado ou vazio nao publica; 'publicada' com auditoria", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA, "Mariana Souza");
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1);
  const ficha = await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text();
  assert.ok(ficha.includes("digite o nome da cliente: <strong>Mariana Souza</strong>"), "a tela mostra o nome da cliente");
  for (const errado of ["", "Mariana", "Outra Cliente", "mariana souza 2", "<b>Mariana Souza</b>"]) {
    const r = await publicar(app, app.cookieA, g.galeriaId, errado);
    assert.equal(r.status, 400, `"${errado}"`);
    assert.match(await r.text(), /não confere com o da cliente/);
    assert.equal((await estadoDe(app, g.galeriaId)).estado, "rascunho");
  }
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from auditoria where acao = 'galeria_publicada'"))[0].n, 0, "recusa nao gera 'publicada'");
  const ok = await publicar(app, app.cookieA, g.galeriaId, "  mariana   SOUZA ");
  assert.equal(ok.status, 303, "maiusculas e espacos extras sao tolerados");
  const est = await estadoDe(app, g.galeriaId);
  assert.equal(est.estado, "publicada");
  const ev = await app.priv<{ acao: string; usuario_id: string; entidade_id: string; detalhes: { de: string; para: string; fotos: number } }>("select acao, usuario_id, entidade_id, detalhes from auditoria where acao = 'galeria_publicada'");
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].usuario_id, ev[0].entidade_id, ev[0].detalhes], [app.usuarioA, g.galeriaId, { de: "rascunho", para: "publicada", fotos: 1 }]);
  assert.match(await (await app.pedir("/auditoria", { cookie: app.cookieA })).text(), /Galeria publicada/);
  // publicar de novo uma galeria ja publicada: recusado, sem duplicar auditoria
  assert.equal((await publicar(app, app.cookieA, g.galeriaId, g.nome)).status, 409);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from auditoria where acao = 'galeria_publicada'"))[0].n, 1);
});

test("pendencia da revisao G01: publicar define previas_expira_em (agora + dias) e o mantem MAIOR que entrega_expira_em", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1);
  assert.equal((await estadoDe(app, g.galeriaId)).previas_expira_em, null, "rascunho: sem prazo");
  const antes = Date.now();
  await publicar(app, app.cookieA, g.galeriaId, g.nome);
  const e1 = await estadoDe(app, g.galeriaId);
  const dias = (new Date(e1.previas_expira_em!).getTime() - antes) / 86_400_000;
  assert.ok(dias > 89.99 && dias < 90.01, `previas por ~90 dias (foi ${dias.toFixed(3)})`);
  // entrega com prazo MAIOR que o das previas: a nova publicacao empurra as previas para depois da entrega
  await despublicar(app, app.cookieA, g.galeriaId);
  await app.priv("update galeria set entrega_expira_em = now() + interval '200 days', entrega_liberada_em = now(), entrega_liberada_por = $2 where id = $1", [g.galeriaId, app.usuarioA]);
  await publicar(app, app.cookieA, g.galeriaId, g.nome);
  const e2 = await estadoDe(app, g.galeriaId);
  assert.ok(new Date(e2.previas_expira_em!).getTime() > new Date(e2.entrega_expira_em!).getTime(), "previas_expira_em > entrega_expira_em");
  // o prazo configuravel (1 a 365 dias) vale
  await despublicar(app, app.cookieA, g.galeriaId);
  await app.priv("update galeria set entrega_expira_em = null, entrega_liberada_em = null, entrega_liberada_por = null, previas_dias = 7 where id = $1", [g.galeriaId]);
  await publicar(app, app.cookieA, g.galeriaId, g.nome);
  const d7 = (new Date((await estadoDe(app, g.galeriaId)).previas_expira_em!).getTime() - Date.now()) / 86_400_000;
  assert.ok(d7 > 6.99 && d7 < 7.01, `7 dias (foi ${d7})`);
  // e o app_cliente enxerga as fotos (a politica exige previas_expira_em > now() com a galeria publicada)
  const [foto] = await app.priv<{ id: string }>("select id from foto where galeria_id = $1", [g.galeriaId]);
  const n = await app.banco.comGaleria(app.estudioA, g.galeriaId, (tx) => tx.consultar("select id from foto where id = $1", [foto.id]));
  assert.equal(n.length, 1, "publicada + previas no prazo: a politica RLS do app_cliente libera a foto");
});

test("criterio 2: despublicar -> 'despublicada' (com auditoria); so galeria publicada pode ser despublicada; pode publicar de novo", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1);
  assert.equal((await despublicar(app, app.cookieA, g.galeriaId)).status, 409, "rascunho nao despublica");
  await publicar(app, app.cookieA, g.galeriaId, g.nome);
  const d = await despublicar(app, app.cookieA, g.galeriaId);
  assert.equal(d.status, 303); assert.equal((await estadoDe(app, g.galeriaId)).estado, "despublicada");
  const ev = await app.priv<{ acao: string; detalhes: { de: string; para: string } }>("select acao, detalhes from auditoria where acao = 'galeria_despublicada'");
  assert.deepEqual(ev.map((x) => x.detalhes), [{ de: "publicada", para: "despublicada" }]);
  assert.equal((await despublicar(app, app.cookieA, g.galeriaId)).status, 409);
  assert.match(await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text(), /Despublicada/);
  assert.equal((await publicar(app, app.cookieA, g.galeriaId, g.nome)).status, 303, "despublicada pode ser publicada de novo");
  assert.equal((await estadoDe(app, g.galeriaId)).estado, "publicada");
  // encerrada nao publica
  await app.priv("update galeria set estado = 'encerrada' where id = $1", [g.galeriaId]);
  assert.equal((await publicar(app, app.cookieA, g.galeriaId, g.nome)).status, 409);
});

test("criterio 3: 'ver como a cliente' mostra SO as previas marcadas (nunca a alta), com a sessao da fotografa, e NAO cria link nem sessao de cliente", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  const f1 = await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1);
  const f2 = await enviarFotoHttp(app, app.cookieA, g.galeriaId, 2);
  const contar = async () => (await app.priv<{ l: number; s: number; a: number }>("select (select count(*) from galeria_link)::int as l, (select count(*) from sessao_cliente)::int as s, (select count(*) from acesso_galeria)::int as a"))[0];
  const antes = await contar();
  // rascunho: a tela avisa e NAO mostra nenhuma foto (a cliente nao ve nada)
  const rascunho = await (await app.pedir(`/galerias/${g.galeriaId}/ver`, { cookie: app.cookieA })).text();
  assert.match(rascunho, /não está publicada/); assert.deepEqual(linksDe(rascunho), []);
  assert.equal((await app.pedirCru(`/galerias/${g.galeriaId}/ver/fotos`, { cookie: app.cookieA })).status, 409);
  await publicar(app, app.cookieA, g.galeriaId, g.nome);
  const resp = await app.pedir(`/galerias/${g.galeriaId}/ver`, { cookie: app.cookieA });
  assert.equal(resp.status, 200);
  const pagina = await resp.text();
  const links = linksDe(pagina);
  assert.equal(links.length, 2, "uma previa por foto pronta");
  assert.match(pagina, /Só você vê esta tela/); assert.match(pagina, /A foto em alta não aparece aqui/);
  assert.match(pagina, /id="ver"[^>]*data-api="\/galerias\/[0-9a-f-]{36}\/ver\/fotos"/);
  for (const l of links) {
    const v = await verificarLink(app.chaves, l.replace("/arquivos/", ""), new Date());
    assert.ok(v.ok); if (!v.ok) continue;
    assert.deepEqual([v.dados.tipo, v.dados.variante], ["previa", "previa"], "o link e do tipo 'ver como a cliente' e da variante previa");
    const r = await app.pedir(l, { cookie: app.cookieA });
    assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "image/jpeg");
    const corpo = new Uint8Array(await r.arrayBuffer());
    assert.ok([f1, f2].some((f) => Buffer.compare(Buffer.from(corpo), Buffer.from(f.trio.previa)) === 0), "o conteudo servido e a PREVIA");
    assert.ok(![f1, f2].some((f) => Buffer.compare(Buffer.from(corpo), Buffer.from(f.trio.alta)) === 0), "nunca a alta");
  }
  // a API devolve so previa e miniatura (nenhum objeto/variante alta)
  const api = await (await app.pedirCru(`/galerias/${g.galeriaId}/ver/fotos`, { cookie: app.cookieA })).json() as { fotos: Array<{ previa: string; miniatura: string }>; galeria: { estado: string } };
  assert.equal(api.galeria.estado, "publicada"); assert.equal(api.fotos.length, 2);
  const texto = JSON.stringify(api);
  for (const o of [f1.objetos.alta.id, f2.objetos.alta.id]) assert.ok(!texto.includes(o) && !pagina.includes(o), "nenhuma referencia ao objeto alta");
  for (const f of api.fotos) for (const l of [f.previa, f.miniatura]) { const v = await verificarLink(app.chaves, l.replace("/arquivos/", ""), new Date()); assert.ok(v.ok && v.dados.variante !== "alta" && v.dados.tipo === "previa"); }
  // mesmo forjando um link "previa" para a ALTA com a chave certa, /arquivos recusa (variante alta nunca no modo cliente)
  const sessao = await resumoToken(app.cookieA.split("=")[1]);
  const forjado = await assinarLink(app.chaves, { estudioId: app.estudioA, galeriaId: g.galeriaId, objetoId: f1.objetos.alta.id, variante: "alta", tipo: "previa", sessaoId: sessao }, new Date());
  assert.equal((await app.pedir(`/arquivos/${forjado}`, { cookie: app.cookieA })).status, 404);
  // link de "ver como a cliente" de outra sessao (outro cookie) nao abre
  assert.equal((await app.pedir(links[0], { cookie: app.cookieB })).status, 404);
  assert.equal((await app.pedir(links[0])).status, 404);
  // NUNCA cria link nem sessao de cliente nem registro de acesso da cliente
  assert.deepEqual(await contar(), antes, "nenhum galeria_link, sessao_cliente ou acesso_galeria foi criado");
  assert.ok(!/galeria_sessao=/.test(resp.headers.get("set-cookie") ?? ""), "nenhum cookie de cliente");
});

test("criterio 9 (QA): despublicar com a galeria ABERTA faz a API e /arquivos recusarem ja na PROXIMA chamada; a tela aberta recebe o aviso", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1);
  await publicar(app, app.cookieA, g.galeriaId, g.nome);
  const aberta = await (await app.pedir(`/galerias/${g.galeriaId}/ver`, { cookie: app.cookieA })).text();
  const [linkPrevia] = linksDe(aberta);
  const api1 = await app.pedirCru(`/galerias/${g.galeriaId}/ver/fotos`, { cookie: app.cookieA });
  assert.equal(api1.status, 200);
  const linkDaApi = (await api1.json() as { fotos: Array<{ previa: string }> }).fotos[0].previa;
  assert.equal((await app.pedir(linkPrevia, { cookie: app.cookieA })).status, 200, "antes de despublicar: abre");
  assert.equal((await app.pedir(linkDaApi, { cookie: app.cookieA })).status, 200);
  // a fotografa despublica (em outra aba) com a tela de cima ainda aberta
  await despublicar(app, app.cookieA, g.galeriaId);
  // proxima chamada: API recusa e /arquivos recusa, com os MESMOS links ainda dentro da validade
  const api2 = await app.pedirCru(`/galerias/${g.galeriaId}/ver/fotos`, { cookie: app.cookieA });
  assert.equal(api2.status, 409);
  const corpo2 = await api2.json() as { erro: string; mensagem: string; fotos?: unknown };
  assert.equal(corpo2.erro, "galeria_nao_publicada"); assert.match(corpo2.mensagem, /não está publicada/); assert.equal(corpo2.fotos, undefined, "a resposta nao lista fotos");
  for (const l of [linkPrevia, linkDaApi]) {
    const r = await app.pedir(l, { cookie: app.cookieA });
    assert.equal(r.status, 404, "link ainda dentro da validade, mas a galeria foi despublicada");
    assert.ok(!(r.headers.get("content-type") ?? "").includes("image"));
  }
  // as miniaturas da PROPRIA fotografa (gestao do rascunho) continuam funcionando: despublicar nao tira as fotos dela
  const ficha = await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text();
  const mini = linksDe(ficha)[0];
  assert.equal((await app.pedir(mini, { cookie: app.cookieA })).status, 200);
  // publicar de novo: a API volta com links novos e os antigos voltam a valer (mesma galeria, mesmo objeto)
  await publicar(app, app.cookieA, g.galeriaId, g.nome);
  assert.equal((await app.pedirCru(`/galerias/${g.galeriaId}/ver/fotos`, { cookie: app.cookieA })).status, 200);
  // previas vencidas: tambem recusa (previas_expira_em no passado)
  await app.priv("update galeria set previas_expira_em = now() - interval '1 minute' where id = $1", [g.galeriaId]);
  assert.equal((await app.pedirCru(`/galerias/${g.galeriaId}/ver/fotos`, { cookie: app.cookieA })).status, 409);
  assert.equal((await app.pedir(linkPrevia, { cookie: app.cookieA })).status, 404);
  // a tela traz o script que consulta a API e mostra o aviso
  assert.match(aberta, /<script src="\/assets\/ver\.js" defer><\/script>/);
});

test("criterio 4: isolamento A x B nas rotas novas: B nao publica, despublica, ve como a cliente nem le a API da galeria de A", async () => {
  const app = await montarApp();
  const gA = await galeriaPronta(app, app.cookieA);
  await enviarFotoHttp(app, app.cookieA, gA.galeriaId, 1);
  await publicar(app, app.cookieA, gA.galeriaId, gA.nome);
  const antes = await estadoDe(app, gA.galeriaId);
  const [linkA] = linksDe(await (await app.pedir(`/galerias/${gA.galeriaId}/ver`, { cookie: app.cookieA })).text());
  for (const r of [
    await publicar(app, app.cookieB, gA.galeriaId, gA.nome), await despublicar(app, app.cookieB, gA.galeriaId),
    await app.pedir(`/galerias/${gA.galeriaId}/ver`, { cookie: app.cookieB }), await app.pedir(`/galerias/${gA.galeriaId}`, { cookie: app.cookieB }),
    await app.pedirCru(`/galerias/${gA.galeriaId}/ver/fotos`, { cookie: app.cookieB }), await app.pedir(linkA, { cookie: app.cookieB }),
  ]) assert.equal(r.status, 404);
  const depois = await estadoDe(app, gA.galeriaId);
  assert.deepEqual([depois.estado, String(depois.previas_expira_em)], [antes.estado, String(antes.previas_expira_em)], "a galeria de A nao mudou");
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from auditoria where estudio_id = $1 and acao in ('galeria_publicada', 'galeria_despublicada') and usuario_id <> $2", [app.estudioA, app.usuarioA]))[0].n, 0);
  // sem sessao: login
  for (const rota of [`/galerias/${gA.galeriaId}/ver`]) assert.equal((await app.pedir(rota)).status, 303);
  assert.equal((await app.pedirCru(`/galerias/${gA.galeriaId}/ver/fotos`)).status, 303, "sem sessao a API redireciona ao login (nao entrega JSON)");
  // so GET em ver, so POST em publicar/despublicar; origem estranha 403
  assert.equal((await app.pedir(`/galerias/${gA.galeriaId}/ver`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 405);
  assert.equal((await app.pedir(`/galerias/${gA.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {}, origin: "http://evil.example" })).status, 403);
  assert.equal((await app.pedir(`/galerias/${gA.galeriaId}/despublicar`, { cookie: app.cookieA })).status, 405);
});

test("a tela da ficha reflete cada estado (rascunho, publicada, despublicada) e escapa o nome da cliente na confirmacao", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA, "Ana <b>Lima</b> & Cia");
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 1);
  const r1 = await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text();
  assert.match(r1, /Rascunho/); assert.ok(r1.includes("Ana &lt;b&gt;Lima&lt;/b&gt; &amp; Cia")); assert.ok(!r1.includes("<b>Lima</b>"));
  assert.equal((await publicar(app, app.cookieA, g.galeriaId, "Ana <b>Lima</b> & Cia")).status, 303);
  const r2 = await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text();
  assert.match(r2, /Publicada/); assert.match(r2, /as prévias ficam disponíveis até \d{2}\/\d{2}\/\d{4}/); assert.ok(r2.includes('action="/galerias/' + g.galeriaId + '/despublicar"'));
  await despublicar(app, app.cookieA, g.galeriaId);
  assert.match(await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text(), /Despublicada/);
});
