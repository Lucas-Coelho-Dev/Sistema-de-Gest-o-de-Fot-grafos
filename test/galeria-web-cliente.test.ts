// G09 (TSK-0061) + G10 (TSK-0062): galeria web da cliente e selecao de favoritas, pelas ROTAS REAIS (HTTP em memoria). Dados 100% ficticios.
// O navegador real (Playwright) fica em e2e/galeria-web.spec.ts; aqui: o que o SERVIDOR entrega e decide.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { montarApp } from "./ajuda-app.ts";
import { COOKIE_CLIENTE, abrirSessao, api, cenario, gerarLink, publicada } from "./ajuda-cliente.ts";
import { verificarLink } from "../src/nucleo/links-assinados.ts";
import { JS_GALERIA_CLIENTE } from "../src/web/galeria-cliente-js.ts";
import { CSP } from "../src/web/seguranca.ts";

const FRASE_HONESTA = "o site não impede print nem foto da tela";

// ---------------------------------------------------------------------------------------------
// G09: pagina, CSP, aviso e "so API"
// ---------------------------------------------------------------------------------------------
test("G09: /galeria e HTML do servidor SEM script inline, SEM estilo inline e respeitando a CSP; o aviso honesto vem ANTES da grade", async () => {
  const { app, cookie } = await cenario({ fotos: 2 });
  const r = await app.pedir("/galeria", { cookie });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-security-policy"), CSP);
  assert.ok(!/unsafe-inline|unsafe-eval/.test(r.headers.get("content-security-policy")!));
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.match(r.headers.get("x-robots-tag") ?? "", /noindex/);
  const corpo = await r.text();
  const scripts = [...corpo.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 1);
  for (const s of scripts) {
    assert.match(s[1], /\bsrc="\/assets\/[a-z-]+\.js"/, "todo script e um arquivo proprio");
    assert.equal(s[2].trim(), "", "nenhum script inline");
  }
  assert.ok(scripts.some((s) => /src="\/assets\/galeria\.js"/.test(s[1]) && /type="module"/.test(s[1])), "modulo JS proprio");
  assert.ok(!/\son[a-z]+\s*=/i.test(corpo.replace(/<noscript>[\s\S]*?<\/noscript>/g, "")), "sem atributo de evento inline");
  assert.ok(!/\sstyle\s*=/i.test(corpo), "sem estilo inline");
  // aviso honesto, em linguagem simples, antes da grade
  const baixo = corpo.toLowerCase();
  const aviso = baixo.indexOf(FRASE_HONESTA);
  assert.ok(aviso > 0, "o aviso diz que o site nao impede print nem foto da tela");
  assert.ok(aviso < baixo.indexOf('id="gal-grade"'), "o aviso vem antes da grade");
  assert.match(corpo, /não compartilhe estas imagens/i);
  assert.match(corpo, /só um incômodo/i, "bloqueio de clique direito descrito como incomodo, sem prometer protecao");
  // nenhum dado de foto, de galeria nem link de arquivo vai no HTML (tudo vem da API)
  assert.ok(!corpo.includes("/arquivos/"));
  assert.ok(!corpo.includes("IMG_0001"));
  // com sessao falsa ou sem sessao: pagina de link indisponivel, 401, sem a galeria
  const sem = await app.pedir("/galeria");
  assert.equal(sem.status, 401);
  assert.ok(!(await sem.text()).includes("gal-grade"));
});

