// G15 (TSK-0067, SEGURANCA): isolamento ampliado e protecao da alta. Modulo de apoio (nao e teste) usado por test/isolamento-estudios.test.ts.
// Dados 100% ficticios, banco em memoria (PGlite), rotas reais (HTTP em memoria). Ameacas do plano galeria.md secao 4: F4 (alta antes da liberacao
// ou depois do prazo), F5 (cliente X x galeria Y do mesmo estudio), F6 (estudio A x B), L7 (sessao da cliente no painel e sessao da fotografa nas rotas da cliente).
//  - semearClientes: estende a semente da bateria com 3 galerias PUBLICADAS (X e Y no estudio A, Z no estudio B), links, sessoes da cliente, favoritos, selecao e entrega.
//  - cenariosAB: estudio A (sessao da fotografa) x B em toda sub-rota de galerias/fotos e em /arquivos.
//  - cenariosCliente: sessao da cliente X x Y (mesmo estudio) x Z (outro estudio) em TODA rota do grupo 'cliente' (e todo recurso da API v1).
//  - camada2Cliente: as mesmas leituras e tentativas de escrita direto no banco como app_cliente (A, galeria X).
//  - l7: sessao da cliente em toda rota 'app' e sessao da fotografa em toda rota 'cliente'.
//  - provarAltaNegada: F4 ponta a ponta (varios estados, varios atacantes).
import assert from "node:assert/strict";
import { montarApp } from "./ajuda-app.ts";
import { abrirSessao, api, cenario, gerarLink, publicada } from "./ajuda-cliente.ts";
import { criarGaleriaHttp, enviarFotoHttp, semearEnsaio } from "./ajuda-galeria.ts";
import { resumoToken } from "../src/nucleo/autenticacao.ts";
import { assinarLink, verificarLink, type TipoSessao, type Variante } from "../src/nucleo/links-assinados.ts";
import { resolverRota, type EntradaRota } from "../src/web/registro-rotas.ts";

type App = Awaited<ReturnType<typeof montarApp>>;
const FORM = "application/x-www-form-urlencoded";
const tokenDe = (cookie: string) => cookie.split("=")[1];

// ---------------------------------------------------------------------------------------------
// Contexto das galerias
// ---------------------------------------------------------------------------------------------
export interface ObjetoG { id: string; foto_id: string; variante: string }
export interface GalG {
  nome: "X" | "Y" | "Z"; id: string; estudio: string; titulo: string; cliente: string; fotos: string[]; nomes: string[]; objetos: ObjetoG[];
  /** /g/<token> da cliente e o codigo de 6 digitos */
  linkCaminho: string; codigo: string | null; tokenLink: string;
  /** cookie da cliente ("galeria_sessao=...") e resumo da sessao (vinculo dos links de arquivo) */
  cookie: string; resumo: string; cookieFotografa: string;
}
export interface ClienteCtx { X: GalG; Y: GalG; Z: GalG }

/** Contexto minimo exigido pelas funcoes deste modulo (a Ctx da bateria satisfaz). */
export interface BaseG15 {
  app: App; A: string; B: string;
  gA: { galeriaId: string; fotoId: string; objetoPrevia: string; titulo: string };
  gB: { galeriaId: string; fotoId: string; objetoPrevia: string; titulo: string };
  cl: ClienteCtx;
  sem(texto: string, onde: string, eco?: string[]): void;
  get(caminho: string, cookie?: string): Promise<Response>;
}

const NOME_X = "Alzira Marcadoralfa"; // cliente do ensaio de A (semente da bateria)
const NOME_Z = "Zeferina Marcadorbeta"; // cliente do ensaio de B

async function objetosDe(app: App, galeriaId: string): Promise<ObjetoG[]> {
  return app.priv<ObjetoG>("select id, foto_id, variante from objeto where galeria_id = $1 and estado = 'gravado' order by id", [galeriaId]);
}

async function marcarELiberar(app: App, cookie: string, galeriaId: string, fotos: string[]) {
  const corpo = new URLSearchParams([["acao", "salvar"], ...fotos.map((f) => ["foto", f] as [string, string])]).toString();
  const m = await app.pedirCru(`/galerias/${galeriaId}/entrega/marcar`, { metodo: "POST", cookie, tipo: FORM, corpo });
  assert.equal(m.status, 303, "entrega marcada");
  const l = await app.pedir(`/galerias/${galeriaId}/entrega/liberar`, { metodo: "POST", cookie, campos: { pagamento_conferido: "1", dias: "20" } });
  assert.equal(l.status, 303, "entrega liberada");
}

/**
 * Estende a semente da bateria: 2a foto + publicacao de X (gA) e Z (gB); galeria Y nova no estudio A; link e sessao da cliente para cada uma;
 * favoritos; selecao enviada em Y e Z; entrega em alta LIBERADA em Y e Z (X fica sem liberar: serve de controle F4); eventos de acesso.
 */
