// G08b (TSK-0071): ajustes de seguranca apontados pela revisao QA da G08.
// (1) teto de sessoes ativas por link + total de eventos por link limitado; (2) recurso especial da API (__proto__ etc.) = 404 JSON de rota inexistente;
// (3) favoritar e enviar selecao com trava (SELECT ... FOR UPDATE) na linha da galeria; (4) ehJson compara o tipo MIME exato (application/jsonp = 403).
// Dados 100% ficticios; rotas reais (HTTP em memoria).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { montarApp } from "./ajuda-app.ts";
import { abrirSessao, abrirSessaoCompleta, api, cenario, gerarLink, publicada } from "./ajuda-cliente.ts";
import { ALERTA_APARELHOS_PADRAO, parametrosCliente, TETO_SESSOES_POR_LINK } from "../src/nucleo/galeria-cliente.ts";
import { ehJson } from "../src/web/respostas.ts";
import { LIMITE_ACOES, LIMITE_ACOES_LINK, LIMITE_EVENTOS, LIMITE_EVENTOS_LINK } from "../src/web/rotas-cliente-api.ts";

// ---------------------------------------------------------------------------------------------
// (1) Teto de sessoes por link
// ---------------------------------------------------------------------------------------------
test("(1) o teto de sessoes por link e maior que o limiar do alerta de aparelhos (o alerta vem ANTES da recusa)", () => {
  assert.equal(TETO_SESSOES_POR_LINK, 10);
  assert.ok(ALERTA_APARELHOS_PADRAO < TETO_SESSOES_POR_LINK);
  assert.equal(parametrosCliente().alertaAparelhos, 5);
  assert.equal(parametrosCliente({ alertaAparelhos: 9 }).alertaAparelhos, 9);
  assert.throws(() => parametrosCliente({ alertaAparelhos: TETO_SESSOES_POR_LINK }), /alertaAparelhos/, "limiar igual ou maior que o teto: o alerta nunca viria antes da recusa");
  assert.throws(() => parametrosCliente({ alertaAparelhos: 0 }), /alertaAparelhos/);
});

test("(1) acima do teto de sessoes a troca e recusada com mensagem clara; nada e criado; o mesmo aparelho continua podendo reabrir", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 1 });
  const l = await gerarLink(app, g.galeriaId);
  const sessoes: string[] = [];
  const aparelhos: string[] = [];
  for (let i = 1; i <= TETO_SESSOES_POR_LINK; i++) {
    const r = await abrirSessaoCompleta(app, l); // cada chamada sem cookie de aparelho = aparelho NOVO
    assert.equal(r.status, 303, `sessao ${i}`);
    sessoes.push(r.cookie); aparelhos.push(r.aparelho!);
  }
  const antes = await app.priv<{ n: number }>("select count(*)::int as n from sessao_cliente");
  assert.equal(antes[0].n, TETO_SESSOES_POR_LINK);

  const recusada = await abrirSessaoCompleta(app, l);
  assert.equal(recusada.status, 429);
  assert.equal(recusada.sessao, null, "nenhum cookie de sessao");
  const corpo = await recusada.resposta.text();
  assert.match(corpo, /Este link já foi aberto em muitos aparelhos/);
  assert.match(corpo, /Peça um novo link à sua fotógrafa/);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from sessao_cliente"))[0].n, TETO_SESSOES_POR_LINK, "nenhuma sessao nova");
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from acesso_galeria where tipo = 'abriu_link'"))[0].n, TETO_SESSOES_POR_LINK, "a recusa nao vira 'abriu_link'");

  // um aparelho que JA tem sessao reabre o link: a sessao dele e SUBSTITUIDA (nao consome vaga) e a antiga deixa de valer
  const volta = await abrirSessaoCompleta(app, l, { aparelho: aparelhos[3], sessaoAnterior: sessoes[3].split("=")[1] });
  assert.equal(volta.status, 303);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from sessao_cliente"))[0].n, TETO_SESSOES_POR_LINK);
  assert.equal((await api(app, "galeria", { cookie: sessoes[3] })).status, 401, "a sessao antiga do aparelho foi encerrada");
  assert.equal((await api(app, "galeria", { cookie: volta.cookie })).status, 200);
  assert.equal((await api(app, "galeria", { cookie: sessoes[0] })).status, 200, "as outras sessoes seguem valendo");

  // sessao VENCIDA nao ocupa vaga e e limpa (so as do proprio link) na proxima troca
  await app.priv("update sessao_cliente set expira_em = now() - interval '1 hour' where id in (select id from sessao_cliente order by criada_em limit 3)");
  const nova = await abrirSessaoCompleta(app, l);
  assert.equal(nova.status, 303, "com 3 vencidas ha vaga de novo");
  const [{ n: restam }] = await app.priv<{ n: number }>("select count(*)::int as n from sessao_cliente");
  assert.equal(restam, TETO_SESSOES_POR_LINK - 3 + 1, "as 3 vencidas foram apagadas");
});

