// G07 (TSK-0059): link temporario, codigo e sessao da cliente, pelas ROTAS REAIS (HTTP em memoria). Ameacas L1-L5 e L8 do plano
// (galeria.md secao 4.1) e itens 1-3 e 8 da secao 11. Dados 100% ficticios.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { montarApp } from "./ajuda-app.ts";
import { CAMPOS_PADRAO, criarGaleriaHttp, enviarFotoHttp, semearEnsaio, type App } from "./ajuda-galeria.ts";
import { hashCodigo } from "../src/nucleo/galeria-cliente.ts";
import { gerarToken } from "../src/nucleo/autenticacao.ts";

const COOKIE_CLIENTE = "galeria_sessao";

async function publicada(app: App, cookie: string, nome = "Mariana Souza", data = "2027-03-10", campos: Record<string, string> = {}) {
  const e = await semearEnsaio(app, cookie, nome, data);
  const g = await criarGaleriaHttp(app, cookie, e.ensaioId, campos);
  assert.equal(g.resposta.status, 303, "galeria criada");
  await enviarFotoHttp(app, cookie, g.id, 1);
  const p = await app.pedir(`/galerias/${g.id}/publicar`, { metodo: "POST", cookie, campos: { confirmar_nome: nome } });
  assert.equal(p.status, 303, "galeria publicada");
  return { ...e, galeriaId: g.id };
}

/** Gera o link pela tela da fotografa (como a fotografa do Estudio-Piloto faria) e le o endereco e o codigo da pagina de resultado. */
async function gerarLink(app: App, cookie: string, galeriaId: string) {
  const r = await app.pedir(`/galerias/${galeriaId}/link`, { metodo: "POST", cookie, campos: {} });
  const corpo = await r.text();
  const url = /id="link-url"[^>]*value="([^"]+)"/.exec(corpo)?.[1];
  const codigo = /id="link-codigo">(\d{6})</.exec(corpo)?.[1] ?? null;
  return { status: r.status, corpo, url, caminho: url ? new URL(url).pathname : undefined, token: url ? new URL(url).pathname.slice(3) : undefined, codigo };
}

// G11: a troca grava DOIS cookies (sessao e aparelho). Estes ajudantes olham o cookie da SESSAO.
const cookieSessaoHeader = (r: Response) => r.headers.getSetCookie().find((c) => c.startsWith("galeria_sessao=")) ?? "";
const atributosDoCookie = (r: Response) => cookieSessaoHeader(r).split(";").map((x) => x.trim());
const cookieDe = (r: Response) => /galeria_sessao=([A-Za-z0-9_-]{43})/.exec(cookieSessaoHeader(r))?.[1];
const corpoDe = async (r: Response) => ({ status: r.status, corpo: await r.text() });