export async function semearClientes(app: App, base: { gA: BaseG15["gA"]; gB: BaseG15["gB"]; cA: { ensaioId: string }; cB: { ensaioId: string } }): Promise<ClienteCtx> {
  const monta = async (nome: GalG["nome"], estudio: string, fotografa: string, galeriaId: string, titulo: string, cliente: string, fotosJa: string[]): Promise<GalG> => {
    const fotos = [...fotosJa];
    const nomes: string[] = [];
    const prefixo = `${nome}FOTO`;
    for (let i = fotosJa.length; i < 2; i++) {
      const f = await enviarFotoHttp(app, fotografa, galeriaId, 100 + (nome === "X" ? 0 : nome === "Y" ? 20 : 40) + i, undefined, `${prefixo}_${String(i + 1).padStart(4, "0")}.jpg`);
      fotos.push(f.fotoId); nomes.push(`${prefixo}_${String(i + 1).padStart(4, "0")}.jpg`);
    }
    const p = await app.pedir(`/galerias/${galeriaId}/publicar`, { metodo: "POST", cookie: fotografa, campos: { confirmar_nome: cliente } });
    assert.equal(p.status, 303, `galeria ${nome} publicada`);
    const link = await gerarLink(app, galeriaId, fotografa);
    const cookie = await abrirSessao(app, link);
    return {
      nome, id: galeriaId, estudio, titulo, cliente, fotos, nomes, objetos: await objetosDe(app, galeriaId), linkCaminho: link.caminho, codigo: link.codigo,
      tokenLink: link.caminho.replace(/^\/g\//, ""), cookie, resumo: await resumoToken(tokenDe(cookie)), cookieFotografa: fotografa,
    };
  };
  const X = await monta("X", app.estudioA, app.cookieA, base.gA.galeriaId, base.gA.titulo, NOME_X, [base.gA.fotoId]);
  const Z = await monta("Z", app.estudioB, app.cookieB, base.gB.galeriaId, base.gB.titulo, NOME_Z, [base.gB.fotoId]);
  const eY = await semearEnsaio(app, app.cookieA, "Yara Zimbro", "2027-03-15");
  const gy = await criarGaleriaHttp(app, app.cookieA, eY.ensaioId, { titulo: "Galeria Yarazimbro", texto_marca: "Yara Zimbro" });
  assert.equal(gy.resposta.status, 303, "galeria Y criada");
  const Y = await monta("Y", app.estudioA, app.cookieA, gy.id, "Galeria Yarazimbro", "Yara Zimbro", []);
  // favoritos (X: 1, nao enviada; Y e Z: enviada) e eventos de acesso; entrega liberada so em Y e Z
  for (const [g, n] of [[X, 1], [Y, 2], [Z, 1]] as const) {
    for (let i = 0; i < n; i++) assert.equal((await api(app, "favoritos", { metodo: "POST", cookie: g.cookie, corpo: { foto_id: g.fotos[i], favorita: true } })).status, 200);
    assert.equal((await api(app, "eventos", { metodo: "POST", cookie: g.cookie, corpo: { tipo: "viu_galeria" } })).status, 201);
  }
  for (const g of [Y, Z]) {
    assert.equal((await api(app, "selecao", { metodo: "POST", cookie: g.cookie })).status, 201);
    await marcarELiberar(app, g.cookieFotografa, g.id, g.fotos);
  }
  void base.cA; void base.cB;
  return { X, Y, Z };
}

const marcasDe = (g: GalG): string[] => [g.titulo, g.cliente, g.id, ...g.fotos, ...g.nomes, ...g.objetos.map((o) => o.id), g.tokenLink, tokenDe(g.cookie), g.resumo];
function semMarcas(texto: string, onde: string, de: GalG[]) {
  for (const g of de) for (const m of marcasDe(g)) assert.ok(!texto.includes(m), `${onde}: apareceu dado da galeria ${g.nome} (${m.slice(0, 24)})`);
}
const todas = (c: { cl: ClienteCtx }): GalG[] => [c.cl.X, c.cl.Y, c.cl.Z];

// ---------------------------------------------------------------------------------------------
// Resumo (hash) do estado das tabelas da galeria, para provar que nada mudou
// ---------------------------------------------------------------------------------------------
const TABELAS_COM_GALERIA: Record<string, string> = { galeria: "id", foto: "galeria_id", objeto: "galeria_id", galeria_link: "galeria_id", sessao_cliente: "galeria_id", favorito: "galeria_id", selecao_envio: "galeria_id", acesso_galeria: "galeria_id" };

/** md5 das linhas das galerias dadas (todas as tabelas da galeria). `semLink`: ignora galeria_link (tentativas de codigo erradas contam de proposito). */
export async function resumoGalerias(app: App, ids: string[], semLink = false, excluir: string[] = []): Promise<string> {
  const partes: string[] = [];
  for (const [t, col] of Object.entries(TABELAS_COM_GALERIA)) {
    if ((semLink && t === "galeria_link") || excluir.includes(t)) continue;
    const r = await app.priv<{ h: string; n: number }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h, count(*)::int as n from ${t} x where ${col} = any($1)`, [ids]);
    partes.push(`${t}:${r[0].n}:${r[0].h}`);
  }
  return partes.join("\n");
}
const contar = async (app: App, tabela: string, galeriaId: string) => (await app.priv<{ n: number }>(`select count(*)::int as n from ${tabela} where ${TABELAS_COM_GALERIA[tabela]} = $1`, [galeriaId]))[0].n;

// ---------------------------------------------------------------------------------------------
// Links de arquivo
// ---------------------------------------------------------------------------------------------
async function forjar(app: App, o: { estudioId: string; galeriaId: string; objetoId: string; variante: Variante; tipo: TipoSessao; cookie: string; validadeSeg?: number }): Promise<string> {
  return `/arquivos/${await assinarLink(app.chaves, { estudioId: o.estudioId, galeriaId: o.galeriaId, objetoId: o.objetoId, variante: o.variante, tipo: o.tipo, sessaoId: await resumoToken(tokenDe(o.cookie)), validadeSeg: o.validadeSeg ?? 60 }, new Date())}`;
}
async function linksNoTexto(app: App, texto: string): Promise<Array<{ estudioId: string; galeriaId: string; objetoId: string; variante: string }>> {
  const saida = [];
  for (const m of texto.matchAll(/\/arquivos\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43})/g)) {
    const v = await verificarLink(app.chaves, m[1], new Date());
    assert.ok(v.ok, "link de arquivo da resposta nao verifica");
    saida.push({ estudioId: v.dados.estudioId, galeriaId: v.dados.galeriaId, objetoId: v.dados.objetoId, variante: v.dados.variante });
  }
  return saida;
}
const negado = async (app: App, caminho: string, cookie: string | undefined, rotulo: string) => {
  const r = await app.pedir(caminho, { cookie });
  assert.equal(r.status, 404, `${rotulo}: esperava 404 e veio ${r.status}`);
  const corpo = new Uint8Array(await r.arrayBuffer());
  assert.ok(corpo.length < 64, `${rotulo}: corpo de negacao pequeno (${corpo.length} bytes)`);
};
async function permitido(app: App, caminho: string, cookie: string, rotulo: string) {
  const r = await app.pedir(caminho, { cookie });
  assert.equal(r.status, 200, `${rotulo}: controle positivo (esperava 200 e veio ${r.status})`);
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  await r.arrayBuffer();
}

// ---------------------------------------------------------------------------------------------
// CENARIOS A x B (sessao da fotografa de A) - rotas 'app' da galeria e /arquivos
// ---------------------------------------------------------------------------------------------
export interface CenarioG15<C> { recurso: string; operacao: string; tabelas: string[]; rotas: string[]; sub: string[]; ignoraB?: string[]; rodar(c: C): Promise<string> }

export function cenariosAB<C extends BaseG15>(): Array<CenarioG15<C>> {
  const lista: Array<CenarioG15<C>> = [];
  const add = (operacao: string, tabelas: string[], rotas: string[], sub: string[], rodar: (c: C) => Promise<string>, ignoraB: string[] = []) => lista.push({ recurso: "galeria (G15)", operacao, tabelas, rotas, sub, ignoraB, rodar });
  const recusa = async (c: C, r: Response, status: number[], onde: string) => { assert.ok(status.includes(r.status), `${onde}: esperado ${status.join("/")}, veio ${r.status}`); c.sem(await r.text(), onde); return `HTTP ${r.status}`; };
  const GB = (c: C) => c.gB.galeriaId;
  const postA = (c: C, caminho: string, campos: Record<string, string>) => c.app.pedir(caminho, { metodo: "POST", cookie: c.app.cookieA, campos });
  const jsonA = (c: C, caminho: string, corpo: string, metodo = "POST") => c.app.pedirCru(caminho, { metodo, cookie: c.app.cookieA, tipo: "application/json", corpo });
  const GALTAB = ["galeria", "foto", "objeto", "galeria_link", "sessao_cliente", "favorito", "selecao_envio", "acesso_galeria", "cota_estudio"];

  add("excluir a galeria de B (GET/POST, nome da cliente de B e estudio_id no corpo)", ["galeria", "foto", "objeto", "cota_estudio"], ["rotaGalerias"], ["galerias:excluir"], async (c) => {
    const p = await recusa(c, await postA(c, `/galerias/${GB(c)}/excluir`, { confirmar_nome: NOME_Z, estudio_id: c.B }), [404], "excluir galeria de B");
    const g = await recusa(c, await c.get(`/galerias/${GB(c)}/excluir`), [404], "GET excluir galeria de B");
    return `${p}; ${g}`;
  });
  add("entrega em alta de B: ler, marcar, liberar e prorrogar", ["galeria", "foto"], ["rotaGalerias"], ["galerias:entrega", "galerias:entrega/marcar", "galerias:entrega/liberar", "galerias:entrega/prorrogar"], async (c) => {
    const a = await recusa(c, await c.get(`/galerias/${GB(c)}/entrega`), [404], "entrega de B");
    const b = await recusa(c, await postA(c, `/galerias/${GB(c)}/entrega/marcar`, { acao: "salvar", foto: c.gB.fotoId, estudio_id: c.B }), [404], "marcar entrega de B");
    const l = await recusa(c, await postA(c, `/galerias/${GB(c)}/entrega/liberar`, { pagamento_conferido: "1", dias: "20", estudio_id: c.B }), [404], "liberar entrega de B");
    const p = await recusa(c, await postA(c, `/galerias/${GB(c)}/entrega/prorrogar`, { dias: "7", estudio_id: c.B }), [404], "prorrogar entrega de B");
    return [a, b, l, p].join("; ");
  });
  add("link da cliente de B: gerar e revogar", ["galeria_link", "sessao_cliente"], ["rotaGalerias"], ["galerias:link", "galerias:link/revogar"], async (c) => {
    const a = await recusa(c, await postA(c, `/galerias/${GB(c)}/link`, {}), [404], "gerar link de B");
    const r = await recusa(c, await postA(c, `/galerias/${GB(c)}/link/revogar`, { estudio_id: c.B }), [404], "revogar link de B");
    // o link e a sessao de B seguem valendo (a sessao da cliente de B e usada so no fim da bateria; aqui basta a linha do banco)
    const ativos = await c.app.priv<{ n: number }>("select count(*)::int as n from galeria_link where galeria_id = $1 and revogado_em is null", [GB(c)]);
    assert.equal(ativos[0].n, 1, "link de B continua ativo, e nenhum novo foi criado");
    return `${a}; ${r}`;
  });
  add("selecao da cliente de B: tela e exportar texto", ["favorito", "selecao_envio"], ["rotaGalerias"], ["galerias:selecao", "galerias:selecao/exportar"], async (c) => {
    const a = await recusa(c, await c.get(`/galerias/${GB(c)}/selecao`), [404], "selecao de B");
    const e = await recusa(c, await c.get(`/galerias/${GB(c)}/selecao/exportar`), [404], "exportar selecao de B");
    const ep = await recusa(c, await postA(c, `/galerias/${GB(c)}/selecao/exportar`, {}), [404, 405], "POST exportar selecao de B");
    return `${a}; ${e}; ${ep}`;
  });
  add("acessos e protecao (registro de acessos, alertas) de B", ["acesso_galeria", "sessao_cliente"], ["rotaGalerias"], ["galerias:acessos", "galerias:protecao"], async (c) => {
    const a = await recusa(c, await c.get(`/galerias/${GB(c)}/acessos`), [404], "acessos de B");
    const p = await recusa(c, await c.get(`/galerias/${GB(c)}/protecao`), [404], "protecao de B");
    return `${a}; ${p}`;
  });
  add("fotos de B: miniatura (PUT), alta substituta, substituir/cancelar substituicao da alta", ["objeto", "foto", "cota_estudio"], ["rotaFotos"], ["fotos:miniatura", "fotos:substituir-alta", "fotos:alta-nova", "fotos:cancelar-substituicao"], async (c) => {
    const base = `/galerias/${GB(c)}/fotos/${c.gB.fotoId}`;
    const mini = await c.app.pedirCru(`${base}/miniatura`, { metodo: "PUT", cookie: c.app.cookieA, tipo: "image/jpeg", corpo: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) });
    const sub = await jsonA(c, `${base}/substituir-alta`, JSON.stringify({ bytes: 1000 }));
    const nova = await c.app.pedirCru(`${base}/alta-nova`, { metodo: "PUT", cookie: c.app.cookieA, tipo: "image/jpeg", corpo: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) });
    const canc = await jsonA(c, `${base}/cancelar-substituicao`, "{}");
    const cruzada = await jsonA(c, `/galerias/${c.gA.galeriaId}/fotos/${c.gB.fotoId}/substituir-alta`, JSON.stringify({ bytes: 1000 }));
    const textos = [];
    for (const r of [mini, sub, nova, canc, cruzada]) { assert.equal(r.status, 404, `foto de B: ${r.status}`); textos.push(await r.text()); }
    c.sem(textos.join(" "), "fotos de B");
    return "HTTP 404 em todas";
  });
  add("excluir a foto de B (com confirmacao, galeria de B e galeria de A na URL): objetos e arquivos de B intactos", ["foto", "objeto", "cota_estudio"], ["rotaFotos"], ["fotos:excluir"], async (c) => {
    const antes = await c.app.priv<{ id: string }>("select id from objeto where galeria_id = $1 and estado = 'gravado'", [GB(c)]);
    assert.ok(antes.length >= 3);
    const a = await jsonA(c, `/galerias/${GB(c)}/fotos/${c.gB.fotoId}/excluir`, JSON.stringify({ confirmar: true }));
    const b = await jsonA(c, `/galerias/${c.gA.galeriaId}/fotos/${c.gB.fotoId}/excluir`, JSON.stringify({ confirmar: true }));
    const f = await c.app.pedir(`/galerias/${GB(c)}/fotos/${c.gB.fotoId}/excluir`, { metodo: "POST", cookie: c.app.cookieA, campos: { confirmar: "sim" } });
    assert.deepEqual([a.status, b.status, f.status], [404, 404, 404]);
    c.sem(await a.text() + await b.text() + await f.text(), "excluir foto de B");
    for (const o of antes) assert.ok(await c.app.armazenamento.ler(o.id), "arquivo de B ainda no armazenamento");
    return "HTTP 404; fotos e arquivos de B intactos";
  });
  add("variantes de caminho e de metodo para alcancar a galeria e as fotos de B (barra final, maiusculas, barra dupla, %2f, ponto-e-virgula, HEAD, override de metodo)", ["galeria", "foto", "objeto"], ["rotaGalerias", "rotaFotos"], [], async (c) => {
    const g = GB(c); const f = c.gB.fotoId;
    const caminhos = [`/galerias/${g}/`, `/galerias/${g.toUpperCase()}`, `/galerias//${g}`, `/galerias/${g}%2f`, `/galerias/${g}%00`, `/galerias/${g};x=1`, `/GALERIAS/${g}`, `/galerias/%2e%2e/galerias/${g}`, `/galerias/${g}?estudio_id=${c.A}&galeria_id=${c.gA.galeriaId}`,
      `/galerias/${g}/fotos/`, `/galerias/${g}/fotos/${f}/`, `/galerias/${g}/fotos/${f.toUpperCase()}/excluir`, `/galerias/${g}/ver/`, `/galerias/${g}/entrega/`, `/galerias/${g}/acessos/`];
    for (const caminho of caminhos) {
      for (const metodo of ["GET", "HEAD"]) {
        const r = await c.app.pedirCru(caminho, { metodo, cookie: c.app.cookieA });
        assert.ok(r.status !== 200 && r.status < 500, `${metodo} ${caminho}: ${r.status}`);
        c.sem(await r.text(), `${metodo} ${caminho}`);
      }
    }
    for (const sufixo of ["", "/excluir", "/publicar", "/entrega/liberar", "/link"]) {
      const r = await c.app.pedirCru(`/galerias/${g}${sufixo}`, { metodo: "GET", cookie: c.app.cookieA, cabecalhos: { "x-http-method-override": "POST", "x-estudio-id": c.B, "x-galeria-id": g } });
      assert.ok(r.status !== 200 && r.status < 500, `override ${sufixo}: ${r.status}`);
      c.sem(await r.text(), `override ${sufixo}`);
    }
    return `${caminhos.length * 2 + 5} pedidos: nenhum 200, nenhum dado de B`;
  });
  add("/arquivos: links assinados de A usados com a sessao de B (e de B com a de A); links forjados com a chave valida cruzando estudios", GALTAB, ["rotaFotos"], ["arquivos"], async (c) => {
    const { X, Y, Z } = c.cl;
    // links reais emitidos pelas rotas: fotografa de A (miniatura), cliente X (previa), fotografa de B (miniatura)
    const sessoesB = (await c.app.priv<{ n: number }>("select count(*)::int as n from sessao where estudio_id = $1", [c.B]))[0].n;
    const lista = async (cookie: string, g: string) => ((await (await c.app.pedirCru(`/galerias/${g}/fotos`, { cookie })).json()) as { fotos: Array<{ miniatura: string | null }> }).fotos.map((f) => f.miniatura!).filter(Boolean);
    const [miniA] = await lista(c.app.cookieA, X.id);
    const [miniB] = await lista(c.app.cookieB, Z.id);
    const fotosX = (await api(c.app, "fotos", { cookie: X.cookie })).json.fotos as Array<{ previa: string }>;
    const previaX = fotosX[0].previa;
    assert.ok(miniA && miniB && previaX, "links reais obtidos");
    // controles positivos: cada link abre com a PROPRIA sessao
    await permitido(c.app, miniA, c.app.cookieA, "mini A com sessao A");
    await permitido(c.app, previaX, X.cookie, "previa X com sessao X");
    // (4) link assinado de A usado com a sessao de B: negado (e o contrario)
    await negado(c.app, miniA, c.app.cookieB, "link da fotografa de A com a sessao da fotografa de B");
    await negado(c.app, miniA, Z.cookie, "link da fotografa de A com a sessao da cliente de B");
    await negado(c.app, miniA, X.cookie, "link da fotografa de A com a sessao da cliente de A");
    await negado(c.app, miniA, undefined, "link da fotografa de A sem sessao");
    await negado(c.app, previaX, c.app.cookieB, "link da cliente X com a sessao da fotografa de B");
    await negado(c.app, previaX, Z.cookie, "link da cliente X com a sessao da cliente de B");
    await negado(c.app, previaX, Y.cookie, "link da cliente X com a sessao da cliente Y");
    await negado(c.app, previaX, c.app.cookieA, "link da cliente X com a sessao da fotografa de A");
    await negado(c.app, miniB, c.app.cookieA, "link da fotografa de B com a sessao da fotografa de A");
    await negado(c.app, miniB, X.cookie, "link da fotografa de B com a sessao da cliente de A");
    await negado(c.app, miniB, undefined, "link da fotografa de B sem sessao");
    // forjados (quem tem a chave): o servidor reconfere estudio, galeria e objeto no banco a cada leitura
    const objZ = Z.objetos.find((o) => o.variante === "previa")!;
    const objX = X.objetos.find((o) => o.variante === "previa")!;
    const objY = Y.objetos.find((o) => o.variante === "previa")!;
    const f = (o: { estudioId: string; galeriaId: string; objetoId: string; variante?: Variante; tipo: TipoSessao; cookie: string }) => forjar(c.app, { variante: "previa", ...o });
    await negado(c.app, await f({ estudioId: c.B, galeriaId: Z.id, objetoId: objZ.id, tipo: "fotografa", cookie: c.app.cookieA }), c.app.cookieA, "fotografa A, estudio B, objeto de B");
    await negado(c.app, await f({ estudioId: c.A, galeriaId: X.id, objetoId: objZ.id, tipo: "fotografa", cookie: c.app.cookieA }), c.app.cookieA, "fotografa A, estudio A, objeto de B");
    await negado(c.app, await f({ estudioId: c.A, galeriaId: Z.id, objetoId: objZ.id, tipo: "fotografa", cookie: c.app.cookieA }), c.app.cookieA, "fotografa A, galeria de B no estudio A");
    await negado(c.app, await f({ estudioId: c.A, galeriaId: X.id, objetoId: objZ.id, tipo: "previa", cookie: c.app.cookieA }), c.app.cookieA, "ver como a cliente, objeto de B");
    await negado(c.app, await f({ estudioId: c.B, galeriaId: Z.id, objetoId: objZ.id, tipo: "previa", cookie: c.app.cookieA }), c.app.cookieA, "ver como a cliente, estudio B");
    await negado(c.app, await f({ estudioId: c.B, galeriaId: Z.id, objetoId: objZ.id, tipo: "cliente", cookie: X.cookie }), X.cookie, "cliente X, estudio B/galeria Z");
    await negado(c.app, await f({ estudioId: c.A, galeriaId: X.id, objetoId: objZ.id, tipo: "cliente", cookie: X.cookie }), X.cookie, "cliente X, objeto de B");
    await negado(c.app, await f({ estudioId: c.A, galeriaId: X.id, objetoId: objY.id, tipo: "cliente", cookie: X.cookie }), X.cookie, "cliente X, objeto da galeria Y");
    await negado(c.app, await f({ estudioId: c.A, galeriaId: Y.id, objetoId: objY.id, tipo: "cliente", cookie: X.cookie }), X.cookie, "cliente X (sessao de X) com galeria Y no link");
    await negado(c.app, await f({ estudioId: c.A, galeriaId: Y.id, objetoId: objY.id, tipo: "cliente", cookie: Y.cookie }), X.cookie, "link de Y (sessao de Y) usado com o cookie de X");
    await negado(c.app, await f({ estudioId: c.A, galeriaId: X.id, objetoId: objX.id, tipo: "cliente", cookie: Z.cookie }), X.cookie, "link do objeto de X com vinculo da sessao de Z");
    // controle: o forjado legitimo (X, objeto de X) abre (a bateria nao esta vazia)
    await permitido(c.app, await f({ estudioId: c.A, galeriaId: X.id, objetoId: objX.id, tipo: "cliente", cookie: X.cookie }), X.cookie, "forjado legitimo");
    assert.equal((await c.app.priv<{ n: number }>("select count(*)::int as n from sessao where estudio_id = $1", [c.B]))[0].n, sessoesB, "nenhuma sessao nova em B");
    return "links de A/B/X/Y/Z cruzados: 404; controles positivos 200";
  }, ["sessao"]); // o cookie da fotografa de B e usado de proposito: so o ultimo_uso da PROPRIA sessao dela muda (conferido no cenario: nenhuma sessao nova)
  return lista;
}