test("(1) o teto vale por LINK: um link novo (galeria igual) recomeca; sessao de outro link nao conta", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 1 });
  const l1 = await gerarLink(app, g.galeriaId);
  for (let i = 0; i < TETO_SESSOES_POR_LINK; i++) assert.equal((await abrirSessaoCompleta(app, l1)).status, 303);
  assert.equal((await abrirSessaoCompleta(app, l1)).status, 429);
  const l2 = await gerarLink(app, g.galeriaId); // o link anterior e revogado; as sessoes dele deixam de valer
  assert.equal((await abrirSessaoCompleta(app, l1)).status, 404, "link antigo: a mesma pagina de link indisponivel");
  assert.equal((await abrirSessaoCompleta(app, l2)).status, 303, "link novo: teto zerado");
  // outra galeria e outro estudio: contadores independentes
  const g2 = await publicada(app, { fotos: 1, nome: "Helena Prado", data: "2027-04-12", cookie: app.cookieB });
  const l3 = await gerarLink(app, g2.galeriaId, app.cookieB);
  assert.equal((await abrirSessaoCompleta(app, l3)).status, 303);
});

test("(1) o TOTAL de eventos e de acoes por LINK fica limitado, mesmo com varias sessoes (cada uma abaixo do proprio limite)", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 2 });
  const l = await gerarLink(app, g.galeriaId);
  const cookies: string[] = [];
  for (let i = 0; i < TETO_SESSOES_POR_LINK; i++) cookies.push(await abrirSessao(app, l));
  // sem o limite por link, 10 sessoes x 120 eventos = 1200; com ele, no maximo 400 no total
  assert.ok(TETO_SESSOES_POR_LINK * LIMITE_EVENTOS.maximo > LIMITE_EVENTOS_LINK.maximo);
  let aceitos = 0;
  let recusados429 = 0;
  for (const cookie of cookies) {
    for (let k = 0; k < LIMITE_EVENTOS.maximo - 20; k++) { // sempre abaixo do limite da propria sessao
      const r = await api(app, "eventos", { metodo: "POST", cookie, corpo: { tipo: "viu_galeria" } });
      if (r.status === 201) aceitos++;
      else { assert.equal(r.status, 429); assert.equal(r.json.erro, "muitos_pedidos"); assert.match(r.json.mensagem, /neste link/); assert.ok(Number(r.headers.get("retry-after")) >= 1); recusados429++; break; }
    }
  }
  assert.equal(aceitos, LIMITE_EVENTOS_LINK.maximo, "o total de eventos aceitos por link e exatamente o limite do link");
  assert.ok(recusados429 > 0);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from acesso_galeria where tipo = 'viu_galeria'"))[0].n, LIMITE_EVENTOS_LINK.maximo, "so os aceitos viraram registro");

  // acoes (favoritar/desfavoritar): mesmo raciocinio
  let acoes = 0;
  for (const cookie of cookies) {
    for (let k = 0; k < LIMITE_ACOES.maximo - 10; k++) {
      const r = await api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0], favorita: k % 2 === 0 } });
      if (r.status === 200) acoes++; else { assert.equal(r.status, 429); break; }
    }
  }
  assert.equal(acoes, LIMITE_ACOES_LINK.maximo);
});