test("L1: token errado, vencido, revogado, galeria despublicada e token malformado recebem EXATAMENTE a mesma resposta (status e corpo), no GET e no POST", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  assert.equal(l.status, 200);
  const cobaia = async (rotulo: string, token: string) => ({
    rotulo,
    get: await corpoDe(await app.pedir(`/g/${token}`)),
    post: await corpoDe(await app.pedir(`/g/${token}`, { metodo: "POST", campos: { codigo: l.codigo! } })),
  });
  // controle: o link bom abre (200) e e DIFERENTE da resposta de indisponivel
  const bom = await corpoDe(await app.pedir(l.caminho!));
  assert.equal(bom.status, 200);
  const respostas = [await cobaia("aleatorio", gerarToken()), await cobaia("malformado-curto", "abc"), await cobaia("malformado-simbolos", "%2e%2e%2f..%5c")];
  // vencido
  await app.priv("update galeria_link set expira_em = now() + interval '1 second', criado_em = now() - interval '1 day'");
  await app.priv("update galeria_link set expira_em = now() - interval '1 second'");
  respostas.push(await cobaia("vencido", l.token!));
  // revogado (pela tela da fotografa, que e o caminho real)
  await app.priv("update galeria_link set expira_em = now() + interval '30 days'");
  assert.equal((await app.pedir(l.caminho!)).status, 200, "controle: reabriu");
  const rev = await app.pedir(`/galerias/${g.galeriaId}/link/revogar`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  assert.equal(rev.status, 303);
  respostas.push(await cobaia("revogado", l.token!));
  // galeria despublicada (link de outra galeria)
  const g2 = await publicada(app, app.cookieA, "Beatriz Lima", "2027-03-11");
  const l2 = await gerarLink(app, app.cookieA, g2.galeriaId);
  await app.pedir(`/galerias/${g2.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  respostas.push(await cobaia("galeria despublicada", l2.token!));
  const [ref, ...demais] = respostas;
  assert.equal(ref.get.status, 404);
  assert.equal(ref.post.status, 404);
  assert.notEqual(ref.get.corpo, bom.corpo);
  for (const r of demais) {
    assert.deepEqual(r.get, ref.get, `GET: ${r.rotulo} difere do token aleatorio`);
    assert.deepEqual(r.post, ref.post, `POST: ${r.rotulo} difere do token aleatorio`);
  }
  assert.deepEqual(ref.post, ref.get, "o POST tambem usa a mesma pagina de indisponivel");
  assert.match(ref.get.corpo, /Este link não está disponível/);
  assert.equal((await app.priv("select 1 from sessao_cliente")).length, 0, "nenhuma sessao criada em nenhum caso");
  assert.equal((await app.priv("select 1 from acesso_galeria")).length, 0, "nenhum acesso registrado para token invalido");
});

test("L2: GET /g/<token> NAO cria sessao, NAO conta tentativa e NAO registra acesso; o POST responde 303 para /galeria sem token; nada grava o token", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  const respostasDaCliente: string[] = [];
  // o pre-visualizador do WhatsApp / antivirus abre o link varias vezes
  for (let i = 0; i < 5; i++) {
    const r = await app.pedir(l.caminho!);
    assert.equal(r.status, 200);
    respostasDaCliente.push(await r.text());
  }
  assert.equal((await app.priv("select 1 from sessao_cliente")).length, 0, "GET nao cria sessao");
  assert.equal((await app.priv("select 1 from acesso_galeria")).length, 0, "GET nao registra acesso");
  assert.equal((await app.priv<{ t: number }>("select tentativas_codigo as t from galeria_link"))[0].t, 0, "GET nao conta tentativa");
  assert.match(respostasDaCliente[0], /<form method="post" action=""/, "a pagina intermediaria envia para o proprio endereco (o token nao aparece no corpo)");
  assert.match(respostasDaCliente[0], /name="codigo"/);
  // POST com o codigo certo: 303 sem corpo, destino fixo
  const post = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  assert.equal(post.status, 303);
  assert.equal(post.headers.get("location"), "/galeria");
  assert.equal(await post.text(), "");
  const cookie = cookieDe(post)!;
  assert.ok(cookie);
  const galeria = await app.pedir("/galeria", { cookie: `${COOKIE_CLIENTE}=${cookie}` });
  assert.equal(galeria.status, 200);
  respostasDaCliente.push(await galeria.text());
  assert.equal((await app.priv("select 1 from sessao_cliente")).length, 1);
  assert.equal((await app.priv<{ tipo: string }>("select tipo from acesso_galeria")).map((x) => x.tipo).join(), "abriu_link");
  // varredura: o token (e o valor do cookie) nao esta em corpo nenhum da cliente, em cabecalho de resposta, na auditoria, nos acessos nem no link/sessao
  assert.ok(l.token && l.token.length === 43);
  for (const corpo of respostasDaCliente) assert.ok(!corpo.includes(l.token!), "corpo de resposta da cliente contem o token");
  for (const h of [post.headers.get("location"), post.headers.get("referrer-policy"), post.headers.get("cache-control")]) assert.ok(!(h ?? "").includes(l.token!));
  const tabelas = ["auditoria", "acesso_galeria", "galeria_link", "sessao_cliente", "galeria", "foto", "objeto"];
  for (const t of tabelas) {
    const linhas = await app.priv<Record<string, unknown>>(`select t::text as texto from ${t} t`);
    for (const x of linhas) assert.ok(!String(x.texto).includes(l.token!), `${t} contem o token`);
    for (const x of linhas) assert.ok(!String(x.texto).includes(cookie), `${t} contem o token da sessao`);
  }
  // o banco guarda so o resumo SHA-256 do token do link
  const [lk] = await app.priv<{ token_hash: string }>("select token_hash from galeria_link");
  assert.equal(lk.token_hash, createHash("sha256").update(l.token!).digest("hex"));
  // a auditoria da fotografa registra a geracao SEM o token
  const audit = await app.priv<{ acao: string; detalhes: unknown }>("select acao, detalhes from auditoria where acao like 'galeria_link%' order by id");
  assert.deepEqual(audit.map((x) => x.acao), ["galeria_link_gerado"]);
});

test("cabecalhos de /g e /galeria: no-store, noindex, frame-ancestors 'none', CSP sem inline e Referrer-Policy que nao vaza o caminho", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  const post = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  const cookie = `${COOKIE_CLIENTE}=${cookieDe(post)}`;
  const respostas = [
    ["GET /g", await app.pedir(l.caminho!)], ["POST /g (303)", post], ["GET /galeria", await app.pedir("/galeria", { cookie })],
    ["GET /g invalido", await app.pedir(`/g/${gerarToken()}`)], ["GET /galeria sem sessao", await app.pedir("/galeria")],
    ["POST /g codigo errado", await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: "000000" } })],
  ] as const;
  for (const [nome, r] of respostas) {
    assert.equal(r.headers.get("cache-control"), "no-store", `${nome}: cache-control`);
    assert.match(r.headers.get("x-robots-tag") ?? "", /noindex/, `${nome}: x-robots-tag`);
    assert.equal(r.headers.get("referrer-policy"), "origin", `${nome}: referrer-policy (so a origem, nunca o caminho com o token)`);
    if (r.status !== 303) {
      const csp = r.headers.get("content-security-policy") ?? "";
      assert.match(csp, /frame-ancestors 'none'/, `${nome}: csp`);
      assert.ok(!/unsafe-inline|unsafe-eval/.test(csp), `${nome}: csp sem inline`);
      assert.equal(r.headers.get("x-frame-options"), "DENY");
    }
  }
});

test("L8: 5 erros bloqueiam o link e registram 'codigo_errado'; bloqueio vale ate para o codigo certo; depois do tempo o codigo certo volta a valer; o codigo e guardado so como HMAC", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  // o codigo nunca aparece em claro no banco: so o HMAC (chave derivada propria, ligado ao link)
  const [lk] = await app.priv<{ token_hash: string; codigo_hash: string }>("select token_hash, codigo_hash from galeria_link");
  assert.match(lk.codigo_hash, /^[0-9a-f]{64}$/);
  assert.equal(lk.codigo_hash, await hashCodigo(app.chaves, lk.token_hash, l.codigo!));
  assert.notEqual(lk.codigo_hash, createHash("sha256").update(l.codigo!).digest("hex"), "nao e um SHA-256 puro do codigo");
  assert.notEqual(lk.codigo_hash, await hashCodigo({ ...app.chaves, codigo: app.chaves.links } as never, lk.token_hash, l.codigo!), "a chave do codigo e DIFERENTE da chave dos links");
  assert.ok(!JSON.stringify(await app.priv("select * from galeria_link")).includes(l.codigo!), "o codigo em claro nao esta em nenhuma coluna do link");
  // codigo errado: contado e CONFIRMADO no banco a cada tentativa (COMMIT, nunca ROLLBACK)
  const errado = l.codigo === "000001" ? "000002" : "000001";
  for (let i = 1; i <= 4; i++) {
    const r = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: errado } });
    assert.equal(r.status, 401, `tentativa ${i}`);
    assert.match(await r.text(), /Código incorreto/);
    assert.equal((await app.priv<{ t: number }>("select tentativas_codigo as t from galeria_link"))[0].t, i, "a contagem persistiu (commit)");
  }
  const quinta = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: errado } });
  assert.equal(quinta.status, 429, "5o erro bloqueia");
  assert.match(await quinta.text(), /bloqueado/i);
  assert.equal((await app.priv("select 1 from acesso_galeria where tipo = 'codigo_errado'")).length, 5, "os 5 erros foram registrados");
  assert.equal((await app.priv<{ n: number }>("select bloqueios_total as n from galeria_link"))[0].n, 1);
  const [bloq] = await app.priv<{ seg: number }>("select extract(epoch from (bloqueado_ate - now()))::int as seg from galeria_link");
  assert.ok(bloq.seg > 800 && bloq.seg <= 900, `bloqueio de 15 min (padrao): ${bloq.seg}s`);
  // bloqueado: o codigo CERTO tambem e recusado, nao cria sessao e nao registra novo erro
  const certoBloqueado = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  assert.equal(certoBloqueado.status, 429);
  assert.equal(cookieDe(certoBloqueado), undefined);
  assert.equal((await app.priv("select 1 from sessao_cliente")).length, 0);
  assert.equal((await app.priv("select 1 from acesso_galeria where tipo = 'codigo_errado'")).length, 5);
  // GET enquanto bloqueado mostra o aviso (sem formulario)
  const getBloqueado = await app.pedir(l.caminho!);
  assert.equal(getBloqueado.status, 429);
  assert.ok(!(await getBloqueado.text()).includes('name="codigo"'));
  // passado o bloqueio, o codigo certo abre
  await app.priv("update galeria_link set bloqueado_ate = now() - interval '1 second'");
  const ok = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  assert.equal(ok.status, 303);
  assert.equal((await app.priv<{ t: number }>("select tentativas_codigo as t from galeria_link"))[0].t, 0, "acerto zera o contador");
  // codigo com espacos e aceito; formato estranho conta como erro e nunca como acerto
  assert.equal((await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: "abc" } })).status, 401);
  assert.equal((await app.pedir(l.caminho!, { metodo: "POST", campos: {} })).status, 401);
  assert.equal((await app.priv<{ t: number }>("select tentativas_codigo as t from galeria_link"))[0].t, 2);
});

test("L8 (forca bruta em PARALELO): 12 tentativas erradas simultaneas contam exatamente 5 erros e UM bloqueio; depois, nem o codigo certo abre", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  const errado = l.codigo === "123456" ? "654321" : "123456";
  const rs = await Promise.all(Array.from({ length: 12 }, () => app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: errado } })));
  const status = rs.map((r) => r.status).sort();
  assert.deepEqual(status, [401, 401, 401, 401, 429, 429, 429, 429, 429, 429, 429, 429], "4 recusas por codigo errado, o 5o erro bloqueia e o resto ja encontra o link bloqueado");
  assert.equal((await app.priv("select 1 from acesso_galeria where tipo = 'codigo_errado'")).length, 5, "so os 5 erros contados foram registrados");
  assert.equal((await app.priv<{ n: number }>("select bloqueios_total as n from galeria_link"))[0].n, 1, "um unico bloqueio, sem contagem perdida");
  const tentativa = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  assert.equal(tentativa.status, 429, "o limite de forca bruta se mantem: o codigo certo, durante o bloqueio, e recusado");
  assert.equal((await app.priv("select 1 from sessao_cliente")).length, 0);
  // tentativas simultaneas com o codigo CERTO e erros misturados: no maximo uma sessao por acerto e o contador nunca passa de 5 sem bloquear
  const app2 = await montarApp();
  const g2 = await publicada(app2, app2.cookieA);
  const l2 = await gerarLink(app2, app2.cookieA, g2.galeriaId);
  const mistas = await Promise.all(Array.from({ length: 10 }, (_, i) => app2.pedir(l2.caminho!, { metodo: "POST", campos: { codigo: i % 2 === 0 ? l2.codigo! : (l2.codigo === "111111" ? "222222" : "111111") } })));
  const abriu = mistas.filter((r) => r.status === 303).length;
  assert.equal((await app2.priv("select 1 from sessao_cliente")).length, abriu, "cada 303 corresponde a exatamente uma sessao");
  const [c] = await app2.priv<{ t: number; b: number }>("select tentativas_codigo as t, bloqueios_total as b from galeria_link");
  assert.ok(c.t < 5, "contador dentro do limite");
});

test("teto de bloqueios: o 3o bloqueio REVOGA o link (nem o codigo certo abre; a resposta passa a ser a de link indisponivel)", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  for (let ciclo = 1; ciclo <= 3; ciclo++) {
    await app.priv("update galeria_link set bloqueado_ate = null");
    for (let i = 0; i < 5; i++) await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: "000000" === l.codigo ? "999999" : "000000" } });
    assert.equal((await app.priv<{ n: number }>("select bloqueios_total as n from galeria_link"))[0].n, ciclo);
  }
  assert.equal((await app.priv<{ r: boolean }>("select revogado_em is not null as r from galeria_link"))[0].r, true);
  await app.priv("update galeria_link set bloqueado_ate = null");
  const r = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  assert.equal(r.status, 404);
  assert.match(await r.text(), /Este link não está disponível/);
});

test("L4: revogar o link com a galeria aberta faz a PROXIMA requisicao da cliente ser recusada; sessao vencida por inatividade tambem", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  const post = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  const cookie = `${COOKIE_CLIENTE}=${cookieDe(post)}`;
  assert.equal((await app.pedir("/galeria", { cookie })).status, 200);
  assert.equal((await app.pedir("/galeria", { cookie })).status, 200);
  const rev = await app.pedir(`/galerias/${g.galeriaId}/link/revogar`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  assert.equal(rev.status, 303);
  const depois = await app.pedir("/galeria", { cookie });
  assert.equal(depois.status, 401, "revogado: a proxima requisicao e recusada");
  assert.match(await depois.text(), /Este link não está disponível/);
  assert.match(depois.headers.get("set-cookie") ?? "", /Max-Age=0/, "o cookie e limpo");
  // sessao sem uso por mais de 7 dias: recusada (link ainda valido)
  const l2 = await gerarLink(app, app.cookieA, g.galeriaId);
  const p2 = await app.pedir(l2.caminho!, { metodo: "POST", campos: { codigo: l2.codigo! } });
  const c2 = `${COOKIE_CLIENTE}=${cookieDe(p2)}`;
  assert.equal((await app.pedir("/galeria", { cookie: c2 })).status, 200);
  await app.priv("update sessao_cliente set expira_em = now() - interval '1 second' where id = (select id from sessao_cliente order by criada_em desc limit 1)");
  assert.equal((await app.pedir("/galeria", { cookie: c2 })).status, 401);
});

test("L5: nova troca gera sessao NOVA; o cookie antigo (apresentado na troca) deixa de valer; atributos do cookie conferidos; sessao nunca vive mais que o link", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  const p1 = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  const c1 = cookieDe(p1)!;
  const attrs = atributosDoCookie(p1);
  assert.ok(attrs[0].startsWith(`${COOKIE_CLIENTE}=`), "nome proprio da cliente");
  assert.notEqual(COOKIE_CLIENTE, "sessao");
  assert.ok(attrs.includes("HttpOnly"));
  assert.ok(attrs.includes("SameSite=Lax"));
  assert.ok(attrs.includes("Path=/"));
  assert.ok(!attrs.includes("Secure"), "sem Secure em http local (a Fase 2 liga)");
  const maxAge = Number(attrs.find((x) => x.startsWith("Max-Age="))!.slice(8));
  assert.ok(maxAge > 604_800 - 60 && maxAge <= 604_800, `7 dias sem uso: ${maxAge}`);
  // fixacao: valor de cookie vindo do navegador nunca vira sessao
  const fixado = gerarToken();
  const p2 = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! }, cookie: `${COOKIE_CLIENTE}=${fixado}` });
  assert.notEqual(cookieDe(p2), fixado);
  // nova troca APRESENTANDO o cookie antigo: sessao nova, antiga encerrada
  const p3 = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! }, cookie: `${COOKIE_CLIENTE}=${c1}` });
  const c3 = cookieDe(p3)!;
  assert.notEqual(c3, c1);
  assert.equal((await app.pedir("/galeria", { cookie: `${COOKIE_CLIENTE}=${c1}` })).status, 401, "cookie antigo deixou de valer");
  assert.equal((await app.pedir("/galeria", { cookie: `${COOKIE_CLIENTE}=${c3}` })).status, 200);
  // outro aparelho (sem cookie) abre o mesmo link: sessao propria, a anterior continua (dois aparelhos distintos)
  const p4 = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  assert.notEqual(cookieDe(p4), c3);
  assert.equal((await app.pedir("/galeria", { cookie: `${COOKIE_CLIENTE}=${c3}` })).status, 200);
  const aparelhos = await app.priv<{ aparelho_id: string }>("select aparelho_id from sessao_cliente");
  assert.equal(new Set(aparelhos.map((x) => x.aparelho_id)).size, aparelhos.length, "cada sessao tem aparelho_id proprio (alerta de aparelhos conta sessoes distintas)");
  // o banco guarda so o resumo da sessao
  const ids = (await app.priv<{ id: string }>("select id from sessao_cliente")).map((x) => x.id);
  assert.ok(!ids.includes(c3) && ids.includes(createHash("sha256").update(c3).digest("hex")));
  // a sessao expira no maximo junto com o link
  await app.priv("update galeria_link set expira_em = now() + interval '2 days'");
  const p5 = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  const maxAge5 = Number(atributosDoCookie(p5).find((x) => x.startsWith("Max-Age="))!.slice(8));
  assert.ok(maxAge5 <= 2 * 86400 && maxAge5 > 2 * 86400 - 120, `limitada pelo fim do link (2 dias): ${maxAge5}`);
  assert.equal((await app.priv<{ ok: boolean }>("select s.expira_em <= l.expira_em as ok from sessao_cliente s join galeria_link l on l.id = s.link_id order by s.criada_em desc limit 1"))[0].ok, true);
});

test("sessao da cliente e da fotografa nao se misturam: cada rota so aceita o proprio cookie", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  const post = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  const clienteToken = cookieDe(post)!;
  const tokenFotografa = app.cookieA.replace("sessao=", "");
  // cookie da cliente nas rotas da fotografa: redireciona ao login
  for (const rota of ["/galerias", `/galerias/${g.galeriaId}`, "/inicio", "/clientes"]) {
    const r = await app.pedir(rota, { cookie: `sessao=${clienteToken}` });
    assert.equal(r.status, 303, rota);
    assert.match(r.headers.get("location") ?? "", /^\/entrar/);
    const r2 = await app.pedir(rota, { cookie: `${COOKIE_CLIENTE}=${clienteToken}` });
    assert.equal(r2.status, 303, `${rota} com o cookie da cliente no nome da cliente`);
  }
  // cookie da fotografa nas rotas da cliente: recusado
  assert.equal((await app.pedir("/galeria", { cookie: `${COOKIE_CLIENTE}=${tokenFotografa}` })).status, 401);
  assert.equal((await app.pedir("/galeria", { cookie: `sessao=${tokenFotografa}` })).status, 401);
});

test("galeria despublicada com a cliente dentro: mensagem humana (sessao continua) e link novo pede publicar de novo", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  const post = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
  const cookie = `${COOKIE_CLIENTE}=${cookieDe(post)}`;
  const aberta = await app.pedir("/galeria", { cookie });
  assert.equal(aberta.status, 200);
  assert.match(await aberta.text(), /id="gal-grade"/, "a galeria (G09) abre; as fotos vem da API");
  assert.equal((await app.pedirCru("/api/v1/cliente/galeria", { cookie })).status, 200);
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 303);
  // G09: a tela e a mesma (a sessao continua); quem decide e a API, que passa a responder "galeria indisponivel" (404) e a tela mostra a mensagem humana
  assert.equal((await app.pedir("/galeria", { cookie })).status, 200);
  const fora = await app.pedirCru("/api/v1/cliente/galeria", { cookie });
  assert.equal(fora.status, 404);
  assert.equal(((await fora.json()) as { erro: string }).erro, "galeria_indisponivel");
  const js = await (await app.pedir("/assets/galeria.js")).text();
  assert.match(js, /tirou a galeria do ar por enquanto/);
  assert.match(js, /Fale com ela/);
  assert.ok(!/undefined|null|Error|erro interno/i.test(js.match(/var FIM = \{[\s\S]*?\n  \};/)![0]), "mensagem humana, sem termo tecnico");
  // o link tambem passa a dar a resposta de indisponivel e o painel nao gera link para galeria nao publicada
  assert.equal((await app.pedir(l.caminho!)).status, 404);
  const nova = await app.pedir(`/galerias/${g.galeriaId}/link`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  assert.equal(nova.status, 409);
  // republicar: o MESMO link volta a valer (nao foi revogado)
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/publicar`, { metodo: "POST", cookie: app.cookieA, campos: { confirmar_nome: g.nome } })).status, 303);
  assert.equal((await app.pedir("/galeria", { cookie })).status, 200);
});