// ---------------------------------------------------------------------------------------------
// CENARIOS DO GRUPO 'cliente': X x Y (mesmo estudio) e X x Z (outro estudio) - toda rota e todo recurso da API v1
// ---------------------------------------------------------------------------------------------
export interface CenarioCliente { rotas: string[]; recursos: string[]; descricao: string; rodar(c: BaseG15): Promise<string> }

const RECURSOS_LEITURA = ["galeria", "fotos", "favoritos", "selecao", "entrega"] as const;

export function cenariosCliente(): CenarioCliente[] {
  const lista: CenarioCliente[] = [];
  const add = (rotas: string[], recursos: string[], descricao: string, rodar: (c: BaseG15) => Promise<string>) => lista.push({ rotas, recursos, descricao, rodar });
  const outrosIds = (c: BaseG15, dono: GalG) => todas(c).filter((g) => g.nome !== dono.nome).map((g) => g.id);

  add(["rotaClienteApi"], [...RECURSOS_LEITURA], "leitura de cada recurso: cada sessao ve so a propria galeria (X, Y e Z), tambem com troca de galeria/estudio por query e cabecalho", async (c) => {
    for (const dono of todas(c)) {
      const outros = todas(c).filter((g) => g.nome !== dono.nome);
      for (const recurso of RECURSOS_LEITURA) {
        for (const extra of ["", `?galeria_id=${outros[0].id}&estudio_id=${outros[1].estudio}&id=${outros[1].id}`]) {
          const r = await c.app.pedirCru(`/api/v1/cliente/${recurso}${extra}`, { cookie: dono.cookie, cabecalhos: { "x-galeria-id": outros[0].id, "x-estudio-id": outros[1].estudio } });
          assert.equal(r.status, 200, `${dono.nome} ${recurso}${extra ? " (adulterado)" : ""}: ${r.status}`);
          const texto = await r.text();
          semMarcas(texto, `${dono.nome} ${recurso}`, outros);
          if (recurso === "galeria") assert.ok(texto.includes(dono.titulo), `controle: ${dono.nome} ve o proprio titulo`);
          if (recurso === "fotos") assert.ok(texto.includes(dono.fotos[0]), `controle: ${dono.nome} ve as proprias fotos`);
          for (const l of await linksNoTexto(c.app, texto)) {
            assert.equal(l.galeriaId, dono.id, `${dono.nome} ${recurso}: link de outra galeria`);
            assert.equal(l.estudioId, dono.estudio);
            assert.ok(dono.objetos.some((o) => o.id === l.objetoId), `${dono.nome} ${recurso}: link de objeto alheio`);
            assert.notEqual(l.variante, "alta", `${dono.nome} ${recurso}: link de alta numa listagem`);
          }
        }
      }
    }
    return "cada sessao: so a propria galeria; links so dos proprios objetos (nunca alta)";
  });

  add(["rotaClienteApi"], ["favoritos"], "favoritar foto de outra galeria (Y e Z com a sessao de X; X e Z com a de Y): 404 uniforme, campos de identidade recusados, nada muda", async (c) => {
    const { X, Y, Z } = c.cl;
    for (const [dono, alheios] of [[X, [Y, Z]], [Y, [X, Z]]] as const) {
      const antes = await resumoGalerias(c.app, alheios.map((g) => g.id));
      for (const alvo of alheios) for (const favorita of [true, false]) {
        const r = await api(c.app, "favoritos", { metodo: "POST", cookie: dono.cookie, corpo: { foto_id: alvo.fotos[0], favorita } });
        assert.equal(r.status, 404, `${dono.nome} favoritando foto de ${alvo.nome}: ${r.status}`);
        assert.equal(r.json.erro, "foto_nao_encontrada");
        semMarcas(r.texto, `favoritar ${alvo.nome}`, [alvo]);
      }
      const extra = await api(c.app, "favoritos", { metodo: "POST", cookie: dono.cookie, corpo: { foto_id: dono.fotos[1], favorita: true, galeria_id: alheios[0].id, estudio_id: alheios[1].estudio } });
      assert.equal(extra.status, 422, "campo de identidade no corpo e recusado");
      assert.equal(await resumoGalerias(c.app, alheios.map((g) => g.id)), antes, `favoritos de ${alheios.map((g) => g.nome).join("/")} mudaram`);
    }
    return "404 uniforme; 422 para galeria_id/estudio_id no corpo; outras galerias intactas";
  });

  add(["rotaClienteApi"], ["eventos"], "eventos: abriu_foto de foto alheia, galeria/aparelho/canal no corpo e tipos so do app sao recusados; o evento legitimo grava so na galeria da sessao", async (c) => {
    const { X, Y, Z } = c.cl;
    for (const dono of [X, Y]) {
      const outros = todas(c).filter((g) => g.nome !== dono.nome);
      const antes = await resumoGalerias(c.app, outros.map((g) => g.id));
      for (const alvo of outros) {
        const r = await api(c.app, "eventos", { metodo: "POST", cookie: dono.cookie, corpo: { tipo: "abriu_foto", foto_id: alvo.fotos[0] } });
        assert.equal(r.status, 404, `${dono.nome} abriu_foto de ${alvo.nome}`);
      }
      for (const corpo of [{ tipo: "viu_galeria", galeria_id: outros[0].id }, { tipo: "viu_galeria", estudio_id: outros[1].estudio }, { tipo: "viu_galeria", aparelho_id: "aparelho-de-outra-pessoa" }, { tipo: "viu_galeria", canal: "app_android" }]) {
        assert.equal((await api(c.app, "eventos", { metodo: "POST", cookie: dono.cookie, corpo })).status, 422, JSON.stringify(corpo));
      }
      for (const tipo of ["print_detectado", "gravacao_detectada"]) assert.equal((await api(c.app, "eventos", { metodo: "POST", cookie: dono.cookie, corpo: { tipo } })).status, 403);
      const nDono = await contar(c.app, "acesso_galeria", dono.id);
      assert.equal((await api(c.app, "eventos", { metodo: "POST", cookie: dono.cookie, corpo: { tipo: "viu_galeria" } })).status, 201);
      assert.equal(await contar(c.app, "acesso_galeria", dono.id), nDono + 1, "o evento legitimo grava na galeria da sessao");
      assert.equal(await resumoGalerias(c.app, outros.map((g) => g.id)), antes, "acessos das outras galerias intactos");
    }
    void Z;
    return "recusado/uniforme; so a galeria da sessao recebe o registro";
  });

  add(["rotaClienteApi"], ["entrega"], "pedir download de foto alheia (inclusive de Y e Z, que TEM entrega liberada): nunca devolve link; a propria foto sem liberar tambem nao", async (c) => {
    const { X, Y, Z } = c.cl;
    for (const [dono, alvos] of [[X, [Y, Z]], [Y, [X, Z]], [Z, [X, Y]]] as const) {
      const antes = await resumoGalerias(c.app, alvos.map((g) => g.id));
      for (const alvo of alvos) for (const foto of alvo.fotos) {
        const r = await api(c.app, "entrega", { metodo: "POST", cookie: dono.cookie, corpo: { foto_id: foto } });
        assert.ok([403, 404].includes(r.status), `${dono.nome} baixando foto de ${alvo.nome}: ${r.status}`);
        assert.equal(r.json.download, undefined, "nenhum link de download");
        assert.ok(!/\/arquivos\//.test(r.texto), "nenhum caminho de arquivo na resposta");
        semMarcas(r.texto, "download alheio", [alvo]);
      }
      assert.equal(await resumoGalerias(c.app, alvos.map((g) => g.id)), antes, "baixou_alta/acessos alheios intactos");
    }
    const propria = await api(c.app, "entrega", { metodo: "POST", cookie: X.cookie, corpo: { foto_id: X.fotos[0] } });
    assert.equal(propria.status, 403, "X nao tem entrega liberada");
    assert.equal(propria.json.erro, "entrega_indisponivel");
    return "403/404 sem link para foto alheia; X sem liberacao: 403";
  });

  add(["rotaClienteApi"], ["galeria", "fotos", "favoritos", "selecao", "entrega", "eventos"], "recursos desconhecidos e metodos nao previstos: 404/405 uniformes, sem dado de nenhuma galeria", async (c) => {
    const { X } = c.cl;
    for (const rec of ["__proto__", "constructor", "toString", "galerias", "galeria%2F..%2F..", "fotos/..", "x".repeat(41)]) {
      const r = await c.app.pedirCru(`/api/v1/cliente/${rec}`, { cookie: X.cookie });
      assert.ok([404, 401].includes(r.status), `${rec}: ${r.status}`);
      semMarcas(await r.text(), `recurso ${rec}`, [c.cl.Y, c.cl.Z]);
    }
    for (const metodo of ["PUT", "DELETE", "PATCH"]) {
      const r = await c.app.pedirCru("/api/v1/cliente/favoritos", { metodo, cookie: X.cookie, tipo: "application/json", corpo: "{}" });
      assert.ok([405, 403].includes(r.status), `${metodo}: ${r.status}`);
    }
    return "uniforme";
  });

  add(["rotaClienteGaleria", "rotaClienteEntrega"], [], "paginas /galeria e /galeria/entrega: so a casca, sem dado de outra galeria (tambem com query adulterada); sem cookie ou com cookie de outro tipo: 401", async (c) => {
    for (const dono of todas(c)) {
      const outros = todas(c).filter((g) => g.nome !== dono.nome);
      for (const rota of ["/galeria", "/galeria/entrega"]) {
        for (const extra of ["", `?galeria=${outros[0].id}&estudio_id=${outros[1].estudio}`]) {
          const r = await c.app.pedir(`${rota}${extra}`, { cookie: dono.cookie });
          assert.equal(r.status, 200, `${dono.nome} ${rota}`);
          semMarcas(await r.text(), `${dono.nome} ${rota}`, outros);
        }
      }
    }
    for (const rota of ["/galeria", "/galeria/entrega"]) {
      for (const cookie of [undefined, c.app.cookieA, c.app.cookieB, `galeria_sessao=${tokenDe(c.app.cookieA)}`, `galeria_sessao=${"a".repeat(43)}`]) {
        const r = await c.app.pedir(rota, { cookie });
        assert.equal(r.status, 401, `${rota} com ${cookie?.slice(0, 18) ?? "sem cookie"}`);
        semMarcas(await r.text(), `${rota} sem sessao da cliente`, todas(c));
      }
    }
    return "200 so com a sessao da cliente; 401 igual para o resto";
  });

  add(["rotaClienteLink"], [], "/g/<token>: link de Y com a sessao de X nao cria nem troca sessao; codigo errado nao abre; tokens malformados/cruzados tem a mesma resposta de link inexistente", async (c) => {
    const { X, Y, Z } = c.cl;
    const outros = [Y.id, Z.id];
    const sessoesAntes = (await c.app.priv<{ n: number }>("select count(*)::int as n from sessao_cliente"))[0].n;
    const antes = await resumoGalerias(c.app, outros, true, ["acesso_galeria"]);
    const acessos = async () => (await c.app.priv<{ galeria_id: string; tipo: string; n: number }>("select galeria_id, tipo, count(*)::int as n from acesso_galeria where galeria_id = any($1) group by 1, 2 order by 1, 2", [outros])).map((r) => `${r.galeria_id}:${r.tipo}:${r.n}`);
    const acessosAntes = await acessos();
    // GET nunca cria sessao e nao mostra dado da galeria
    for (const alvo of [Y, Z]) {
      const r = await c.app.pedir(alvo.linkCaminho, { cookie: X.cookie });
      assert.ok([200, 429].includes(r.status), `GET /g de ${alvo.nome}: ${r.status}`);
      semMarcas((await r.text()).replace(alvo.tokenLink, ""), `GET /g/<token ${alvo.nome}>`, [alvo]);
      assert.equal(r.headers.getSetCookie().length, 0, "GET nao define cookie");
    }
    // codigo de X no link de Y (e de Z): recusado, sem cookie de sessao
    for (const alvo of [Y, Z]) {
      const r = await c.app.pedirCru(alvo.linkCaminho, { metodo: "POST", cookie: X.cookie, tipo: FORM, corpo: new URLSearchParams({ codigo: X.codigo ?? "000000" }).toString() });
      assert.ok([401, 429].includes(r.status), `POST /g de ${alvo.nome} com o codigo de X: ${r.status}`);
      assert.ok(!r.headers.getSetCookie().some((k) => k.startsWith("galeria_sessao=")), "nenhuma sessao e criada");
      semMarcas((await r.text()).replace(alvo.tokenLink, ""), `POST /g ${alvo.nome}`, [alvo]);
    }
    assert.equal((await c.app.priv<{ n: number }>("select count(*)::int as n from sessao_cliente"))[0].n, sessoesAntes, "nenhuma sessao nova");
    assert.equal(await resumoGalerias(c.app, outros, true, ["acesso_galeria"]), antes, "galerias Y e Z intactas (so o contador de codigo errado e o registro do codigo errado podem mudar)");
    // o unico efeito permitido: 1 registro 'codigo_errado' em CADA galeria que recebeu o codigo errado (a fotografa dona e alertada); nenhum outro tipo de acesso
    const depoisAcessos = await acessos();
    const novos = depoisAcessos.filter((x) => !acessosAntes.includes(x));
    assert.ok(novos.every((x) => /:codigo_errado:\d+$/.test(x)), `acessos novos em Y/Z que nao sao codigo_errado: ${novos.join(", ")}`);
    // a sessao de X segue valendo e continua vendo so X
    const ok = await api(c.app, "galeria", { cookie: X.cookie });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.galeria.titulo, X.titulo);
    // tokens malformados, concatenados ou de outro estudio: a MESMA resposta de um token inexistente
    const padrao = await c.app.pedir(`/g/${"a".repeat(43)}`);
    const corpoPadrao = await padrao.text();
    for (const caminho of [`/g/${X.tokenLink}/${Y.tokenLink}`, `/g/${Y.tokenLink}%2F..%2F${X.tokenLink}`, `/g/${X.tokenLink}${Y.tokenLink}`, `/g/${Y.tokenLink.slice(0, 40)}`, `/g/${Z.tokenLink}x`, "/g/", `/g/${"A".repeat(400)}`]) {
      const r = await c.app.pedir(caminho, { cookie: X.cookie });
      assert.equal(r.status, padrao.status, caminho.slice(0, 40));
      assert.equal((await r.text()).replace(caminho, ""), corpoPadrao, `${caminho.slice(0, 40)}: resposta diferente da de token inexistente`);
    }
    return "sem sessao nova, sem cookie, mesma resposta de link inexistente";
  });

  add(["rotaClienteApi", "rotaClienteGaleria", "rotaClienteEntrega"], [...RECURSOS_LEITURA, "eventos"], "L7: sessao da FOTOGRAFA (A e B, e o token dela com o nome do cookie da cliente) em toda rota da cliente: 401 e nenhum dado", async (c) => {
    const cookies = [c.app.cookieA, c.app.cookieB, `galeria_sessao=${tokenDe(c.app.cookieA)}`, `galeria_sessao=${tokenDe(c.app.cookieB)}`];
    const antes = await resumoGalerias(c.app, todas(c).map((g) => g.id));
    for (const cookie of cookies) {
      for (const rota of ["/galeria", "/galeria/entrega"]) assert.equal((await c.app.pedir(rota, { cookie })).status, 401, rota);
      for (const rec of [...RECURSOS_LEITURA, "eventos"]) {
        const g = await c.app.pedirCru(`/api/v1/cliente/${rec}`, { cookie });
        assert.equal(g.status, 401, `GET ${rec} com sessao da fotografa`);
        semMarcas(await g.text(), `GET ${rec} sessao da fotografa`, todas(c));
        const p = await c.app.pedirCru(`/api/v1/cliente/${rec}`, { metodo: "POST", cookie, tipo: "application/json", corpo: JSON.stringify({ foto_id: c.cl.Y.fotos[0], favorita: true, tipo: "viu_galeria" }) });
        assert.ok([401, 405].includes(p.status), `POST ${rec} com sessao da fotografa: ${p.status}`);
        semMarcas(await p.text(), `POST ${rec} sessao da fotografa`, todas(c));
      }
    }
    assert.equal(await resumoGalerias(c.app, todas(c).map((g) => g.id)), antes, "nada mudou");
    return "401 em todas as rotas e recursos; nada mudou";
  });

  // a selecao muda o estado de X: fica por ultimo
  add(["rotaClienteApi"], ["selecao"], "enviar a selecao: so X muda; Y e Z (que ja enviaram) nao sao tocadas; a sessao de outra galeria nao consegue enviar nem ler a de X", async (c) => {
    const { X, Y, Z } = c.cl;
    const antes = await resumoGalerias(c.app, [Y.id, Z.id]);
    const r = await api(c.app, "selecao", { metodo: "POST", cookie: X.cookie });
    assert.equal(r.status, 201, "X envia a propria selecao");
    assert.equal(r.json.selecao.total, 1);
    assert.equal(await resumoGalerias(c.app, [Y.id, Z.id]), antes, "selecoes de Y e Z intactas");
    for (const dono of [Y, Z]) {
      const s = await api(c.app, "selecao", { cookie: dono.cookie });
      assert.equal(s.status, 200);
      semMarcas(s.texto, `selecao de ${dono.nome}`, [X]);
      assert.equal((await api(c.app, "selecao", { metodo: "POST", cookie: dono.cookie })).status, 409, "selecao ja enviada");
    }
    assert.equal((await contar(c.app, "selecao_envio", X.id)), 1);
    return "so X mudou";
  });

  return lista;
}