test("(1) a recusa por teto fica no banco (funcao sessao_cliente_criar) e o limite de 10 esta escrito na migracao", async () => {
  const app = await montarApp();
  const fonte = await app.priv<{ src: string }>("select prosrc as src from pg_proc where proname = 'sessao_cliente_criar'");
  assert.match(fonte[0].src, /c_max_sessoes constant integer := 10/);
  assert.match(fonte[0].src, /teto_sessoes/);
});

// ---------------------------------------------------------------------------------------------
// (2) /api/v1/cliente/__proto__ & cia = o mesmo 404 JSON de rota inexistente
// ---------------------------------------------------------------------------------------------
test("(2) __proto__, constructor, toString e outras propriedades herdadas respondem o MESMO 404 JSON de recurso inexistente (nunca 400 text/plain)", async () => {
  const { app, cookie } = await cenario({ fotos: 1 });
  const base = await api(app, "recurso-que-nao-existe", { cookie });
  assert.equal(base.status, 404);
  assert.equal(base.json.erro, "nao_encontrada");
  for (const nome of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "isPrototypeOf", "__defineGetter__"]) {
    for (const metodo of ["GET", "POST"]) {
      const r = await api(app, nome, { cookie, metodo });
      assert.equal(r.status, 404, `${metodo} ${nome}`);
      assert.match(r.headers.get("content-type") ?? "", /^application\/json/, `${nome}: JSON, nao text/plain`);
      assert.deepEqual(r.json, base.json, `${nome}: corpo igual ao de rota inexistente`);
      assert.equal(r.headers.get("x-api-versao"), "1");
    }
  }
  // sem sessao continua 401 (a sessao e conferida antes de revelar se o recurso existe)
  assert.equal((await api(app, "__proto__")).status, 401);
  // os recursos reais seguem funcionando
  assert.equal((await api(app, "galeria", { cookie })).status, 200);
});