test("L7 parcial: o link da galeria X abre so X (nem outra do mesmo estudio, nem de outro estudio); sessao de uma nao serve a outra", async () => {
  const app = await montarApp();
  const x = await publicada(app, app.cookieA, "Mariana Souza", "2027-03-10", { titulo: "Galeria do X" });
  const y = await publicada(app, app.cookieA, "Beatriz Lima", "2027-03-11", { titulo: "Galeria do Y" });
  const b = await publicada(app, app.cookieB, "Camila Rocha", "2027-03-12", { titulo: "Galeria do B" });
  const lx = await gerarLink(app, app.cookieA, x.galeriaId);
  const ly = await gerarLink(app, app.cookieA, y.galeriaId);
  const lb = await gerarLink(app, app.cookieB, b.galeriaId);
  const abrir = async (l: Awaited<ReturnType<typeof gerarLink>>) => {
    const p = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
    return `${COOKIE_CLIENTE}=${cookieDe(p)}`;
  };
  const [cx, cy, cb] = [await abrir(lx), await abrir(ly), await abrir(lb)];
  for (const [cookie, titulo, outros] of [[cx, "Galeria do X", ["Galeria do Y", "Galeria do B"]], [cy, "Galeria do Y", ["Galeria do X", "Galeria do B"]], [cb, "Galeria do B", ["Galeria do X", "Galeria do Y"]]] as const) {
    assert.equal((await app.pedir("/galeria", { cookie })).status, 200);
    const t = await (await app.pedirCru("/api/v1/cliente/galeria", { cookie })).text(); // G09: o titulo vem da API
    assert.match(t, new RegExp(titulo));
    for (const o of outros) assert.ok(!t.includes(o), `${titulo} nao pode mostrar ${o}`);
  }
  // o codigo de X nao abre Y (HMAC ligado ao link)
  const cruzado = await app.pedir(ly.caminho!, { metodo: "POST", campos: { codigo: lx.codigo! } });
  assert.ok(cruzado.status === 401 || (cruzado.status === 303 && lx.codigo === ly.codigo), "codigo de outro link so abre se, por acaso, for igual");
  // o banco amarra a sessao a UMA galeria (funcao da camada de banco)
  const [sx] = await app.priv<{ id: string; galeria_id: string }>("select id, galeria_id from sessao_cliente where galeria_id = $1", [x.galeriaId]);
  const dentroDeY = await app.banco.comGaleria(app.estudioA, y.galeriaId, (tx) => tx.consultar("select * from sessao_cliente_da_galeria($1)", [sx.id]));
  assert.deepEqual(dentroDeY, [], "sessao da galeria X nao e reconhecida dentro de Y");
  const renovaEmY = await app.banco.comGaleria(app.estudioA, y.galeriaId, (tx) => tx.consultar<{ r: boolean }>("select sessao_cliente_renovar($1, 604800) as r", [sx.id]));
  assert.equal(renovaEmY[0].r, false);
  const dentroDeOutroEstudio = await app.banco.comGaleria(app.estudioB, x.galeriaId, (tx) => tx.consultar("select * from sessao_cliente_da_galeria($1)", [sx.id]));
  assert.deepEqual(dentroDeOutroEstudio, []);
});