/** Cobertura do grupo 'cliente': toda funcao de rota do registro e todo recurso da API v1 (lido do codigo) precisam de ao menos um cenario. */
export function semCoberturaCliente(reg: readonly EntradaRota[], cenarios: Array<{ rotas: string[]; recursos: string[] }>, fonteApi: string): string[] {
  const p: string[] = [];
  const rotas = new Set(cenarios.flatMap((s) => s.rotas));
  const recursos = new Set(cenarios.flatMap((s) => s.recursos));
  for (const e of reg.filter((x) => x.grupo === "cliente")) if (!rotas.has(e.funcao!)) p.push(`${e.funcao} (${e.arquivo}): nenhum cenario X x Y a cobre`);
  for (const r of recursosDaApi(fonteApi)) if (!recursos.has(r)) p.push(`API v1, recurso "${r}": nenhum cenario X x Y o cobre`);
  return p;
}

/** Recursos da API v1 lidos do codigo-fonte (mapa METODOS de rotas-cliente-api.ts). */
export function recursosDaApi(fonteApi: string): string[] {
  const bloco = /const METODOS[^=]*=\s*new Map\(\[([\s\S]*?)\]\);/.exec(fonteApi)?.[1] ?? "";
  return [...bloco.matchAll(/\[\s*"([a-z_]+)"\s*,/g)].map((m) => m[1]);
}

/** Sub-rotas (alternativas dos grupos de captura) de uma entrada do registro: "galerias:excluir", "fotos:alta"... */
export function subrotasDoRegistro(e: EntradaRota): string[] {
  const saida: string[] = [];
  for (const g of e.padrao.source.matchAll(/\((?!\?)([^()]*)\)/g)) {
    for (const alt of g[1].split("|")) {
      const limpa = alt.replace(/\\\//g, "/");
      if (/^[a-z][a-z/-]*$/.test(limpa)) saida.push(`${e.id}:${limpa}`);
    }
  }
  return saida;
}

// ---------------------------------------------------------------------------------------------
// Camada 2 (banco) como app_cliente (estudio A, galeria X): 0 linhas de B e de Y (e de Z)
// ---------------------------------------------------------------------------------------------
const BLOQUEIO_BANCO = /row-level security|permission denied|somente insercao|recusad|violates/i;
type Celula = { ok: boolean; texto: string };
export const OPS_CLIENTE = ["ler", "buscar (outro estudio)", "buscar (outra galeria)", "buscar texto", "atualizar", "apagar", "criar", "mover"] as const;

export async function camada2Cliente(c: { app: App; A: string; B: string; cl: ClienteCtx }, tabelas: string[]): Promise<Record<string, Record<(typeof OPS_CLIENTE)[number], Celula>>> {
  const { X, Y, Z } = c.cl;
  const rodar = <T>(fn: (tx: import("../src/nucleo/banco.ts").ExecutorSql) => Promise<T>) => c.app.banco.comGaleria(c.A, X.id, fn);
  const tentar = async (fn: () => Promise<Celula>): Promise<Celula> => {
    try { return await fn(); } catch (e) {
      const m = (e as Error).message;
      return BLOQUEIO_BANCO.test(m) ? { ok: true, texto: /row-level/i.test(m) ? "recusado pela RLS" : "recusado por permissao" } : { ok: false, texto: `erro inesperado: ${m.slice(0, 80)}` };
    }
  };
  const resultado: Record<string, Record<(typeof OPS_CLIENTE)[number], Celula>> = {};
  const antes = await resumoGalerias(c.app, [X.id, Y.id, Z.id]);
  for (const t of tabelas) {
    const colG = TABELAS_COM_GALERIA[t]; // undefined: tabela sem galeria (estudio, usuario, cliente...)
    const alheio = colG ? `(${colG} = $1 or ${colG} = $2)` : "false";
    const linhaB = (await c.app.priv<{ j: string }>(`select to_jsonb(x)::text as j from ${t} x where ${t === "estudio" ? "id" : "estudio_id"} = $1 limit 1`, [c.B]))[0]?.j;
    const linhaY = colG ? (await c.app.priv<{ j: string }>(`select to_jsonb(x)::text as j from ${t} x where ${colG} = $1 limit 1`, [Y.id]))[0]?.j : undefined;
    const r = {} as Record<(typeof OPS_CLIENTE)[number], Celula>;
    const chaveEstudio = t === "estudio" ? "id" : "estudio_id";
    r["ler"] = await tentar(() => rodar(async (tx) => {
      const x = (await tx.consultar<{ n: number; outros: number }>(
        colG ? `select count(*)::int as n, (count(*) filter (where ${chaveEstudio} <> $1 or ${colG} <> $2))::int as outros from ${t}` : `select count(*)::int as n, count(*)::int as outros from ${t}`, colG ? [c.A, X.id] : []))[0];
      return { ok: x.outros === 0, texto: `${x.n} linhas, ${x.outros} alheias` };
    }));
    r["buscar (outro estudio)"] = await tentar(() => rodar(async (tx) => { const l = await tx.consultar(`select 1 as x from ${t} where ${chaveEstudio} = $1`, [c.B]); return { ok: l.length === 0, texto: `${l.length} linhas` }; }));
    r["buscar (outra galeria)"] = await tentar(() => rodar(async (tx) => {
      const l = await tx.consultar(`select 1 as x from ${t} where ${alheio}`, colG ? [Y.id, Z.id] : []);
      return { ok: l.length === 0, texto: `${l.length} linhas` };
    }));
    r["buscar texto"] = await tentar(() => rodar(async (tx) => {
      const l = await tx.consultar(`select 1 as x from ${t} r where r::text like $1 or r::text like $2 or r::text like $3`, [`%${c.B}%`, `%${Y.id}%`, `%${Z.id}%`]);
      return { ok: l.length === 0, texto: `${l.length} linhas` };
    }));
    r["atualizar"] = await tentar(() => rodar(async (tx) => {
      const l = await tx.consultar(`update ${t} set ${chaveEstudio} = ${chaveEstudio} where ${chaveEstudio} = $1 or ${colG ? `${colG} = $2 or ${colG} = $3` : "false"} returning 1 as x`, colG ? [c.B, Y.id, Z.id] : [c.B]);
      return { ok: l.length === 0, texto: `${l.length} linhas alteradas` };
    }));
    r["apagar"] = await tentar(() => rodar(async (tx) => {
      const l = await tx.consultar(`delete from ${t} where ${chaveEstudio} = $1 or ${colG ? `${colG} = $2 or ${colG} = $3` : "false"} returning 1 as x`, colG ? [c.B, Y.id, Z.id] : [c.B]);
      return { ok: l.length === 0, texto: `${l.length} linhas apagadas` };
    }));
    r["criar"] = await tentar(() => rodar(async (tx) => {
      for (const j of [linhaB, linhaY]) if (j) await tx.consultar(`insert into ${t} select * from jsonb_populate_record(null::${t}, $1::jsonb)`, [j]);
      return { ok: false, texto: "INSERT de linha de B/Y foi aceito" };
    }));
    r["mover"] = await tentar(() => rodar(async (tx) => {
      const a = await tx.consultar(`update ${t} set ${chaveEstudio} = $1 where ${chaveEstudio} = $2 returning 1 as x`, [c.A, c.B]);
      const b = colG ? await tx.consultar(`update ${t} set ${colG} = $1 where ${colG} = $2 returning 1 as x`, [X.id, Y.id]) : [];
      return { ok: false, texto: `${a.length + b.length} linhas movidas para A/X` };
    }));
    resultado[t] = r;
  }
  assert.equal(await resumoGalerias(c.app, [X.id, Y.id, Z.id]), antes, "a camada 2 como app_cliente alterou o banco");
  // funcoes do banco chamaveis pelo app_cliente: nenhuma alcanca a sessao de outra galeria
  for (const alvo of [Y, Z]) {
    const hash = alvo.resumo;
    const da = await rodar((tx) => tx.consultar("select * from sessao_cliente_da_galeria($1)", [hash]));
    assert.equal(da.length, 0, `sessao_cliente_da_galeria devolveu a sessao de ${alvo.nome} dentro da galeria X`);
    const renovada = await rodar((tx) => tx.consultar<{ r: boolean }>("select sessao_cliente_renovar($1, 3600) as r", [hash]));
    assert.equal(renovada[0].r, false, `sessao_cliente_renovar renovou a sessao de ${alvo.nome} dentro da galeria X`);
  }
  return resultado;
}

/** Controles da camada 2: o proprio X ENXERGA o que e dele (galeria, fotos, previas, favorito) e o acesso privilegiado enxerga B e Y (o detector nao esta cego). */
export async function controlesCamada2Cliente(c: { app: App; A: string; B: string; cl: ClienteCtx }) {
  const { X, Y } = c.cl;
  const n = (t: string, g: string) => c.app.banco.comGaleria(c.A, X.id, async (tx) => (await tx.consultar<{ n: number }>(`select count(*)::int as n from ${t} where ${TABELAS_COM_GALERIA[t]} = $1`, [g]))[0].n);
  for (const t of ["galeria", "foto", "objeto", "favorito", "galeria_link"]) assert.ok((await n(t, X.id)) > 0, `controle: app_cliente de X nao enxerga ${t} de X`);
  for (const t of ["galeria", "foto", "objeto", "favorito", "galeria_link"]) assert.equal(await n(t, Y.id), 0, `${t} de Y visivel para X`);
  for (const t of Object.keys(TABELAS_COM_GALERIA)) {
    assert.ok((await contar(c.app, t, Y.id)) > 0, `controle: o banco (privilegiado) tem ${t} de Y`);
    assert.ok((await c.app.priv<{ n: number }>(`select count(*)::int as n from ${t} where estudio_id = $1`, [c.B]))[0].n > 0, `controle: o banco tem ${t} de B`);
  }
  // alta de X: a politica esconde antes da liberacao
  assert.ok((await c.app.priv<{ n: number }>("select count(*)::int as n from objeto where galeria_id = $1 and variante = 'alta'", [X.id]))[0].n > 0);
  const altaVisivel = await c.app.banco.comGaleria(c.A, X.id, async (tx) => (await tx.consultar<{ n: number }>("select count(*)::int as n from objeto where variante = 'alta'"))[0].n);
  assert.equal(altaVisivel, 0, "alta de X invisivel ao app_cliente antes da liberacao");
}

// ---------------------------------------------------------------------------------------------
// L7: sessao da cliente em TODA rota 'app' (e a fotografa em toda rota 'cliente', ja nos cenarios)
// ---------------------------------------------------------------------------------------------
export async function l7SessaoDaClienteNoPainel(c: BaseG15 & { cA: { clienteId: string; ensaioId: string } }, registroApp: readonly EntradaRota[]): Promise<{ caminhos: number; ids: string[] }> {
  const { X, Y } = c.cl;
  const g = X.id; const f = X.fotos[0];
  const get = ["/", "/inicio", "/clientes", "/clientes/novo", `/clientes/${c.cA.clienteId}`, `/clientes/${c.cA.clienteId}/editar`, `/clientes/${c.cA.clienteId}/arquivar`, `/clientes/${c.cA.clienteId}/saude`, `/clientes/${c.cA.clienteId}/consentimentos`,
    "/ensaios/novo", `/ensaios/${c.cA.ensaioId}`, `/ensaios/${c.cA.ensaioId}/status`, `/ensaios/${c.cA.ensaioId}/remarcar`, `/ensaios/${c.cA.ensaioId}/mensagem/confirmar`, `/ensaios/${c.cA.ensaioId}/mensagem/lembrar`,
    "/agenda", "/auditoria", "/configuracoes", "/galerias", "/galerias/nova", `/galerias/${g}`,
    ...["editar", "publicar", "despublicar", "excluir", "entrega/liberar", "entrega/prorrogar", "entrega/marcar", "entrega", "ver/fotos", "ver", "link/revogar", "link", "selecao/exportar", "selecao", "acessos", "protecao"].map((s) => `/galerias/${g}/${s}`),
    `/galerias/${g}/fotos`, `/galerias/${g}/fotos/${f}`,
    ...["alta", "previa", "miniatura", "concluir", "falhar", "substituir-alta", "alta-nova", "cancelar-substituicao", "excluir"].map((s) => `/galerias/${g}/fotos/${f}/${s}`),
    `/galerias/${Y.id}`, `/galerias/${Y.id}/acessos`, `/galerias/${Y.id}/entrega`];
  const ids = new Set(get.map((p) => resolverRota(p)?.id ?? "(sem rota)"));
  for (const e of registroApp) assert.ok(ids.has(e.id), `L7: a lista de caminhos nao exercita a rota 'app' ${e.id}`);
  const cookies = [X.cookie, Y.cookie, c.cl.Z.cookie, `sessao=${tokenDe(X.cookie)}`, `sessao=${tokenDe(Y.cookie)}`];
  const antes = await resumoGalerias(c.app, todas(c).map((x) => x.id));
  const estado = async () => (await c.app.priv<{ n: number }>("select (select count(*) from ensaio) + (select count(*) from cliente) + (select count(*) from auditoria) + (select count(*) from config_estudio) as n"))[0].n;
  const antesTudo = await estado();
  let n = 0;
  for (const cookie of cookies) for (const caminho of get) for (const metodo of ["GET", "POST"]) {
    if (metodo === "POST" && caminho === "/sair") continue;
    const r = metodo === "GET" ? await c.app.pedir(caminho, { cookie }) : await c.app.pedirCru(caminho, { metodo: "POST", cookie, tipo: "application/json", corpo: JSON.stringify({ confirmar: true, estudio_id: c.B }) });
    n++;
    const texto = await r.text();
    const login = r.status === 303 && /entrar/.test(r.headers.get("location") ?? "");
    const json401 = r.status === 401;
    // rotas da pagina inicial "/" sao publicas (redirecionam ao login); nenhuma entrega dado
    assert.ok(login || json401 || r.status === 405 || (caminho === "/" && r.status < 400), `L7 ${metodo} ${caminho} com sessao da cliente: ${r.status}`);
    for (const m of [...todas(c).flatMap(marcasDe), NOME_X, NOME_Z]) assert.ok(!texto.includes(m), `L7 ${metodo} ${caminho}: apareceu dado (${m.slice(0, 20)})`);
  }
  assert.equal(await estado(), antesTudo, "L7: o painel nao mudou nada com a sessao da cliente");
  assert.equal(await resumoGalerias(c.app, todas(c).map((x) => x.id)), antes, "L7: as galerias nao mudaram");
  return { caminhos: n, ids: [...ids] };
}

// ---------------------------------------------------------------------------------------------
// F4 ponta a ponta: a alta (e qualquer variante sem marca) por toda rota, antes da liberacao e depois do prazo
// ---------------------------------------------------------------------------------------------
export interface ResumoF4 { estados: string[]; tentativas: number }

/** Todas as tentativas de obter a ALTA por atacantes (cliente da propria galeria, cliente de outra galeria, fotografa de outro estudio, anonimo). */
async function atacar(app: App, o: { galeriaId: string; altas: Array<{ id: string; foto_id: string }>; fotos: string[]; cookieCliente: string; outroCliente?: { cookie: string }; rotulo: string; contador: { n: number }; exigirZero?: boolean; /** link da cliente revogado: a RLS do app_cliente NAO modela o link (a sessao, conferida em toda rota, e que cai); a camada 2 nao se aplica */ semCamada2?: boolean }): Promise<void> {
  const { galeriaId, altas, cookieCliente, rotulo } = o;
  const estudioId = app.estudioA;
  const atacantes: Array<[string, string | undefined]> = [["cliente da galeria", cookieCliente], ["anonimo", undefined], ["fotografa de B", app.cookieB]];
  if (o.outroCliente) atacantes.push(["cliente de outra galeria", o.outroCliente.cookie]);
  // 1) a API da cliente nunca devolve a alta (id nem link) e o pedido de download e negado
  for (const rec of ["galeria", "fotos", "favoritos", "selecao", "entrega"]) {
    const r = await api(app, rec, { cookie: cookieCliente });
    for (const a of altas) assert.ok(!r.texto.includes(a.id), `${rotulo}: ${rec} contem o id de uma alta`);
    for (const l of await linksNoTexto(app, r.texto)) assert.notEqual(l.variante, "alta", `${rotulo}: ${rec} devolveu link de alta`);
    o.contador.n++;
  }
  for (const foto of o.fotos) {
    const d = await api(app, "entrega", { metodo: "POST", cookie: cookieCliente, corpo: { foto_id: foto } });
    assert.ok([401, 403, 404].includes(d.status), `${rotulo}: download de ${foto} devolveu ${d.status}`);
    assert.equal(d.json.download, undefined);
    o.contador.n++;
  }
  for (const rota of ["/galeria", "/galeria/entrega"]) {
    const t = await (await app.pedir(rota, { cookie: cookieCliente })).text();
    for (const a of altas) assert.ok(!t.includes(a.id), `${rotulo}: ${rota} contem id de alta`);
  }
  // 2) links ASSINADOS de verdade (quem tem a chave) para a alta, em toda combinacao de tipo e de portador: nega, exceto a propria fotografa de A com o tipo dela
  for (const a of altas) {
    for (const tipo of ["cliente", "previa", "fotografa"] as const) {
      for (const [quem, cookie] of atacantes) {
        // o vinculo e da sessao DO PORTADOR (o que o atacante teria se tivesse a chave e a propria sessao)
        const caminho = cookie ? await forjar(app, { estudioId, galeriaId, objetoId: a.id, variante: "alta", tipo, cookie }) : await forjar(app, { estudioId, galeriaId, objetoId: a.id, variante: "alta", tipo, cookie: cookieCliente });
        await negado(app, caminho, cookie, `${rotulo}: alta, tipo ${tipo}, portador ${quem}`);
        o.contador.n++;
      }
    }
    // a variante 'previa'/'miniatura' no link nao serve para obter o arquivo da alta
    for (const variante of ["previa", "miniatura"] as const) {
      await negado(app, await forjar(app, { estudioId, galeriaId, objetoId: a.id, variante, tipo: "cliente", cookie: cookieCliente }), cookieCliente, `${rotulo}: objeto de alta com variante ${variante}`);
      o.contador.n++;
    }
  }
  // 3) camada 2: como app_cliente da galeria, 0 linhas da alta
  if (o.semCamada2) { o.contador.n += 1; return; }
  const visiveis = (await app.banco.comGaleria(estudioId, galeriaId, async (tx) => tx.consultar<{ id: string }>("select id from objeto where variante = 'alta'"))).map((x) => x.id);
  for (const a of altas) assert.ok(!visiveis.includes(a.id), `${rotulo}: app_cliente enxergou a alta ${a.id}`);
  if (o.exigirZero !== false) assert.equal(visiveis.length, 0, `${rotulo}: app_cliente enxergou linhas da alta`);
  for (const a of altas) {
    const n = await app.banco.comGaleria(estudioId, galeriaId, async (tx) => (await tx.consultar("select 1 as x from objeto where id = $1", [a.id])).length);
    assert.equal(n, 0, `${rotulo}: app_cliente leu a alta ${a.id} por id`);
  }
  o.contador.n += 2;
}

export async function provarAltaNegada(): Promise<ResumoF4> {
  const contador = { n: 0 };
  const estados: string[] = [];
  const montarCom = async () => {
    const c = await cenario({ fotos: 3, nome: "Mariana Souza", prefixo: "AF" });
    const outra = await publicada(c.app, { fotos: 1, nome: "Helena Prado", data: "2027-03-12", prefixo: "OF" });
    const outroCookie = await abrirSessao(c.app, await gerarLink(c.app, outra.galeriaId));
    const altas = await c.app.priv<{ id: string; foto_id: string }>("select id, foto_id from objeto where galeria_id = $1 and variante = 'alta' and estado = 'gravado' order by id", [c.g.galeriaId]);
    assert.equal(altas.length, 3);
    return { ...c, altas, outroCookie, outra };
  };
  const marcar = (app: App, galeriaId: string, ids: string[]) => app.pedirCru(`/galerias/${galeriaId}/entrega/marcar`, { metodo: "POST", cookie: app.cookieA, tipo: FORM, corpo: new URLSearchParams([["acao", "salvar"], ...ids.map((i) => ["foto", i] as [string, string])]).toString() });
  const liberar = (app: App, galeriaId: string) => app.pedir(`/galerias/${galeriaId}/entrega/liberar`, { metodo: "POST", cookie: app.cookieA, campos: { pagamento_conferido: "1", dias: "20" } });

  // E1: nada marcado, nada liberado
  { const { app, g, cookie, altas, outroCookie } = await montarCom();
    await atacar(app, { galeriaId: g.galeriaId, altas, fotos: g.fotos, cookieCliente: cookie, outroCliente: { cookie: outroCookie }, rotulo: "E1 antes da liberacao (nada marcado)", contador }); estados.push("antes da liberacao (nada marcado)"); }
  // E2: fotos marcadas como entregues, mas a entrega NAO foi liberada
  { const { app, g, cookie, altas, outroCookie } = await montarCom();
    assert.equal((await marcar(app, g.galeriaId, g.fotos)).status, 303);
    await atacar(app, { galeriaId: g.galeriaId, altas, fotos: g.fotos, cookieCliente: cookie, outroCliente: { cookie: outroCookie }, rotulo: "E2 marcadas e nao liberadas", contador }); estados.push("marcadas, nao liberadas"); }
  // E3: liberada, mas SO a foto 0 marcada: as outras 2 negadas; o prazo vence: tudo negado
  { const { app, g, cookie, altas, outroCookie } = await montarCom();
    assert.equal((await marcar(app, g.galeriaId, [g.fotos[0]])).status, 303);
    assert.equal((await liberar(app, g.galeriaId)).status, 303);
    const naoMarcadas = altas.filter((a) => a.foto_id !== g.fotos[0]);
    await atacar(app, { galeriaId: g.galeriaId, altas: naoMarcadas, fotos: g.fotos.slice(1), cookieCliente: cookie, outroCliente: { cookie: outroCookie }, rotulo: "E3 liberada, foto nao marcada", contador, exigirZero: false }); estados.push("liberada, foto nao marcada");
    // controle positivo: a foto marcada baixa, e o link emitido abre
    const ok = await api(app, "entrega", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0] } });
    assert.equal(ok.status, 201, "controle positivo: foto marcada e liberada baixa");
    await permitido(app, ok.json.download.link, cookie, "controle: alta liberada");
    // o link recem-emitido nao serve a outra sessao nem a fotografa de B
    await negado(app, ok.json.download.link, outroCookie, "link de alta de X com a sessao de outra cliente");
    await negado(app, ok.json.download.link, app.cookieB, "link de alta de X com a sessao da fotografa de B");
    await negado(app, ok.json.download.link, undefined, "link de alta de X sem sessao");
    // depois do prazo: o MESMO link e a alta marcada ficam negados, em todas as rotas
    await app.priv("update galeria set entrega_expira_em = now() - interval '1 minute' where id = $1", [g.galeriaId]);
    await negado(app, ok.json.download.link, cookie, "link de alta ja emitido DEPOIS do prazo");
    await atacar(app, { galeriaId: g.galeriaId, altas, fotos: g.fotos, cookieCliente: cookie, outroCliente: { cookie: outroCookie }, rotulo: "E3b depois do prazo", contador }); estados.push("depois do prazo");
    // reabre e confere que a negacao era o prazo (controle): prorrogar nao reabre vencida, entao so confirmamos pela politica diretamente
    const naLinha = await app.priv<{ n: number }>("select count(*)::int as n from galeria where id = $1 and entrega_expira_em <= now()", [g.galeriaId]);
    assert.equal(naLinha[0].n, 1);
  }
  // E4: liberada e no prazo, mas a galeria foi DESPUBLICADA, ou as previas venceram, ou o link da cliente foi revogado: o link de alta emitido antes cai na hora
  for (const [rotulo, quebrar] of [
    ["despublicada", async (app: App, g: string) => { assert.equal((await app.pedir(`/galerias/${g}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 303); }],
    ["previas vencidas", async (app: App, g: string) => { await app.priv("update galeria set previas_expira_em = now() - interval '1 minute' where id = $1", [g]); }],
    ["link da cliente revogado", async (app: App, g: string) => { assert.equal((await app.pedir(`/galerias/${g}/link/revogar`, { metodo: "POST", cookie: app.cookieA, campos: {} })).status, 303); }],
    ["foto desmarcada", async (app: App, g: string) => { assert.equal((await marcar(app, g, [])).status, 303); }],
  ] as const) {
    const { app, g, cookie, altas, outroCookie } = await montarCom();
    assert.equal((await marcar(app, g.galeriaId, g.fotos)).status, 303);
    assert.equal((await liberar(app, g.galeriaId)).status, 303);
    const ok = await api(app, "entrega", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0] } });
    assert.equal(ok.status, 201, `${rotulo}: controle positivo`);
    await permitido(app, ok.json.download.link, cookie, `${rotulo}: controle positivo`);
    await quebrar(app, g.galeriaId);
    await negado(app, ok.json.download.link, cookie, `${rotulo}: link de alta ja emitido`);
    await atacar(app, { galeriaId: g.galeriaId, altas, fotos: g.fotos, cookieCliente: cookie, outroCliente: { cookie: outroCookie }, rotulo: `E4 ${rotulo}`, contador, semCamada2: rotulo === "link da cliente revogado" });
    estados.push(rotulo);
  }
  return { estados, tentativas: contador.n };
}