test("(2) o codigo usa Map (nao objeto) para a lista de recursos", () => {
  const fonte = readFileSync(new URL("../src/web/rotas-cliente-api.ts", import.meta.url), "utf8");
  assert.match(fonte, /const METODOS: ReadonlyMap<string, readonly string\[\]> = new Map\(/);
  assert.match(fonte, /METODOS\.get\(recurso\)/);
  assert.doesNotMatch(fonte, /METODOS\[recurso\]/);
});

// ---------------------------------------------------------------------------------------------
// (3) Trava na linha da galeria
// ---------------------------------------------------------------------------------------------
test("(3) favoritar e enviar selecao chamam a trava da galeria ANTES de ler/gravar; a trava e SELECT ... FOR UPDATE", async () => {
  const fonte = readFileSync(new URL("../src/nucleo/galeria-cliente-api.ts", import.meta.url), "utf8");
  for (const nome of ["alterarFavoritoApi", "enviarSelecaoApi"]) {
    const ini = fonte.indexOf(`export async function ${nome}`);
    assert.ok(ini > 0, nome);
    const corpo = fonte.slice(ini, fonte.indexOf("\n}\n", ini));
    const trava = corpo.indexOf("travarGaleria(tx)");
    assert.ok(trava > 0, `${nome} chama travarGaleria(tx)`);
    const primeiraLeitura = corpo.search(/\btx\.(consultar|executar)\b/);
    assert.ok(primeiraLeitura > 0, `${nome} usa tx`);
    assert.ok(trava < primeiraLeitura, `${nome}: a trava vem antes da primeira leitura`);
  }
  const app = await montarApp();
  const f = await app.priv<{ src: string }>("select prosrc as src from pg_proc where proname = 'galeria_travar_cliente'");
  assert.match(f[0].src, /for update/i);
  assert.match(f[0].src, /current_setting\('app\.galeria_id'/, "usa so a galeria da transacao, nunca um id do chamador");
});

test("(3) galeria_travar_cliente: true para a galeria publicada da transacao, false se despublicada; nao serve a outro papel", async () => {
  const { app, g } = await cenario({ fotos: 1 });
  const estudio = app.estudioA;
  const trava = () => app.banco.comGaleria(estudio, g.galeriaId, (tx) => tx.consultar<{ ok: boolean }>("select galeria_travar_cliente() as ok"));
  assert.equal((await trava())[0].ok, true);
  const desp = await app.pedir(`/galerias/${g.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  assert.equal(desp.status, 303);
  assert.equal((await trava())[0].ok, false);
  // o app_cliente nao ganhou UPDATE em galeria (a trava vai pela funcao)
  await assert.rejects(app.banco.comGaleria(estudio, g.galeriaId, (tx) => tx.consultar("select id from galeria where id = $1 for update", [g.galeriaId])), /permission denied|nao|policy/i);
});

test("(3) corrida: varios favoritos e o envio da selecao ao mesmo tempo terminam consistentes (lista enviada = favoritos gravados) e o extra e so marca", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 8, campos: { limite_finais: "3", limite_previas: "10" } });
  const l = await gerarLink(app, g.galeriaId);
  const cookie = await abrirSessao(app, l);
  const respostas = await Promise.all([
    ...g.fotos.map((id) => api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: id, favorita: true } })),
    api(app, "selecao", { metodo: "POST", cookie }),
  ]);
  for (const r of respostas.slice(0, -1)) assert.ok(r.status === 200 || r.status === 409, `favorito: ${r.status}`);
  const envio = respostas.at(-1)!;
  assert.ok(envio.status === 201 || envio.status === 409, `envio: ${envio.status} ${envio.texto}`);
  const [fav] = await app.priv<{ n: number }>("select count(*)::int as n from favorito");
  const sel = await app.priv<{ total: number; lista_congelada: Array<{ extra: boolean }> }>("select total, lista_congelada from selecao_envio");
  if (envio.status === 201) {
    assert.equal(sel.length, 1);
    assert.equal(sel[0].total, fav.n, "o que foi congelado e exatamente o que ficou gravado (nenhum favorito furou a trava)");
    assert.equal(sel[0].lista_congelada.length, fav.n);
    assert.equal(sel[0].lista_congelada.filter((x) => x.extra).length, Math.max(0, fav.n - 3), "alem do pacote de 3, so marca de extra");
  }
  // depois do envio, nenhum favorito muda
  const depois = await api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0], favorita: false } });
  assert.equal(depois.status, 409);
  assert.equal(depois.json.erro, "selecao_ja_enviada");
});

// ---------------------------------------------------------------------------------------------
// (4) ehJson: tipo MIME exato
// ---------------------------------------------------------------------------------------------
test("(4) ehJson compara o tipo MIME exato: application/jsonp e parecidos sao recusados; application/json com parametro e aceito", () => {
  const req = (tipo: string | null) => new Request("http://127.0.0.1:4320/x", { method: "POST", headers: tipo === null ? {} : { "content-type": tipo }, body: "{}" });
  assert.equal(ehJson(req("application/json")), true);
  assert.equal(ehJson(req("application/json; charset=utf-8")), true);
  assert.equal(ehJson(req("Application/JSON")), true);
  assert.equal(ehJson(req(" application/json ;charset=utf-8")), true);
  for (const ruim of ["application/jsonp", "application/json-patch+json", "application/jsonx", "text/json", "application/x-www-form-urlencoded", "text/plain", "application/json5", ""]) {
    assert.equal(ehJson(req(ruim)), false, ruim);
  }
  assert.equal(ehJson(new Request("http://127.0.0.1:4320/x", { method: "POST", body: "x" })), false, "texto simples");
});

test("(4) na API da cliente, application/jsonp (e afins) em POST e recusado com 403 tipo_de_conteudo_invalido; application/json segue valendo", async () => {
  const { app, cookie } = await cenario({ fotos: 1 });
  for (const tipo of ["application/jsonp", "application/json-patch+json", "application/jsonx", "text/json"]) {
    const r = await api(app, "eventos", { metodo: "POST", cookie, corpo: { tipo: "viu_galeria" }, tipo });
    assert.equal(r.status, 403, tipo);
    assert.equal(r.json.erro, "tipo_de_conteudo_invalido", tipo);
  }
  const ok = await api(app, "eventos", { metodo: "POST", cookie, corpo: { tipo: "viu_galeria" }, tipo: "application/json; charset=utf-8" });
  assert.equal(ok.status, 201);
  const nenhum = await api(app, "eventos", { metodo: "POST", cookie, corpo: { tipo: "viu_galeria" }, tipo: null });
  assert.equal(nenhum.status, 403);
});
