// G08 (TSK-0060): API v1 da cliente (/api/v1/cliente/*) pelas ROTAS REAIS (HTTP em memoria). Dados 100% ficticios.
// Criterios: 1 contrato (docs/api-cliente-v1.md), 2 sessoes (L7), 3 CSRF (L6), 4 F13, 5 sem alta/sem dados da cliente, 6 /eventos so web, 7 limites e identidade da sessao.
// Tambem cobre as pendencias da revisao da G07: (a) XSS, (b) token malformado, (c) editar exige_codigo com link ativo.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { montarApp } from "./ajuda-app.ts";
import { CAMPOS_PADRAO, criarGaleriaHttp, enviarFotoHttp, putHttp, reservarHttp, semearEnsaio, type App } from "./ajuda-galeria.ts";
import { trioDeFoto } from "./jpeg-sintetico.ts";
import { gerarToken } from "../src/nucleo/autenticacao.ts";
import { verificarLink } from "../src/nucleo/links-assinados.ts";
import { REGISTRO_ROTAS, resolverRota } from "../src/web/registro-rotas.ts";
import { LIMITE_ACOES, LIMITE_EVENTOS } from "../src/web/rotas-cliente-api.ts";
import { LimitePorSessao } from "../src/nucleo/limite-sessao.ts";

const COOKIE_CLIENTE = "galeria_sessao";
const NOME_CLIENTE = "Mariana Souza";
const TEXTO_MARCA = "Marca Ficticia #ABC123";

// ---------------------------------------------------------------------------------------------
// Cenario
// ---------------------------------------------------------------------------------------------
async function publicada(app: App, o: { fotos?: number; campos?: Record<string, string>; nome?: string; data?: string; cookie?: string } = {}) {
  const cookie = o.cookie ?? app.cookieA;
  const nome = o.nome ?? NOME_CLIENTE;
  const e = await semearEnsaio(app, cookie, nome, o.data ?? "2027-03-10");
  const g = await criarGaleriaHttp(app, cookie, e.ensaioId, { texto_marca: TEXTO_MARCA, ...(o.campos ?? {}) });
  assert.equal(g.resposta.status, 303, "galeria criada");
  const fotos: string[] = [];
  for (let i = 1; i <= (o.fotos ?? 2); i++) fotos.push((await enviarFotoHttp(app, cookie, g.id, i)).fotoId);
  const p = await app.pedir(`/galerias/${g.id}/publicar`, { metodo: "POST", cookie, campos: { confirmar_nome: nome } });
  assert.equal(p.status, 303, "galeria publicada");
  return { ...e, galeriaId: g.id, fotos };
}

async function gerarLink(app: App, galeriaId: string, cookie = app.cookieA) {
  const r = await app.pedir(`/galerias/${galeriaId}/link`, { metodo: "POST", cookie, campos: {} });
  const corpo = await r.text();
  const url = /id="link-url"[^>]*value="([^"]+)"/.exec(corpo)?.[1];
  assert.ok(url, "link gerado");
  return { caminho: new URL(url).pathname, codigo: /id="link-codigo">(\d{6})</.exec(corpo)?.[1] ?? null };
}

/** Abre uma sessao NOVA da cliente (como o navegador: POST /g/<token> com o codigo) e devolve o cabecalho Cookie. */
async function abrirSessao(app: App, l: { caminho: string; codigo: string | null }): Promise<string> {
  const r = await app.pedir(l.caminho, { metodo: "POST", campos: l.codigo ? { codigo: l.codigo } : {} });
  assert.equal(r.status, 303);
  const t = /galeria_sessao=([A-Za-z0-9_-]{43})/.exec(r.headers.get("set-cookie") ?? "")?.[1];
  assert.ok(t, "cookie da cliente");
  return `${COOKIE_CLIENTE}=${t}`;
}

async function cenario(o: Parameters<typeof publicada>[1] = {}) {
  const app = await montarApp();
  const g = await publicada(app, o);
  const l = await gerarLink(app, g.galeriaId);
  const cookie = await abrirSessao(app, l);
  return { app, g, l, cookie };
}

interface OpcoesApi { metodo?: string; cookie?: string; corpo?: unknown; tipo?: string | null; origin?: string | null }
/** codigo de erro -> status em que apareceu (conferido contra a tabela de erros do documento no ultimo teste). */
const ERROS_VISTOS = new Map<string, Set<number>>();
async function api(app: App, rota: string, o: OpcoesApi = {}) {
  const metodo = o.metodo ?? "GET";
  const corpo = o.corpo === undefined ? (metodo === "POST" ? "{}" : undefined) : typeof o.corpo === "string" ? o.corpo : JSON.stringify(o.corpo);
  const r = await app.pedirCru(`/api/v1/cliente/${rota}`, {
    metodo, cookie: o.cookie, corpo, origin: o.origin,
    tipo: o.tipo === null ? undefined : (o.tipo ?? (metodo === "POST" ? "application/json" : undefined)),
  });
  const texto = await r.text();
  let json: Record<string, any> | null = null;
  try { json = JSON.parse(texto); } catch { /* nao era JSON */ }
  if (json && typeof json.erro === "string") (ERROS_VISTOS.get(json.erro) ?? ERROS_VISTOS.set(json.erro, new Set()).get(json.erro)!).add(r.status);
  return { status: r.status, headers: r.headers, texto, json: json as Record<string, any> };
}

const novaUuid = () => crypto.randomUUID();

// ---------------------------------------------------------------------------------------------
// 1) Contrato: formato de cada rota conferido contra docs/api-cliente-v1.md
// ---------------------------------------------------------------------------------------------
const DOC = readFileSync(new URL("../docs/api-cliente-v1.md", import.meta.url), "utf8");