test("G09: a rota /galeria nao consulta fotos nem galeria: so confere a SESSAO (todo o conteudo vem pela API v1)", async () => {
  const log: string[] = [];
  const app = await montarApp({ espiarSql: log });
  const g = await publicada(app, { fotos: 3 });
  const l = await gerarLink(app, g.galeriaId);
  const cookie = await abrirSessao(app, l);
  log.length = 0;
  const r = await app.pedir("/galeria", { cookie });
  assert.equal(r.status, 200);
  assert.ok(log.length > 0, "a sessao foi conferida");
  for (const sql of log) {
    assert.match(sql, /sessao_cliente_(localizar|renovar|da_galeria)/, `so funcoes de sessao: ${sql.slice(0, 80)}`);
    assert.ok(!/\b(foto|favorito|objeto|selecao_envio|acesso_galeria)\b/.test(sql), `nenhuma consulta de fotos: ${sql.slice(0, 80)}`);
    assert.ok(!/\bfrom\s+galeria\b/i.test(sql), `nenhuma consulta da galeria: ${sql.slice(0, 80)}`);
  }
  // codigo-fonte: a rota nao importa leitura de galeria nem de fotos
  const fonte = readFileSync(new URL("../src/web/rotas-cliente.ts", import.meta.url), "utf8");
  assert.ok(!/lerGaleriaDaCliente|galeria-cliente-api|listarFotosApi/.test(fonte));
});