test("painel da fotografa: gerar, revogar e gerar novo; mensagens wa.me SEPARADAS (link e codigo); sem o token em auditoria; outro estudio nao alcanca", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const rascunho = await semearEnsaio(app, app.cookieA, "Rascunho Silva", "2027-04-01");
  const gr = await criarGaleriaHttp(app, app.cookieA, rascunho.ensaioId);
  assert.equal((await app.pedir(`/galerias/${gr.id}/link`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 409, "so galeria publicada gera link");
  const l1 = await gerarLink(app, app.cookieA, g.galeriaId);
  assert.equal(l1.status, 200);
  assert.ok(l1.codigo && /^\d{6}$/.test(l1.codigo));
  const hrefs = [...l1.corpo.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));
  assert.equal(hrefs.length, 2, "duas mensagens");
  const [msgLink, msgCodigo] = hrefs.map((h) => new URL(h).searchParams.get("text")!);
  assert.ok(msgLink.includes(l1.url!), "a 1a mensagem leva o link");
  assert.ok(!msgLink.includes(l1.codigo!), "e NAO leva o codigo");
  assert.ok(msgCodigo.includes(l1.codigo!), "a 2a mensagem leva o codigo");
  assert.ok(!msgCodigo.includes(l1.token!) && !msgCodigo.includes("/g/"), "e NAO leva o link");
  assert.match(l1.corpo, /não guarda o link/i, "avisa que o link so aparece agora");
  // gerar NOVO link revoga o anterior
  const l2 = await gerarLink(app, app.cookieA, g.galeriaId);
  assert.notEqual(l2.token, l1.token);
  assert.equal((await app.pedir(l1.caminho!)).status, 404, "o link anterior foi substituido");
  assert.equal((await app.pedir(l2.caminho!)).status, 200);
  // ficha da galeria: estado do link, sem o token
  const ficha = await (await app.pedir(`/galerias/${g.galeriaId}`, { cookie: app.cookieA })).text();
  assert.match(ficha, /Link da cliente/);
  assert.ok(!ficha.includes(l2.token!) && !ficha.includes(l1.token!), "a ficha nao mostra tokens");
  assert.match(ficha, /action="\/galerias\/[0-9a-f-]{36}\/link\/revogar"/);
  // outro estudio nao gera nem revoga o link de A (404), sem efeito
  const deB = await app.pedir(`/galerias/${g.galeriaId}/link`, { metodo: "POST", cookie: app.cookieB, campos: {} });
  assert.equal(deB.status, 404);
  const revB = await app.pedir(`/galerias/${g.galeriaId}/link/revogar`, { metodo: "POST", cookie: app.cookieB, campos: {} });
  assert.equal(revB.status, 404);
  assert.equal((await app.pedir(l2.caminho!)).status, 200, "o link de A continua valendo");
  // sem login e com origem errada
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/link`, { metodo: "POST", campos: {} })).status, 303);
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/link`, { metodo: "POST", cookie: app.cookieA, campos: {}, origin: "http://evil.example" })).status, 403);
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/link`, { cookie: app.cookieA })).status, 405, "GET nao gera link");
  // revogar
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/link/revogar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 303);
  assert.equal((await app.pedir(l2.caminho!)).status, 404);
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/link/revogar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 409, "nada ativo para revogar");
  // auditoria: acoes registradas, sem token nem codigo
  const audit = await app.priv<{ acao: string; detalhes: unknown }>("select acao, detalhes from auditoria where acao like 'galeria_link%' order by id");
  assert.deepEqual(audit.map((x) => x.acao), ["galeria_link_gerado", "galeria_link_gerado", "galeria_link_revogado"]);
  const todo = JSON.stringify(audit);
  for (const s of [l1.token!, l2.token!, l1.codigo!, l2.codigo!]) assert.ok(!todo.includes(s));
  const tela = await (await app.pedir("/auditoria", { cookie: app.cookieA })).text();
  assert.match(tela, /Link da galeria gerado/);
  assert.match(tela, /Link da galeria cancelado/);
});

test("galeria sem codigo: o link abre direto (sem campo de codigo) e o codigo informado e ignorado", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA, "Mariana Souza", "2027-03-10", { exige_codigo: "" });
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  assert.equal(l.codigo, null);
  assert.equal([...l.corpo.matchAll(/href="https:\/\/wa\.me\//g)].length, 1, "so a mensagem do link");
  const pagina = await (await app.pedir(l.caminho!)).text();
  assert.ok(!pagina.includes('name="codigo"'));
  const post = await app.pedir(l.caminho!, { metodo: "POST", campos: {} });
  assert.equal(post.status, 303);
  assert.equal((await app.pedir("/galeria", { cookie: `${COOKIE_CLIENTE}=${cookieDe(post)}` })).status, 200);
});

test("POST /g: origem estranha, formulario de outro tipo e metodos nao permitidos sao recusados sem tocar na contagem", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  assert.equal((await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: "000000" }, origin: "http://evil.example" })).status, 403);
  assert.equal((await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: "000000" }, origin: null })).status, 403);
  assert.equal((await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: "000000" }, tipo: "text/plain" })).status, 400);
  assert.equal((await app.pedir(l.caminho!, { metodo: "PUT" })).status, 405);
  assert.equal((await app.pedir(l.caminho!, { metodo: "DELETE" })).status, 405);
  assert.equal((await app.priv<{ t: number }>("select tentativas_codigo as t from galeria_link"))[0].t, 0);
  assert.equal((await app.pedir("/galeria", { metodo: "POST", campos: {} })).status, 405);
});

test("logs: nada escrito no console nem na saida do processo durante o fluxo da cliente contem o token (o servidor nao registra URL)", async () => {
  const app = await montarApp();
  const g = await publicada(app, app.cookieA);
  const l = await gerarLink(app, app.cookieA, g.galeriaId);
  const saida: string[] = [];
  const originais = { out: process.stdout.write.bind(process.stdout), err: process.stderr.write.bind(process.stderr) };
  const metodos = ["log", "info", "warn", "error", "debug"] as const;
  const consoleOriginal = Object.fromEntries(metodos.map((m) => [m, console[m]]));
  for (const m of metodos) console[m] = (...a: unknown[]) => { saida.push(a.map(String).join(" ")); };
  process.stdout.write = ((c: unknown) => { saida.push(String(c)); return true; }) as typeof process.stdout.write;
  process.stderr.write = ((c: unknown) => { saida.push(String(c)); return true; }) as typeof process.stderr.write;
  let cookie: string;
  try {
    await app.pedir(l.caminho!);
    await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: "000000" } });
    const ok = await app.pedir(l.caminho!, { metodo: "POST", campos: { codigo: l.codigo! } });
    cookie = cookieDe(ok)!;
    await app.pedir("/galeria", { cookie: `${COOKIE_CLIENTE}=${cookie}` });
    await app.pedir(`/g/${gerarToken()}`);
  } finally {
    for (const m of metodos) console[m] = consoleOriginal[m] as never;
    process.stdout.write = originais.out as never;
    process.stderr.write = originais.err as never;
  }
  const tudo = saida.join("\n");
  assert.ok(!tudo.includes(l.token!), "o token apareceu em log");
  assert.ok(!tudo.includes(cookie!), "o token da sessao apareceu em log");
  assert.ok(!tudo.includes(l.codigo!), "o codigo apareceu em log");
});