/** Tabela "#### <titulo>" da secao "## <METODO> /api/v1/cliente/<rota>" do documento: caminho do campo -> tipo. */
function tabelaDoc(metodo: string, rota: string, titulo: "Resposta" | "Pedido"): Map<string, string> {
  const secao = DOC.split(/^## /m).find((s) => s.startsWith(`${metodo} /api/v1/cliente/${rota}\n`));
  assert.ok(secao, `documento sem a secao ${metodo} ${rota}`);
  const bloco = secao.split(/^#### /m).find((s) => s.startsWith(titulo));
  assert.ok(bloco, `${metodo} ${rota}: sem "#### ${titulo}"`);
  const m = new Map<string, string>();
  for (const l of bloco.split("\n")) {
    const c = /^\|\s*`([^`]+)`\s*\|\s*([^|]+?)\s*\|/.exec(l);
    if (c) m.set(c[1], c[2]);
  }
  return m;
}

function tipoReal(v: unknown): string {
  if (v === null) return "nulo";
  if (Array.isArray(v)) return "lista";
  if (typeof v === "object") return "objeto";
  if (typeof v === "boolean") return "booleano";
  if (typeof v === "number") return Number.isInteger(v) ? "inteiro" : "numero";
  if (typeof v === "string") return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v) ? "data" : "texto";
  return "desconhecido";
}
function achatar(v: unknown, prefixo: string, saida: Map<string, Set<string>>): void {
  const add = (c: string, t: string) => { (saida.get(c) ?? saida.set(c, new Set()).get(c)!).add(t); };
  if (Array.isArray(v)) {
    add(prefixo, "lista");
    for (const x of v) {
      if (x !== null && typeof x === "object" && !Array.isArray(x)) for (const [k, y] of Object.entries(x)) achatar(y, `${prefixo}[].${k}`, saida);
      else add(`${prefixo}[]`, tipoReal(x));
    }
  } else if (v !== null && typeof v === "object") {
    if (prefixo) add(prefixo, "objeto");
    for (const [k, x] of Object.entries(v)) achatar(x, prefixo ? `${prefixo}.${k}` : k, saida);
  } else add(prefixo, tipoReal(v));
}
function tipoConfere(doc: string, real: string): boolean {
  const aceitaNulo = / ou nulo$/.test(doc);
  const base = doc.replace(/ ou nulo$/, "");
  if (real === "nulo") return aceitaNulo;
  return real === base || (base === "texto" && real === "data");
}
function conferirContrato(metodo: string, rota: string, observados: Array<Record<string, unknown>>): void {
  const doc = tabelaDoc(metodo, rota, "Resposta");
  const vistos = new Map<string, Set<string>>();
  for (const o of observados) achatar(o, "", vistos);
  assert.deepEqual([...vistos.keys()].sort(), [...doc.keys()].sort(), `${metodo} ${rota}: campos reais x documento`);
  for (const [campo, tipos] of vistos) for (const t of tipos) assert.ok(tipoConfere(doc.get(campo)!, t), `${metodo} ${rota}: ${campo} e ${t}, o documento diz "${doc.get(campo)}"`);
}

test("1) contrato: cada rota devolve exatamente os campos e tipos de docs/api-cliente-v1.md", async () => {
  const { app, g, cookie } = await cenario({ fotos: 2 });
  const gal = await api(app, "galeria", { cookie });
  assert.equal(gal.status, 200);
  const fotos = await api(app, "fotos", { cookie });
  assert.equal(fotos.status, 200);
  assert.equal(fotos.json.fotos.length, 2);
  const fav0 = await api(app, "favoritos", { cookie });
  const sel0 = await api(app, "selecao", { cookie });
  const f1 = await api(app, "favoritos", { cookie, metodo: "POST", corpo: { foto_id: g.fotos[0], favorita: true } });
  assert.equal(f1.status, 200);
  const fav1 = await api(app, "favoritos", { cookie });
  assert.deepEqual(fav1.json.favoritos, [g.fotos[0]]);
  // G10: com o pacote reduzido para 1 foto, a 2a escolha vira extra (amostra de `extras` para o contrato)
  await app.priv("update galeria set limite_finais = 1 where id = $1", [g.galeriaId]);
  const f2 = await api(app, "favoritos", { cookie, metodo: "POST", corpo: { foto_id: g.fotos[1], favorita: true } });
  assert.equal(f2.status, 200);
  assert.deepEqual(f2.json.extras, [g.fotos[1]]);
  const fav2 = await api(app, "favoritos", { cookie });
  assert.deepEqual(fav2.json.extras, [g.fotos[1]]);
  const ev = await api(app, "eventos", { cookie, metodo: "POST", corpo: { tipo: "abriu_foto", foto_id: g.fotos[0] } });
  assert.equal(ev.status, 201);
  const env = await api(app, "selecao", { cookie, metodo: "POST" });
  assert.equal(env.status, 201);
  const sel1 = await api(app, "selecao", { cookie });
  const gal2 = await api(app, "galeria", { cookie });
  assert.equal(gal2.json.galeria.selecao_enviada, true);
  conferirContrato("GET", "galeria", [gal.json, gal2.json]);
  conferirContrato("GET", "fotos", [fotos.json]);
  conferirContrato("GET", "favoritos", [fav1.json, fav2.json]);
  assert.equal(fav0.json.total, 0);
  conferirContrato("POST", "favoritos", [f1.json, f2.json]);
  conferirContrato("GET", "selecao", [sel0.json, sel1.json]);
  conferirContrato("POST", "selecao", [env.json]);
  conferirContrato("POST", "eventos", [ev.json]);
  // pedidos aceitos: o documento lista exatamente os campos que as rotas aceitam
  assert.deepEqual([...tabelaDoc("POST", "favoritos", "Pedido").keys()].sort(), ["favorita", "foto_id"]);
  assert.deepEqual([...tabelaDoc("POST", "eventos", "Pedido").keys()].sort(), ["foto_id", "tipo"]);
  assert.equal(gal.json.versao, 1);
  assert.equal(gal.headers.get("x-api-versao"), "1");
  // valores de sanidade
  assert.equal(gal.json.galeria.titulo, CAMPOS_PADRAO.titulo);
  assert.equal(gal.json.galeria.texto_marca, TEXTO_MARCA);
  assert.equal(gal.json.galeria.total_fotos, 2);
  assert.equal(gal.json.galeria.limite_favoritos, 40);
  assert.equal(gal.json.sessao.canal, "web");
  assert.deepEqual(Object.keys(fotos.json.fotos[0]).sort(), ["altura", "favorita", "id", "largura", "miniatura", "nome_exibicao", "ordem", "previa"]);
});

// ---------------------------------------------------------------------------------------------
// 2) Sessoes (L7)
// ---------------------------------------------------------------------------------------------
const ROTAS_API: Array<[string, string]> = [["galeria", "GET"], ["fotos", "GET"], ["favoritos", "GET"], ["selecao", "GET"], ["favoritos", "POST"], ["selecao", "POST"], ["eventos", "POST"]];

function ehJsonSeguro(r: { headers: Headers; json: unknown }, rotulo: string): void {
  assert.match(r.headers.get("content-type") ?? "", /^application\/json/, `${rotulo}: content-type`);
  assert.equal(r.headers.get("cache-control"), "no-store", `${rotulo}: cache-control`);
  assert.match(r.headers.get("x-robots-tag") ?? "", /noindex/, `${rotulo}: x-robots-tag`);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff", `${rotulo}: nosniff`);
  assert.equal(r.headers.get("x-api-versao"), "1", `${rotulo}: versao`);
  assert.ok(r.json !== null, `${rotulo}: corpo JSON`);
}

test("2) sem sessao da cliente -> 401 JSON (cookie ausente, falso, vencido, link revogado e sessao da fotografa); nenhuma resposta e HTML", async () => {
  const { app, g, cookie } = await cenario({ fotos: 1 });
  const tokenFotografa = app.cookieA.replace("sessao=", "");
  const semSessao: Array<[string, string | undefined]> = [
    ["sem cookie", undefined], ["cookie falso", `${COOKIE_CLIENTE}=${gerarToken()}`], ["lixo", `${COOKIE_CLIENTE}=abc`],
    ["sessao da fotografa no cookie da cliente", `${COOKIE_CLIENTE}=${tokenFotografa}`], ["cookie da fotografa", app.cookieA],
  ];
  for (const [rotulo, c] of semSessao) {
    for (const [rota, metodo] of ROTAS_API) {
      const r = await api(app, rota, { metodo, cookie: c, corpo: metodo === "POST" ? { tipo: "viu_galeria" } : undefined });
      assert.equal(r.status, 401, `${rotulo} ${metodo} ${rota}`);
      assert.equal(r.json.erro, "nao_autenticada");
      assert.ok(!/<\w+/.test(r.texto), "sem HTML");
      ehJsonSeguro(r, `${rotulo} ${rota}`);
    }
  }
  // todas as respostas 401 sao iguais (nao distinguem o motivo)
  const a = await api(app, "galeria"); const b = await api(app, "galeria", { cookie: `${COOKIE_CLIENTE}=${gerarToken()}` });
  assert.equal(a.texto, b.texto);
  // sessao valida funciona; link revogado derruba a sessao na proxima chamada
  assert.equal((await api(app, "galeria", { cookie })).status, 200);
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/link/revogar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 303);
  for (const [rota, metodo] of ROTAS_API) assert.equal((await api(app, rota, { metodo, cookie })).status, 401, `revogado: ${rota}`);
  // sessao vencida
  const app2 = await montarApp();
  const g2 = await publicada(app2, { fotos: 1 });
  const c2 = await abrirSessao(app2, await gerarLink(app2, g2.galeriaId));
  assert.equal((await api(app2, "galeria", { cookie: c2 })).status, 200);
  await app2.priv("update sessao_cliente set expira_em = now() - interval '1 second'");
  assert.equal((await api(app2, "galeria", { cookie: c2 })).status, 401, "vencida");
});

const AMOSTRA_APP: Record<string, (g: string) => string> = {
  auth: () => "/entrar", inicio: () => "/inicio", auditoria: () => "/auditoria", mensagens: () => `/ensaios/${novaUuid()}/mensagem/confirmar`,
  configuracao: () => "/configuracoes", clientes: () => "/clientes", sensivel: () => `/clientes/${novaUuid()}/saude`, ensaios: () => "/ensaios/novo",
  agenda: () => "/agenda", galerias: (g) => `/galerias/${g}`, fotos: (g) => `/galerias/${g}/fotos`,
};

test("2b) L7: a sessao da cliente em QUALQUER rota 'app' leva ao login (e nunca mostra dado do painel)", async () => {
  const { app, g, cookie } = await cenario({ fotos: 1 });
  const token = cookie.replace(`${COOKIE_CLIENTE}=`, "");
  const idsApp = REGISTRO_ROTAS.filter((e) => e.grupo === "app").map((e) => e.id);
  assert.deepEqual(Object.keys(AMOSTRA_APP).sort(), [...idsApp].sort(), "toda rota 'app' do registro precisa de amostra neste teste");
  for (const id of idsApp) {
    const caminho = AMOSTRA_APP[id](g.galeriaId);
    assert.equal(resolverRota(caminho)?.id, id, `amostra de ${id}`);
    for (const [nome, c] of [["galeria_sessao", `${COOKIE_CLIENTE}=${token}`], ["sessao (nome da fotografa)", `sessao=${token}`]] as const) {
      for (const metodo of ["GET", "POST"]) {
        const r = await app.pedirCru(caminho, { metodo, cookie: c, tipo: metodo === "POST" ? "application/x-www-form-urlencoded" : undefined, corpo: metodo === "POST" ? "" : undefined });
        const corpo = await r.text();
        if (r.status === 303) assert.match(r.headers.get("location") ?? "", /^\/entrar/, `${id} ${metodo} (${nome})`);
        else assert.ok((id === "auth" && /name="senha"/.test(corpo)) || (r.status >= 400 && r.status < 500 && !corpo.includes(NOME_CLIENTE)), `${id} ${metodo} (${nome}): status ${r.status}`);
        assert.ok(!corpo.includes(CAMPOS_PADRAO.titulo), `${id}: nao mostra dado da galeria`);
      }
    }
  }
});

// ---------------------------------------------------------------------------------------------
// 3) L6: origem estranha e Content-Type
// ---------------------------------------------------------------------------------------------
test("3) L6: POST com Origin estranha, sem Origin ou sem Content-Type JSON -> 403, e nada e gravado", async () => {
  const { app, g, cookie } = await cenario({ fotos: 1 });
  const corpos: Record<string, unknown> = { favoritos: { foto_id: g.fotos[0], favorita: true }, selecao: {}, eventos: { tipo: "viu_galeria" } };
  for (const rota of ["favoritos", "selecao", "eventos"]) {
    for (const origin of ["http://evil.example", "http://127.0.0.1:9999", "null", "https://127.0.0.1:4320", null]) {
      const r = await api(app, rota, { metodo: "POST", cookie, corpo: corpos[rota], origin });
      assert.equal(r.status, 403, `${rota} origem ${origin}`);
      assert.equal(r.json.erro, "origem_nao_permitida");
      ehJsonSeguro(r, `${rota} 403`);
    }
    for (const tipo of ["application/x-www-form-urlencoded", "text/plain", "multipart/form-data; boundary=x", null]) {
      const r = await api(app, rota, { metodo: "POST", cookie, corpo: JSON.stringify(corpos[rota]), tipo });
      assert.equal(r.status, 403, `${rota} content-type ${tipo}`);
      assert.equal(r.json.erro, "tipo_de_conteudo_invalido");
    }
    // formulario HTML simples de outro site: origem estranha + form -> 403
    const form = await api(app, rota, { metodo: "POST", cookie, corpo: "foto_id=x&favorita=true", tipo: "application/x-www-form-urlencoded", origin: "http://evil.example" });
    assert.equal(form.status, 403);
    // sem sessao, a checagem de CSRF vem antes (nem chega a conferir cookie)
    assert.equal((await api(app, rota, { metodo: "POST", corpo: corpos[rota], origin: "http://evil.example" })).status, 403);
  }
  // Referer do proprio endereco sem Origin e aceito; Referer estranho nao
  const ref = (referer: string) => app.pedirCru("/api/v1/cliente/eventos", { metodo: "POST", cookie, origin: null, tipo: "application/json", corpo: '{"tipo":"viu_galeria"}', cabecalhos: { referer } });
  assert.equal((await ref("http://evil.example/x")).status, 403);
  assert.equal((await ref("http://127.0.0.1:4320/galeria")).status, 201);
  assert.equal((await app.priv("select 1 from favorito")).length, 0, "nada favoritado");
  assert.equal((await app.priv("select 1 from selecao_envio")).length, 0, "nada enviado");
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from acesso_galeria where tipo = 'viu_galeria'"))[0].n, 1, "so o evento do Referer valido");
  // metodos nao previstos
  for (const metodo of ["PUT", "PATCH", "DELETE"]) {
    const r = await api(app, "favoritos", { metodo, cookie, corpo: "{}", tipo: "application/json" });
    assert.equal(r.status, 405);
  }
  assert.equal((await api(app, "eventos", { cookie })).status, 405, "GET em /eventos");
  assert.equal((await api(app, "galeria", { cookie, metodo: "POST" })).status, 405, "POST em /galeria");
  assert.equal((await api(app, "nada-disso", { cookie })).status, 404);
  assert.equal((await api(app, "nada-disso", {})).status, 401, "recurso desconhecido sem sessao: 401, nao 404");
});

test("3b) corpo: JSON invalido, nao-objeto, grande demais, campos desconhecidos e tipos errados", async () => {
  const { app, g, cookie } = await cenario({ fotos: 1 });
  const f = (corpo: unknown, rota = "favoritos") => api(app, rota, { metodo: "POST", cookie, corpo });
  assert.equal((await f("{nao e json")).status, 400);
  assert.equal((await f("[1,2]")).status, 400);
  assert.equal((await f("null")).status, 400);
  assert.equal((await f({ foto_id: g.fotos[0] })).status, 400, "falta favorita");
  assert.equal((await f({ foto_id: 123, favorita: true })).status, 400);
  assert.equal((await f({ foto_id: g.fotos[0], favorita: "true" })).status, 400);
  assert.equal((await f({ foto_id: g.fotos[0], favorita: true, galeria_id: novaUuid() })).status, 422, "galeria nunca vem do corpo");
  assert.equal((await f({ foto_id: g.fotos[0], favorita: true, estudio_id: "x" })).status, 422);
  assert.equal((await f({ foto_id: "a".repeat(5000), favorita: true })).status, 413);
  assert.equal((await f({ x: 1 }, "selecao")).status, 422);
  assert.equal((await f({ tipo: "viu_galeria" }, "selecao")).status, 422);
  assert.equal((await app.priv("select 1 from favorito")).length, 0);
});

// ---------------------------------------------------------------------------------------------
// 4) F13: o mesmo 404
// ---------------------------------------------------------------------------------------------
test("4) F13: foto inexistente, de OUTRA galeria (mesmo estudio e de outro estudio), nao pronta e id malformado recebem a MESMA resposta", async () => {
  const app = await montarApp();
  const g1 = await publicada(app, { fotos: 1 });
  const g2 = await publicada(app, { fotos: 1, nome: "Beatriz Lima", data: "2027-03-11" });
  const gB = await publicada(app, { fotos: 1, nome: "Carla Dias", data: "2027-03-12", cookie: app.cookieB });
  const cookie1 = await abrirSessao(app, await gerarLink(app, g1.galeriaId));
  // foto "enviando" (reservada, nao concluida) na galeria 1
  const r = await reservarHttp(app, app.cookieA, g1.galeriaId, trioDeFoto(77), 77);
  const pendente = (r.json as { foto: { id: string } }).foto.id;
  const alvos: Array<[string, string]> = [
    ["inexistente", novaUuid()], ["de outra galeria (mesmo estudio)", g2.fotos[0]], ["de outro estudio", gB.fotos[0]], ["ainda enviando", pendente],
    ["malformado curto", "abc"], ["malformado com barras", "../../x"], ["vazio", ""], ["maiusculas", g1.fotos[0].toUpperCase()],
  ];
  const vistas: Array<{ rotulo: string; status: number; texto: string }> = [];
  for (const [rotulo, id] of alvos) {
    const fav = await api(app, "favoritos", { metodo: "POST", cookie: cookie1, corpo: { foto_id: id, favorita: true } });
    const des = await api(app, "favoritos", { metodo: "POST", cookie: cookie1, corpo: { foto_id: id, favorita: false } });
    const ev = await api(app, "eventos", { metodo: "POST", cookie: cookie1, corpo: { tipo: "abriu_foto", foto_id: id } });
    for (const x of [fav, des, ev]) vistas.push({ rotulo, status: x.status, texto: x.texto });
  }
  const [ref, ...demais] = vistas;
  assert.equal(ref.status, 404);
  assert.equal(JSON.parse(ref.texto).erro, "foto_nao_encontrada");
  for (const v of demais) assert.deepEqual({ status: v.status, texto: v.texto }, { status: ref.status, texto: ref.texto }, `${v.rotulo} difere do inexistente`);
  // controle: a foto propria passa
  assert.equal((await api(app, "favoritos", { metodo: "POST", cookie: cookie1, corpo: { foto_id: g1.fotos[0], favorita: true } })).status, 200);
  assert.equal((await app.priv("select 1 from favorito")).length, 1, "so a propria foto foi favoritada");
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from acesso_galeria where tipo = 'abriu_foto'"))[0].n, 0);
});

// ---------------------------------------------------------------------------------------------
// 5) Sem alta antes da liberacao; sem dados da cliente
// ---------------------------------------------------------------------------------------------
test("5) nenhuma resposta traz a alta (antes ou depois da liberacao) nem dados da cliente; links de foto sao so previa/miniatura e abrem", async () => {
  const { app, g, l, cookie } = await cenario({ fotos: 2 });
  const [cli] = await app.priv<{ id: string; nome: string; whatsapp: string; estudio_id: string }>("select id, nome, whatsapp, estudio_id from cliente where nome = $1", [NOME_CLIENTE]);
  const altas = await app.priv<{ id: string }>("select id from objeto where variante = 'alta'");
  assert.equal(altas.length, 2);
  const proibidos = [
    ...altas.map((x) => x.id), cli.id, cli.estudio_id, cli.whatsapp, cli.whatsapp.replace(/\D/g, ""), NOME_CLIENTE, g.ensaioId, g.clienteId, g.galeriaId,
    "exemplo.test", "semente", "sha256", "bytes", "aparelho", "estudio_id", "cliente_id", "ensaio_id", "\"alta\"",
  ];
  const rodar = async () => {
    const todas: string[] = [];
    for (const rota of ["galeria", "fotos", "favoritos", "selecao"]) todas.push((await api(app, rota, { cookie })).texto);
    todas.push((await api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0], favorita: true } })).texto);
    todas.push((await api(app, "eventos", { metodo: "POST", cookie, corpo: { tipo: "viu_galeria" } })).texto);
    for (const t of todas) for (const p of proibidos) assert.ok(!t.toLowerCase().includes(p.toLowerCase()), `resposta contem "${p}": ${t.slice(0, 200)}`);
  };
  await rodar();
  assert.equal((await api(app, "galeria", { cookie })).json.galeria.alta_liberada, false);
  // a fotografa libera a entrega (alta): a API continua sem alta; so o indicador muda
  await app.priv("update galeria set entrega_liberada_em = now() - interval '1 minute', entrega_liberada_por = (select id from usuario where email = 'ana.teste@exemplo.test'), entrega_expira_em = now() + interval '30 days' where id = $1", [g.galeriaId]);
  await app.priv("update foto set entregue = true");
  await rodar();
  assert.equal((await api(app, "galeria", { cookie })).json.galeria.alta_liberada, true);
  // links: tipo cliente, so previa/miniatura, vinculados a sessao; abrem a imagem certa
  const fotos = await api(app, "fotos", { cookie });
  const objetos = await app.priv<{ id: string; variante: string }>("select id, variante from objeto");
  const outra = await abrirSessao(app, l); // outro aparelho, mesmo link
  for (const f of fotos.json.fotos as Array<{ miniatura: string; previa: string }>) {
    for (const [campo, variante] of [["miniatura", "miniatura"], ["previa", "previa"]] as const) {
      const caminho = f[campo];
      assert.match(caminho, /^\/arquivos\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
      const v = await verificarLink(app.chaves, caminho.slice("/arquivos/".length), new Date());
      assert.ok(v.ok);
      if (v.ok) {
        assert.equal(v.dados.variante, variante);
        assert.equal(v.dados.tipo, "cliente");
        assert.equal(objetos.find((o) => o.id === v.dados.objetoId)?.variante, variante, "o objeto do link e da variante certa (nunca a alta)");
      }
      const img = await app.pedir(caminho, { cookie });
      assert.equal(img.status, 200);
      assert.equal(img.headers.get("content-type"), "image/jpeg");
      assert.match(img.headers.get("cache-control") ?? "", /^private, max-age=\d+$/);
      assert.equal((await app.pedir(caminho, { cookie: outra })).status, 404, "link ligado a sessao: outro aparelho nao abre");
      assert.equal((await app.pedir(caminho)).status, 404, "sem cookie");
    }
  }
});

// ---------------------------------------------------------------------------------------------
// 6) /eventos: so tipos e canais da web; identidade vem da sessao; limites
// ---------------------------------------------------------------------------------------------
test("6) /eventos recusa print_detectado/gravacao_detectada, canais app_* e campos de identidade no corpo; so grava viu_galeria/abriu_foto", async () => {
  const { app, g, cookie } = await cenario({ fotos: 1 });
  const ev = (corpo: unknown) => api(app, "eventos", { metodo: "POST", cookie, corpo });
  for (const tipo of ["print_detectado", "gravacao_detectada"]) {
    const r = await ev({ tipo });
    assert.equal(r.status, 403, tipo);
    assert.equal(r.json.erro, "evento_so_do_app");
    assert.equal((await ev({ tipo, canal: "app_android" })).status, 422, `${tipo} com canal`);
    assert.equal((await ev({ tipo, foto_id: g.fotos[0] })).status, 403);
  }
  for (const canal of ["app_android", "app_ios", "web"]) assert.equal((await ev({ tipo: "viu_galeria", canal })).status, 422, `canal ${canal} no corpo`);
  for (const campo of ["aparelho_id", "tipo_aparelho", "galeria_id", "estudio_id", "criado_em"]) assert.equal((await ev({ tipo: "viu_galeria", [campo]: "x" })).status, 422, campo);
  for (const tipo of ["abriu_link", "codigo_errado", "favoritou", "desfavoritou", "enviou_selecao", "baixou_alta", "qualquer", "", "VIU_GALERIA"]) {
    const r = await ev({ tipo });
    assert.equal(r.status, 422, `tipo ${tipo}`);
    assert.equal(r.json.erro, "tipo_invalido");
  }
  assert.equal((await ev({})).status, 400);
  assert.equal((await ev({ tipo: 5 })).status, 400);
  assert.equal((await ev({ tipo: "abriu_foto" })).status, 400, "abriu_foto exige foto");
  assert.equal((await ev({ tipo: "viu_galeria", foto_id: g.fotos[0] })).status, 400, "viu_galeria nao aceita foto");
  assert.equal((await app.priv("select 1 from acesso_galeria where tipo in ('print_detectado', 'gravacao_detectada')")).length, 0);
  assert.equal((await app.priv("select 1 from acesso_galeria where tipo <> 'abriu_link'")).length, 0, "nada gravado pelas recusas");
  // aceitos
  assert.equal((await ev({ tipo: "viu_galeria" })).status, 201);
  assert.equal((await ev({ tipo: "abriu_foto", foto_id: g.fotos[0] })).status, 201);
  const linhas = await app.priv<{ tipo: string; canal: string; aparelho_id: string; tipo_aparelho: string; foto_id: string | null }>(
    "select tipo, canal, aparelho_id, tipo_aparelho, foto_id from acesso_galeria where tipo <> 'abriu_link' order by id");
  const [sessao] = await app.priv<{ aparelho_id: string; canal: string }>("select aparelho_id, canal from sessao_cliente");
  assert.deepEqual(linhas.map((l) => l.tipo), ["viu_galeria", "abriu_foto"]);
  for (const l of linhas) { assert.equal(l.canal, sessao.canal); assert.equal(l.canal, "web"); assert.equal(l.aparelho_id, sessao.aparelho_id); assert.equal(l.tipo_aparelho, "desconhecido"); }
  assert.equal(linhas[1].foto_id, g.fotos[0]);
  // sessao de canal app na Fase 1: recusada em /eventos (o canal vem da sessao, nao do corpo)
  await app.priv("update sessao_cliente set canal = 'app_android'");
  const r = await ev({ tipo: "viu_galeria" });
  assert.equal(r.status, 403);
  assert.equal(r.json.erro, "canal_nao_aceito");
  assert.equal((await app.priv("select 1 from acesso_galeria where canal <> 'web'")).length, 0);
});

test("6b) aparelho_id vem da sessao: sessoes distintas do mesmo link geram aparelhos DISTINTOS (base do alerta de 5 aparelhos, G11)", async () => {
  const { app, l, cookie } = await cenario({ fotos: 1 });
  const c2 = await abrirSessao(app, l);
  const c3 = await abrirSessao(app, l);
  for (const c of [cookie, c2, c3]) assert.equal((await api(app, "eventos", { metodo: "POST", cookie: c, corpo: { tipo: "viu_galeria" } })).status, 201);
  // a mesma sessao repetindo nao cria aparelho novo
  assert.equal((await api(app, "eventos", { metodo: "POST", cookie: c2, corpo: { tipo: "viu_galeria" } })).status, 201);
  const linhas = await app.priv<{ aparelho_id: string }>("select aparelho_id from acesso_galeria where tipo = 'viu_galeria'");
  assert.equal(linhas.length, 4);
  assert.equal(new Set(linhas.map((x) => x.aparelho_id)).size, 3, "3 sessoes = 3 aparelhos distintos");
  const sess = await app.priv<{ aparelho_id: string }>("select aparelho_id from sessao_cliente");
  for (const x of linhas) assert.ok(sess.some((s) => s.aparelho_id === x.aparelho_id), "aparelho_id do registro e o da sessao");
});

test("7) limites por SESSAO: eventos passam de N -> 429 com Retry-After; outra sessao nao e afetada; favoritos limitados ao numero de fotos finais", async () => {
  const { app, g, l, cookie } = await cenario({ fotos: 3, campos: { limite_finais: "2" } });
  const fav = (id: string, favorita = true, c = cookie) => api(app, "favoritos", { metodo: "POST", cookie: c, corpo: { foto_id: id, favorita } });
  assert.equal((await fav(g.fotos[0])).status, 200);
  assert.equal((await fav(g.fotos[0])).status, 200, "idempotente");
  assert.equal((await fav(g.fotos[1])).status, 200);
  // G10: acima do PACOTE (limite_finais = 2) a foto continua escolhida e vira EXTRA; o 409 so vale no teto de seguranca (= limite de previas da galeria)
  const extra = await fav(g.fotos[2]);
  assert.equal(extra.status, 200);
  assert.deepEqual(extra.json.extras, [g.fotos[2]]);
  assert.equal((await fav(g.fotos[2], false)).status, 200);
  await app.priv("update galeria set limite_previas = 2 where id = $1", [g.galeriaId]);
  const cheio = await fav(g.fotos[2]);
  assert.equal(cheio.status, 409);
  assert.equal(cheio.json.erro, "limite_de_favoritos");
  assert.equal((await app.priv("select 1 from favorito")).length, 2);
  assert.equal((await fav(g.fotos[1], false)).status, 200);
  assert.equal((await fav(g.fotos[2])).status, 200, "liberou uma vaga");
  assert.equal((await fav(g.fotos[2], false)).status, 200);
  assert.equal((await fav(g.fotos[2], false)).status, 200, "desfavoritar de novo: idempotente");
  const reg = await app.priv<{ tipo: string }>("select tipo from acesso_galeria where tipo in ('favoritou', 'desfavoritou') order by id");
  assert.deepEqual(reg.map((x) => x.tipo), ["favoritou", "favoritou", "favoritou", "desfavoritou", "desfavoritou", "favoritou", "desfavoritou"], "repeticoes nao registram de novo");
  // eventos: janela e maximo
  for (let i = 0; i < LIMITE_EVENTOS.maximo; i++) {
    const r = await api(app, "eventos", { metodo: "POST", cookie, corpo: { tipo: "viu_galeria" } });
    assert.equal(r.status, 201, `evento ${i + 1}`);
  }
  const barrado = await api(app, "eventos", { metodo: "POST", cookie, corpo: { tipo: "viu_galeria" } });
  assert.equal(barrado.status, 429);
  assert.equal(barrado.json.erro, "muitos_pedidos");
  assert.match(barrado.headers.get("retry-after") ?? "", /^\d+$/);
  assert.equal((await app.priv<{ n: number }>("select count(*)::int as n from acesso_galeria where tipo = 'viu_galeria'"))[0].n, LIMITE_EVENTOS.maximo, "o excesso nao foi gravado");
  // outra sessao (outro aparelho) nao e afetada
  const c2 = await abrirSessao(app, l);
  assert.equal((await api(app, "eventos", { metodo: "POST", cookie: c2, corpo: { tipo: "viu_galeria" } })).status, 201);
  assert.ok(LIMITE_ACOES.maximo >= 10);
});

test("7b) LimitePorSessao: janela deslizante, retry-after e independencia entre chaves", () => {
  let t = 1_000_000;
  const lim = new LimitePorSessao(3, 10_000, () => t);
  assert.ok(lim.tentar("a").ok && lim.tentar("a").ok && lim.tentar("a").ok);
  const r = lim.tentar("a");
  assert.equal(r.ok, false);
  assert.equal(r.esperarSeg, 10);
  assert.ok(lim.tentar("b").ok, "outra chave");
  t += 9_000; assert.equal(lim.tentar("a").ok, false);
  t += 1_001; assert.equal(lim.tentar("a").ok, true, "a janela passou");
  assert.throws(() => new LimitePorSessao(0, 10_000));
  assert.throws(() => new LimitePorSessao(1, 10));
});

// ---------------------------------------------------------------------------------------------
// Selecao e galeria indisponivel
// ---------------------------------------------------------------------------------------------
test("selecao: congela os favoritos uma vez; depois nada muda; sem favoritos e recusada", async () => {
  const { app, g, cookie } = await cenario({ fotos: 3 });
  const sel = () => api(app, "selecao", { metodo: "POST", cookie });
  const vazio = await sel();
  assert.equal(vazio.status, 409);
  assert.equal(vazio.json.erro, "sem_favoritos");
  for (const id of g.fotos.slice(0, 2)) assert.equal((await api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: id, favorita: true } })).status, 200);
  const ok = await sel();
  assert.equal(ok.status, 201);
  assert.equal(ok.json.selecao.total, 2);
  const [linha] = await app.priv<{ total: number; lista_congelada: Array<{ foto_id: string }> }>("select total, lista_congelada from selecao_envio");
  assert.equal(linha.total, 2);
  assert.deepEqual(linha.lista_congelada.map((x) => x.foto_id).sort(), g.fotos.slice(0, 2).sort());
  const de = await sel();
  assert.equal(de.status, 409);
  assert.equal(de.json.erro, "selecao_ja_enviada");
  const mudar = await api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[2], favorita: true } });
  assert.equal(mudar.status, 409);
  assert.equal(mudar.json.erro, "selecao_ja_enviada");
  assert.equal((await api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0], favorita: false } })).status, 409);
  assert.equal((await app.priv("select 1 from favorito")).length, 2);
  assert.equal((await app.priv("select 1 from acesso_galeria where tipo = 'enviou_selecao'")).length, 1);
  const lido = await api(app, "selecao", { cookie });
  assert.equal(lido.json.selecao.enviada, true);
});

test("galeria despublicada: a API responde 404 (sessao segue) e nada e gravado", async () => {
  const { app, g, cookie } = await cenario({ fotos: 1 });
  assert.equal((await api(app, "fotos", { cookie })).status, 200);
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 303);
  for (const [rota, metodo] of ROTAS_API) {
    const r = await api(app, rota, { metodo, cookie, corpo: metodo === "POST" ? (rota === "favoritos" ? { foto_id: g.fotos[0], favorita: true } : rota === "eventos" ? { tipo: "viu_galeria" } : {}) : undefined });
    assert.equal(r.status, 404, `${metodo} ${rota}`);
    assert.equal(r.json.erro, "galeria_indisponivel", r.texto);
    assert.ok(!r.texto.includes("/arquivos/"), "nenhum link");
  }
  assert.equal((await app.priv("select 1 from favorito")).length, 0);
});

// ---------------------------------------------------------------------------------------------
// (a) XSS nas paginas e respostas da cliente
// ---------------------------------------------------------------------------------------------
test("(a) XSS: titulo, texto da marca e nome exibido com <script>, <img onerror> e <svg onload> saem escapados nas paginas e como DADO no JSON", async () => {
  const app = await montarApp();
  const TITULO = "<script>alert(1)</script>";
  const MARCA = "<img src=x onerror=alert(2)>";
  const NOME_FOTO = "<svg onload=alert(3)>.jpg";
  const e = await semearEnsaio(app, app.cookieA, NOME_CLIENTE, "2027-03-10");
  const g = await criarGaleriaHttp(app, app.cookieA, e.ensaioId, { titulo: TITULO, texto_marca: MARCA });
  assert.equal(g.resposta.status, 303, "o painel aceita o texto (a protecao e a saida que escapa)");
  const trio = trioDeFoto(5);
  const r = await reservarHttp(app, app.cookieA, g.id, trio, 5, { nome: NOME_FOTO });
  assert.equal(r.status, 201);
  const fotoId = (r.json as { foto: { id: string } }).foto.id;
  for (const v of ["alta", "previa", "miniatura"] as const) assert.equal((await putHttp(app, app.cookieA, g.id, fotoId, v, trio[v])).status, 200);
  assert.equal((await app.pedirCru(`/galerias/${g.id}/fotos/${fotoId}/concluir`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}" })).status, 200);
  assert.equal((await app.pedir(`/galerias/${g.id}/publicar`, { metodo: "POST", cookie: app.cookieA, campos: { confirmar_nome: NOME_CLIENTE } })).status, 303);
  const l = await gerarLink(app, g.id);
  const perigosos = ["<script>alert", "<img src=x", "<svg onload", "onerror=alert", "onload=alert"];
  const paginas: Array<[string, string]> = [];
  const get = async (rotulo: string, r: Response | Promise<Response>) => { const x = await r; paginas.push([rotulo, await x.text()]); return x; };
  await get("GET /g (pagina do link)", app.pedir(l.caminho));
  await get("POST /g codigo errado", app.pedir(l.caminho, { metodo: "POST", campos: { codigo: "000000" } }));
  const post = await app.pedir(l.caminho, { metodo: "POST", campos: { codigo: l.codigo! } });
  const cookie = `${COOKIE_CLIENTE}=${/galeria_sessao=([A-Za-z0-9_-]{43})/.exec(post.headers.get("set-cookie") ?? "")![1]}`;
  const gal = await get("GET /galeria", app.pedir("/galeria", { cookie }));
  assert.equal(gal.status, 200);
  await get("GET /galeria sem sessao", app.pedir("/galeria"));
  const corpoGaleria = paginas.find((p) => p[0] === "GET /galeria")![1];
  // G09: a pagina /galeria nao leva nenhum dado da galeria (o titulo e as fotos vem da API e entram na tela por textContent)
  assert.ok(!corpoGaleria.includes("alert(1)") && !corpoGaleria.includes(TITULO), "titulo nem aparece no HTML do servidor");
  assert.equal(corpoGaleria.match(/<title>([^<]*)<\/title>/)?.[1], "Sua galeria - Primeira Luz");
  const jsGaleria = await (await app.pedir("/assets/galeria.js")).text();
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(jsGaleria), "o modulo da galeria so escreve texto com textContent");
  for (const [rotulo, corpo] of paginas) for (const p of perigosos) assert.ok(!corpo.includes(p), `${rotulo} contem "${p}" sem escapar`);
  // API: JSON com dado literal; tipo JSON + nosniff impedem o navegador de tratar como HTML
  const galApi = await api(app, "galeria", { cookie });
  const fotosApi = await api(app, "fotos", { cookie });
  assert.equal(galApi.json.galeria.titulo, TITULO);
  assert.equal(galApi.json.galeria.texto_marca, MARCA);
  assert.equal(fotosApi.json.fotos[0].nome_exibicao, NOME_FOTO);
  for (const x of [galApi, fotosApi]) { ehJsonSeguro(x, "xss api"); assert.doesNotMatch(x.headers.get("content-type") ?? "", /html/); }
  // CSP das paginas: sem inline; scripts so do proprio site
  const csp = gal.headers.get("content-security-policy") ?? "";
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.match(csp, /script-src 'self'/);
  for (const [rotulo, corpo] of paginas) {
    assert.ok(!/<script(?![^>]*\ssrc=)/i.test(corpo), `${rotulo}: script inline`);
    assert.ok(!/\son[a-z]+\s*=/i.test(corpo.replace(/&[a-z#0-9]+;/g, "")), `${rotulo}: handler inline`);
  }
});

// ---------------------------------------------------------------------------------------------
// (b) token malformado
// ---------------------------------------------------------------------------------------------
test("(b) token malformado (>300 caracteres, com barras, vazio, codificado) recebe a MESMA pagina 'Link indisponivel' (status e corpo), no GET e no POST", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 1 });
  const l = await gerarLink(app, g.galeriaId);
  const resp = async (caminho: string) => {
    const get = await app.pedir(caminho);
    const post = await app.pedir(caminho, { metodo: "POST", campos: { codigo: l.codigo! } });
    return { get: { status: get.status, corpo: await get.text(), cc: get.headers.get("cache-control"), robots: get.headers.get("x-robots-tag") }, post: { status: post.status, corpo: await post.text() } };
  };
  const ref = await resp(`/g/${gerarToken()}`);
  assert.equal(ref.get.status, 404);
  assert.match(ref.get.corpo, /Link indisponível/);
  const formas = [
    `/g/${"a".repeat(301)}`, `/g/${"a".repeat(2000)}`, `/g/${"A1_-".repeat(5000)}`, "/g/abc/def", "/g/abc/def/ghi", "/g/", "/g//", "/g/..%2f..%2fetc", "/g/%00", "/g/abc%0d%0adef",
    `/g/${gerarToken()}/`, `/g/${gerarToken()}/extra`, "/g/%E2%9C%93",
  ];
  for (const f of formas) assert.deepEqual(await resp(f), ref, `malformado ${f.slice(0, 40)}`);
  // o roteamento: tudo sob /g/ e da rota do link; caminhos parecidos continuam fora
  for (const f of formas) assert.equal(resolverRota(new URL(f, "http://127.0.0.1").pathname)?.id, "cliente-link", f.slice(0, 40));
  for (const f of ["/g", "/gx/abc", "/galeria/x", "/ga/abc"]) assert.notEqual(resolverRota(f)?.id, "cliente-link", f);
  // o link bom continua abrindo
  assert.equal((await app.pedir(l.caminho)).status, 200);
});

// ---------------------------------------------------------------------------------------------
// (c) editar exige_codigo com link ativo
// ---------------------------------------------------------------------------------------------
test("(c) mudar exige_codigo com link ativo REVOGA o link (e derruba as sessoes); mudar so o titulo NAO revoga; auditoria registra", async () => {
  const app = await montarApp();
  const g = await publicada(app, { fotos: 1 });
  const editar = (titulo: string, codigo: boolean) => app.pedir(`/galerias/${g.galeriaId}/editar`, {
    metodo: "POST", cookie: app.cookieA, campos: { ...CAMPOS_PADRAO, texto_marca: TEXTO_MARCA, titulo, ...(codigo ? { exige_codigo: "1" } : { exige_codigo: "" }) },
  });
  // 1) editar sem mudar o codigo: o link segue valendo
  const l1 = await gerarLink(app, g.galeriaId);
  assert.ok(l1.codigo, "com codigo");
  const c1 = await abrirSessao(app, l1);
  const r1 = await editar("Novo titulo", true);
  assert.equal(r1.status, 303);
  assert.doesNotMatch(r1.headers.get("location") ?? "", /link=cancelado/);
  assert.equal((await api(app, "galeria", { cookie: c1 })).status, 200, "sessao segue");
  assert.equal((await app.pedir(l1.caminho)).status, 200, "link segue");
  // 2) desligar o codigo: o link antigo (que exigia codigo) e revogado
  const r2 = await editar("Novo titulo", false);
  assert.equal(r2.status, 303);
  assert.match(r2.headers.get("location") ?? "", /link=cancelado/);
  assert.equal((await app.pedir(l1.caminho)).status, 404, "link antigo indisponivel");
  assert.equal((await app.pedir(l1.caminho, { metodo: "POST", campos: { codigo: l1.codigo! } })).status, 404);
  assert.equal((await api(app, "galeria", { cookie: c1 })).status, 401, "sessao derrubada");
  const ficha = await app.pedir(`/galerias/${g.galeriaId}?salvo=1&link=cancelado`, { cookie: app.cookieA });
  assert.match(await ficha.text(), /Link cancelado/);
  // novo link ja nasce sem codigo e funciona
  const l2 = await gerarLink(app, g.galeriaId);
  assert.equal(l2.codigo, null);
  const c2 = await abrirSessao(app, l2);
  assert.equal((await api(app, "galeria", { cookie: c2 })).status, 200);
  // 3) religar o codigo: revoga o link sem codigo (que deixaria de exigir o que a regra nova exige)
  const r3 = await editar("Novo titulo", true);
  assert.match(r3.headers.get("location") ?? "", /link=cancelado/);
  assert.equal((await app.pedir(l2.caminho)).status, 404);
  assert.equal((await api(app, "galeria", { cookie: c2 })).status, 401);
  // 4) sem link ativo, mudar o codigo nao quebra nada
  const r4 = await editar("Novo titulo", false);
  assert.equal(r4.status, 303);
  assert.doesNotMatch(r4.headers.get("location") ?? "", /link=cancelado/);
  const aud = await app.priv<{ detalhes: { links_revogados: number } }>("select detalhes from auditoria where acao = 'galeria_editada' order by id");
  assert.deepEqual(aud.map((a) => a.detalhes.links_revogados), [0, 1, 1, 0]);
  assert.equal((await app.priv("select 1 from galeria_link where revogado_em is null")).length, 0);
});

// ---------------------------------------------------------------------------------------------
// 8) Entrega em alta (G12): contrato do recurso "entrega" e o erro entrega_indisponivel
// ---------------------------------------------------------------------------------------------
test("8) contrato: GET e POST /entrega devolvem exatamente os campos e tipos do documento (antes e depois da liberacao) e a alta so sai com liberacao", async () => {
  const { app, g, cookie } = await cenario({ fotos: 2 });
  const antes = await api(app, "entrega", { cookie });
  assert.equal(antes.status, 200);
  const recusa = await api(app, "entrega", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0] } });
  assert.equal(recusa.status, 403);
  assert.equal(recusa.json.erro, "entrega_indisponivel");
  const corpo = new URLSearchParams([["acao", "salvar"], ["foto", g.fotos[0]]]).toString();
  assert.equal((await app.pedirCru(`/galerias/${g.galeriaId}/entrega/marcar`, { metodo: "POST", cookie: app.cookieA, tipo: "application/x-www-form-urlencoded", corpo })).status, 303);
  assert.equal((await app.pedir(`/galerias/${g.galeriaId}/entrega/liberar`, { metodo: "POST", cookie: app.cookieA, campos: { pagamento_conferido: "1", dias: "20" } })).status, 303);
  const depois = await api(app, "entrega", { cookie });
  assert.equal(depois.json.fotos.length, 1);
  const baixa = await api(app, "entrega", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0] } });
  assert.equal(baixa.status, 201);
  const nao = await api(app, "entrega", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[1] } });
  assert.equal(nao.status, 404);
  assert.equal(nao.json.erro, "foto_nao_encontrada");
  conferirContrato("GET", "entrega", [antes.json, depois.json]);
  conferirContrato("POST", "entrega", [baixa.json]);
  assert.deepEqual([...tabelaDoc("POST", "entrega", "Pedido").keys()], ["foto_id"]);
  assert.equal(depois.json.versao, 1);
  assert.equal(baixa.headers.get("cache-control"), "no-store");
  assert.equal(baixa.json.download.validade_seg, 60);
});

// ---------------------------------------------------------------------------------------------
// Ultimo: todo erro devolvido pela API neste arquivo esta no documento, com o status documentado
// ---------------------------------------------------------------------------------------------
test("1b) o documento lista todos os codigos de erro que a API devolveu nestes testes, com o mesmo status", () => {
  const doc = new Map<string, Set<number>>();
  for (const m of DOC.matchAll(/^\|\s*(\d{3})\s*\|\s*`([a-z_]+)`\s*\|/gm)) (doc.get(m[2]) ?? doc.set(m[2], new Set()).get(m[2])!).add(Number(m[1]));
  for (const [codigo, statuses] of ERROS_VISTOS) {
    assert.ok(doc.has(codigo), `erro "${codigo}" devolvido pela API e ausente do documento`);
    for (const s of statuses) assert.ok(doc.get(codigo)!.has(s), `erro "${codigo}": status ${s} nao documentado`);
  }
  assert.ok(ERROS_VISTOS.size >= 14, `poucos erros exercitados: ${[...ERROS_VISTOS.keys()].join(",")}`);
  // e o inverso: tudo que o documento promete foi exercitado
  for (const codigo of doc.keys()) assert.ok(ERROS_VISTOS.has(codigo), `erro "${codigo}" esta no documento mas nenhum teste o provocou`);
});