test("G09: o modulo JS usa SO a API v1 (um unico fetch, para /api/v1/cliente/), escreve texto sem innerHTML e nao chama /arquivos nem a alta", async () => {
  const app = await montarApp();
  const r = await app.pedir("/assets/galeria.js");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") ?? "", /^text\/javascript/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  const js = await r.text();
  assert.equal(js, JS_GALERIA_CLIENTE);
  assert.equal(js.match(/\bfetch\(/g)?.length, 1, "um unico ponto de rede");
  assert.match(js, /var API = "\/api\/v1\/cliente\/";/);
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(js));
  assert.ok(!/\/arquivos\//.test(js), "os enderecos das fotos vem prontos da API");
  assert.ok(!/\balta\b/i.test(js), "a galeria da cliente nunca fala em foto de alta");
  // texto alternativo em toda imagem criada pelo modulo
  const criadas = js.match(/createElement\("img"\)/g)?.length ?? 0;
  const alts = js.match(/\.alt = /g)?.length ?? 0;
  assert.ok(criadas >= 2 && alts >= criadas, `toda <img> criada recebe alt (${criadas} imagens, ${alts} alts)`);
  // bloqueio de clique direito e arrastar existe e esta descrito como incomodo
  assert.match(js, /contextmenu/);
  assert.match(js, /dragstart/);
  assert.match(js, /Incomodo, NAO protecao/);
  // sem script dinamico externo
  assert.ok(!/https?:\/\//.test(js.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, "")), "nenhum endereco externo");
});

test("G09: o servidor entrega SO previa e miniatura com marca d'agua (nunca a alta): links da API, arquivos servidos e caminhos da alta", async () => {
  const { app, g, cookie } = await cenario({ fotos: 3 });
  const lista = await api(app, "fotos", { cookie });
  assert.equal(lista.json.fotos.length, 3);
  const [alta] = await app.priv<{ id: string }>("select id from objeto where variante = 'alta' limit 1");
  for (const f of lista.json.fotos as Array<{ miniatura: string; previa: string }>) {
    for (const [campo, esperada] of [["miniatura", "miniatura"], ["previa", "previa"]] as const) {
      const token = f[campo].replace("/arquivos/", "");
      const v = await verificarLink(app.chaves, token, new Date());
      assert.ok(v.ok);
      assert.equal(v.ok && v.dados.variante, esperada, `${campo} assinado como ${esperada}`);
      const arq = await app.pedirCru(f[campo], { cookie });
      assert.equal(arq.status, 200);
      assert.equal(arq.headers.get("content-type"), "image/jpeg");
      const bytes = new Uint8Array(await arq.arrayBuffer());
      const [obj] = await app.priv<{ bytes: number }>("select bytes from objeto where variante = $1 and galeria_id = $2 order by criado_em limit 1", [esperada, g.galeriaId]);
      assert.ok(bytes.length > 0 && bytes.length <= Number(obj.bytes) + 1, "e o arquivo de previa/miniatura");
    }
  }
  const [{ bytes: bytesAlta }] = await app.priv<{ bytes: number }>("select bytes from objeto where id = $1", [alta.id]);
  const [{ bytes: bytesPrevia }] = await app.priv<{ bytes: number }>("select bytes from objeto where variante = 'previa' limit 1");
  assert.ok(Number(bytesAlta) > Number(bytesPrevia), "a alta do teste e maior que a previa (tamanhos distintos)");
  assert.ok(!JSON.stringify(lista.json).includes(alta.id), "o id do objeto de alta nunca aparece na API");
});

test("G09: mensagens humanas para galeria despublicada, previas vencidas e link revogado (a tela decide pelas respostas da API)", async () => {
  const { app, g, l, cookie } = await cenario({ fotos: 1 });
  assert.equal((await api(app, "galeria", { cookie })).status, 200);
  // despublicada -> 404 galeria_indisponivel
  await app.pedir(`/galerias/${g.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  const desp = await api(app, "galeria", { cookie });
  assert.equal(desp.status, 404);
  assert.equal(desp.json.erro, "galeria_indisponivel");
  assert.equal((await api(app, "fotos", { cookie })).status, 404);
  await app.pedir(`/galerias/${g.galeriaId}/publicar`, { metodo: "POST", cookie: app.cookieA, campos: { confirmar_nome: g.nome } });
  assert.equal((await api(app, "galeria", { cookie })).status, 200);
  // previas vencidas -> mesma resposta de galeria indisponivel (a RLS esconde a galeria)
  await app.priv("update galeria set previas_expira_em = now() - interval '1 minute' where id = $1", [g.galeriaId]);
  assert.equal((await api(app, "galeria", { cookie })).json.erro, "galeria_indisponivel");
  await app.priv("update galeria set previas_expira_em = now() + interval '60 days' where id = $1", [g.galeriaId]);
  // link revogado -> 401 e a pagina de link indisponivel (sem cookie util)
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/link/revogar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 303);
  const rev = await api(app, "galeria", { cookie });
  assert.equal(rev.status, 401);
  assert.equal(rev.json.erro, "nao_autenticada");
  const pagina = await app.pedir("/galeria", { cookie });
  assert.equal(pagina.status, 401);
  assert.match(await pagina.text(), /Peça um novo link à sua fotógrafa/);
  void l;
  // os textos que a tela mostra para cada caso (tabela FIM do modulo)
  const fim = JS_GALERIA_CLIENTE.match(/var FIM = \{[\s\S]*?\n  \};/)![0];
  assert.match(fim, /Este link não está mais ativo/);
  assert.match(fim, /vencido ou ter sido cancelado/);
  assert.match(fim, /tirou a galeria do ar por enquanto/);
  assert.match(fim, /prazo para ver as prévias terminou/);
  assert.match(fim, /Fale com ela/);
  assert.ok(!/\b(undefined|null|Error|exception|500|404|401)\b/.test(fim), "sem termo tecnico");
});

// ---------------------------------------------------------------------------------------------
// G10: selecao de favoritas
// ---------------------------------------------------------------------------------------------
const fav = (app: Awaited<ReturnType<typeof montarApp>>, cookie: string, id: string, favorita = true) => api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: id, favorita } });

test("G10: fotos alem do pacote viram EXTRAS (so marca, sem cobranca); desfavoritar uma do pacote promove a primeira extra; contagem N de M", async () => {
  const { app, g, cookie } = await cenario({ fotos: 5, campos: { limite_finais: "3" } });
  const [f1, f2, f3, f4, f5] = g.fotos;
  for (const id of [f1, f2, f3]) { const r = await fav(app, cookie, id); assert.equal(r.status, 200); assert.deepEqual(r.json.extras, []); assert.equal(r.json.limite, 3); }
  const r4 = await fav(app, cookie, f4);
  assert.equal(r4.status, 200);
  assert.deepEqual(r4.json.extras, [f4]);
  assert.equal(r4.json.total, 4);
  const r5 = await fav(app, cookie, f5);
  assert.deepEqual(r5.json.extras, [f4, f5]);
  const lista = await api(app, "favoritos", { cookie });
  assert.deepEqual(lista.json.favoritos, [f1, f2, f3, f4, f5], "ordem das fotos");
  assert.deepEqual(lista.json.extras, [f4, f5], "extras = as ultimas escolhidas, alem do pacote");
  assert.equal(lista.json.limite, 3);
  assert.equal(lista.json.total, 5);
  const gal = await api(app, "galeria", { cookie });
  assert.equal(gal.json.galeria.limite_favoritos, 3);
  assert.equal(gal.json.galeria.total_favoritos, 5);
  const tirou = await fav(app, cookie, f1, false);
  assert.deepEqual(tirou.json.extras, [f5], "ao tirar uma do pacote, a primeira extra entra no pacote");
  // nenhum valor e calculado: a API nao tem campo de preco/valor
  assert.ok(!/preco|valor|cobr|r\$/i.test(JSON.stringify(lista.json)));
});

test("G10: enviar a selecao congela a lista (com nomes de arquivo, ordem e marca de extra), registra 'enviou_selecao' e trava os favoritos (API e banco)", async () => {
  const { app, g, cookie } = await cenario({ fotos: 4, campos: { limite_finais: "2" } });
  for (const id of [g.fotos[3], g.fotos[0], g.fotos[1]]) assert.equal((await fav(app, cookie, id)).status, 200); // ordem de escolha: 4, 1, 2
  const sem = await api(app, "selecao", { metodo: "POST", cookie });
  assert.equal(sem.status, 201);
  assert.equal(sem.json.selecao.total, 3);
  assert.equal(sem.json.selecao.enviada, true);
  const [envio] = await app.priv<{ total: number; lista_congelada: Array<{ foto_id: string; nome: string; ordem: number; extra: boolean }> }>("select total, lista_congelada from selecao_envio");
  assert.equal(envio.total, 3);
  assert.deepEqual(envio.lista_congelada.map((x) => x.nome), ["IMG_0001.jpg", "IMG_0002.jpg", "IMG_0004.jpg"], "ordenada pelas fotos");
  assert.deepEqual(envio.lista_congelada.map((x) => x.extra), [false, true, false], "a 4a foto foi escolhida primeiro (pacote); a 2a foi a ultima (extra)");
  const reg = await app.priv<{ tipo: string; aparelho_id: string; foto_id: string | null }>("select tipo, aparelho_id, foto_id from acesso_galeria where tipo = 'enviou_selecao'");
  assert.equal(reg.length, 1, "registro enviou_selecao");
  assert.equal(reg[0].foto_id, null);
  // travados: API recusa alteracao, de qualquer jeito
  for (const [id, favorita] of [[g.fotos[0], false], [g.fotos[2], true], [g.fotos[3], false]] as const) {
    const r = await fav(app, cookie, id, favorita);
    assert.equal(r.status, 409);
    assert.equal(r.json.erro, "selecao_ja_enviada");
  }
  assert.equal((await api(app, "selecao", { metodo: "POST", cookie })).status, 409, "nao reenvia");
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from favorito"))[0].n, 3);
  assert.equal((await api(app, "galeria", { cookie })).json.galeria.selecao_enviada, true);
  // tambem no banco, pelo papel da cliente: nem inserir nem apagar favorito depois do envio
  await assert.rejects(app.banco.comGaleria(app.estudioA, g.galeriaId, (tx) => tx.executar("insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, $3)", [app.estudioA, g.galeriaId, g.fotos[2]])));
  const apagou = await app.banco.comGaleria(app.estudioA, g.galeriaId, (tx) => tx.consultar("delete from favorito where galeria_id = $1 returning foto_id", [g.galeriaId]));
  assert.equal(apagou.length, 0);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from favorito"))[0].n, 3);
});

test("G10: sem favoritos nao envia (409 sem_favoritos); a selecao nao envia duas vezes", async () => {
  const { app, cookie } = await cenario({ fotos: 2 });
  const vazio = await api(app, "selecao", { metodo: "POST", cookie });
  assert.equal(vazio.status, 409);
  assert.equal(vazio.json.erro, "sem_favoritos");
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from selecao_envio"))[0].n, 0);
});

test("G10 painel: a fotografa ve a lista ordenada com extras marcados e exporta o TEXTO com os nomes dos arquivos", async () => {
  const { app, g, cookie } = await cenario({ fotos: 5, campos: { limite_finais: "3" }, prefixo: "DSC" });
  // antes do envio: escolhas de agora, sem exportar
  await fav(app, cookie, g.fotos[4]); await fav(app, cookie, g.fotos[0]);
  const antes = await app.pedir(`/galerias/${g.galeriaId}/selecao`, { cookie: app.cookieA });
  assert.equal(antes.status, 200);
  const htmlAntes = await antes.text();
  assert.match(htmlAntes, /A cliente ainda não enviou a seleção/);
  assert.match(htmlAntes, /DSC_0001\.jpg/);
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/selecao/exportar`, { cookie: app.cookieA })).status, 409);
  for (const id of [g.fotos[2], g.fotos[1], g.fotos[3]]) await fav(app, cookie, id); // ordem de escolha: 5,1,3,2,4 -> extras: 2 e 4
  assert.equal((await api(app, "selecao", { metodo: "POST", cookie })).status, 201);
  const pag = await app.pedir(`/galerias/${g.galeriaId}/selecao`, { cookie: app.cookieA });
  assert.equal(pag.status, 200);
  const corpo = await pag.text();
  const nomes = [...corpo.matchAll(/<li><span class="sel-n">\d+\.<\/span><strong>([^<]+)<\/strong><span class="chip( chip-extra)?">([^<]+)<\/span><\/li>/g)];
  assert.deepEqual(nomes.map((m) => m[1]), ["DSC_0001.jpg", "DSC_0002.jpg", "DSC_0003.jpg", "DSC_0004.jpg", "DSC_0005.jpg"], "ordenada pelas fotos");
  assert.deepEqual(nomes.map((m) => m[3]), ["Pacote", "Extra", "Pacote", "Extra", "Pacote"], "extras marcados");
  assert.match(corpo, /2 extras/);
  assert.match(corpo, /não calcula nem cobra nenhum valor/);
  assert.match(corpo, /href="\/galerias\/[0-9a-f-]{36}\/selecao\/exportar"/);
  const exp = await app.pedir(`/galerias/${g.galeriaId}/selecao/exportar`, { cookie: app.cookieA });
  assert.equal(exp.status, 200);
  assert.match(exp.headers.get("content-type") ?? "", /^text\/plain; charset=utf-8/);
  assert.match(exp.headers.get("content-disposition") ?? "", /^attachment; filename="selecao-[0-9a-f]{8}\.txt"$/);
  assert.equal(exp.headers.get("cache-control"), "no-store");
  const texto = await exp.text();
  const linhas = texto.split("\n");
  assert.ok(linhas.includes("DSC_0001.jpg") && linhas.includes("DSC_0003.jpg") && linhas.includes("DSC_0005.jpg"));
  const iExtras = linhas.findIndex((x) => x.startsWith("Extras"));
  assert.ok(iExtras > 0);
  assert.deepEqual(linhas.slice(iExtras + 1).filter(Boolean), ["DSC_0002.jpg", "DSC_0004.jpg"], "extras ao final, so nomes de arquivo");
  assert.deepEqual(linhas.slice(0, iExtras).filter((x) => /^DSC_/.test(x)), ["DSC_0001.jpg", "DSC_0003.jpg", "DSC_0005.jpg"]);
  assert.match(texto, /Total: 5 fotos \(pacote de 3: 3; extras: 2\)/);
  // a ficha da galeria mostra o resumo e o atalho
  const ficha = await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text();
  assert.match(ficha, /enviou a seleção/);
  assert.match(ficha, /href="\/galerias\/[0-9a-f-]{36}\/selecao"/);
});

test("G10 isolamento: estudio A x B (painel e API) e galeria X x Y (cliente) nas rotas novas", async () => {
  const app = await montarApp();
  const x = await publicada(app, { fotos: 3, prefixo: "XXX", campos: { limite_finais: "2" } });
  const y = await publicada(app, { fotos: 3, prefixo: "YYY", nome: "Beatriz Lima", data: "2027-03-11" });
  const b = await publicada(app, { fotos: 2, prefixo: "BBB", nome: "Camila Rocha", data: "2027-03-12", cookie: app.cookieB });
  const [lx, ly, lb] = [await gerarLink(app, x.galeriaId), await gerarLink(app, y.galeriaId), await gerarLink(app, b.galeriaId, app.cookieB)];
  const [cx, cy, cb] = [await abrirSessao(app, lx), await abrirSessao(app, ly), await abrirSessao(app, lb)];
  await fav(app, cx, x.fotos[0]); await fav(app, cy, y.fotos[0]); await fav(app, cb, b.fotos[0]);
  assert.equal((await api(app, "selecao", { metodo: "POST", cookie: cx })).status, 201);

  // X x Y: a sessao de X nao enxerga nem mexe em Y (mesma resposta de foto inexistente); e o envio de X nao trava Y
  const cruzada = await fav(app, cx, y.fotos[1]);
  assert.equal(cruzada.status, 404);
  assert.equal(cruzada.json.erro, "foto_nao_encontrada");
  assert.equal((await fav(app, cy, x.fotos[1])).status, 404);
  assert.equal((await fav(app, cx, b.fotos[1])).status, 404, "sessao de X x foto de outro estudio");
  assert.equal((await fav(app, cy, y.fotos[1])).status, 200, "Y segue editavel depois do envio de X");
  assert.deepEqual((await api(app, "favoritos", { cookie: cx })).json.favoritos, [x.fotos[0]]);
  assert.deepEqual((await api(app, "favoritos", { cookie: cy })).json.favoritos, [y.fotos[0], y.fotos[1]]);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from selecao_envio"))[0].n, 1);

  // A x B no painel: B nao ve selecao, exportacao, acessos nem protecao da galeria de A (mesma resposta de "nao encontrado"), e vice-versa
  for (const sufixo of ["selecao", "selecao/exportar", "acessos", "protecao"]) {
    const deB = await app.pedir(`/galerias/${x.galeriaId}/${sufixo}`, { cookie: app.cookieB });
    assert.equal(deB.status, 404, `B x ${sufixo}`);
    const corpo = await deB.text();
    assert.ok(!corpo.includes("XXX_") && !corpo.includes("Mariana"), `${sufixo}: nada de A vaza para B`);
    const deA = await app.pedir(`/galerias/${b.galeriaId}/${sufixo}`, { cookie: app.cookieA });
    assert.equal(deA.status, 404, `A x ${sufixo}`);
    const semLogin = await app.pedir(`/galerias/${x.galeriaId}/${sufixo}`);
    assert.ok(semLogin.status === 303 || semLogin.status === 401, `${sufixo} sem login: ${semLogin.status}`);
    assert.notEqual(semLogin.status, 200);
    // a sessao da cliente nao abre o painel
    const comCliente = await app.pedir(`/galerias/${x.galeriaId}/${sufixo}`, { cookie: cx });
    assert.ok(comCliente.status === 303 || comCliente.status === 401, `${sufixo} com cookie da cliente: ${comCliente.status}`);
  }
  // cada fotografa ve so a propria selecao
  const selA = await (await app.pedir(`/galerias/${x.galeriaId}/selecao`, { cookie: app.cookieA })).text();
  assert.match(selA, /XXX_0001\.jpg/);
  assert.ok(!selA.includes("YYY_") && !selA.includes("BBB_"));
  // o cookie da fotografa nao vale na API da cliente
  assert.equal((await api(app, "favoritos", { cookie: app.cookieA })).status, 401);
  void COOKIE_CLIENTE;
});
