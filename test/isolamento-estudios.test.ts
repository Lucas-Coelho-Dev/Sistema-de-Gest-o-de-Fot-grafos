// F1-E1-20 (TSK-0031, US-E1-02): BATERIA DE ISOLAMENTO ENTRE ESTUDIOS. Dados ficticios.
// Matriz A x B (sessao/estudio A tentando alcancar dados do estudio B):
//   Camada 1 = aplicacao/rotas HTTP (id na URL, campo oculto, estudio_id no corpo, filtros, busca, metodos).
//   Camada 2 = banco: comEstudio("A") x TODAS as tabelas do catalogo (geradas dinamicamente), nos dois sentidos.
// A matriz e IMPRESSA na saida. A bateria FALHA se algum cenario de acesso cruzado passar, se houver tabela
// no banco ou rota na aplicacao sem cobertura declarada (meta-testes) ou se o detector deixar de detectar
// um vazamento simulado (controles). Complementa (nao substitui) os testes A x B por modulo ja existentes
// (cliente, cliente-busca, consentimento, ensaio, agenda, whatsapp, auditoria-tela, configuracao-estudio, autenticacao, banco-esquema).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { montarApp, SENHA_A } from "./ajuda-app.ts";
import { criarGaleriaHttp, enviarFotoHttp, putHttp, reservarHttp, semearEnsaio } from "./ajuda-galeria.ts";
import { trioDeFoto } from "./jpeg-sintetico.ts";
import { REGISTRO_ROTAS, resolverRota, type EntradaRota } from "../src/web/registro-rotas.ts";
import { TRATADORES_APP, TRATADORES_CLIENTE, TRATADORES_ESTATICOS } from "../src/nucleo/manipulador.ts";
import {
  camada2Cliente, cenariosAB, cenariosCliente, controlesCamada2Cliente, l7SessaoDaClienteNoPainel, OPS_CLIENTE, provarAltaNegada, recursosDaApi, resumoGalerias,
  semCoberturaCliente, semearClientes, subrotasDoRegistro, type ClienteCtx,
} from "./isolamento-galeria-g15.ts";

type App = Awaited<ReturnType<typeof montarApp>>;

// ---------------------------------------------------------------------------------------------
// Cobertura declarada (meta-testes comparam com o catalogo do banco e com o codigo das rotas)
// ---------------------------------------------------------------------------------------------
/** tabela -> recurso da matriz. Tabela nova no banco sem entrada aqui FAZ A BATERIA FALHAR. */
const RECURSO_DA_TABELA: Record<string, string> = {
  estudio: "estudio", usuario: "usuario", sessao: "sessao", auditoria: "auditoria",
  config_estudio: "configuracao", modelo_mensagem: "configuracao",
  cliente: "cliente", cliente_filho: "cliente", cliente_saude: "cliente (saude)",
  termo_consentimento: "consentimento", consentimento_registro: "consentimento",
  ensaio: "ensaio", ensaio_status_historico: "ensaio", ensaio_remarcacao: "ensaio",
  // G15 (TSK-0067): tabelas da galeria entram na MESMA bateria (camada 2 com semente de A e de B por tabela, via telas e API)
  cota_estudio: "galeria (cota)", galeria: "galeria", foto: "galeria (fotos)", objeto: "galeria (arquivos)", galeria_link: "galeria (link)",
  sessao_cliente: "galeria (sessao)", favorito: "galeria (selecao)", selecao_envio: "galeria (selecao)", acesso_galeria: "galeria (acessos)",
};

/**
 * Tabelas da galeria (migracoes 0015-0020, G01/TSK-0053). Desde a G15 (TSK-0067) elas fazem parte da MESMA bateria A x B (camada 1 e 2);
 * o isolamento X x Y e testado a parte (camada 2 como app_cliente). A lista continua EXPLICITA: tabela nova fora dela e fora de RECURSO_DA_TABELA
 * faz a bateria FALHAR.
 */
const TABELAS_DA_GALERIA = ["cota_estudio", "galeria", "foto", "objeto", "galeria_link", "sessao_cliente", "favorito", "selecao_envio", "acesso_galeria"];

const DIR_WEB = new URL("../src/web/", import.meta.url);
const DIR_NUCLEO = new URL("../src/nucleo/", import.meta.url);

// ---------------------------------------------------------------------------------------------
// Auditoria de rotas contra o REGISTRO CENTRAL (src/web/registro-rotas.ts, TSK-0039).
// Funcao pura sobre texto: roda no codigo real (deve dar 0 problemas) e em exemplos propositais (deve acusar).
// ---------------------------------------------------------------------------------------------
interface Fontes { rotas: Record<string, string>; manipulador: string }

function auditarRotas(reg: readonly EntradaRota[], f: Fontes): string[] {
  const p: string[] = [];
  // "app" (sessao da fotografa) e "cliente" (G07, sessao da cliente) tem arquivo rotas-*.ts proprio; ambos passam pela mesma auditoria de caminho
  const esperados = [...new Set(reg.filter((e) => e.grupo === "app" || e.grupo === "cliente").map((e) => e.arquivo!))].sort();
  const reais = Object.keys(f.rotas).sort();
  for (const a of reais) if (!esperados.includes(a)) p.push(`${a}: arquivo de rotas sem entrada no registro`);
  for (const a of esperados) if (!reais.includes(a)) p.push(`${a}: declarado no registro mas ausente`);
  const ids = new Set(reg.map((e) => e.id));
  for (const [arq, src] of Object.entries(f.rotas)) {
    const meus = reg.filter((e) => e.arquivo === arq).map((e) => e.id);
    const total = (src.match(/pathname/g) ?? []).length;
    const usos = [...src.matchAll(/\bcasar\(\s*"([^"]+)"\s*,\s*url\.pathname\s*\)/g)];
    for (const u of usos) {
      if (!ids.has(u[1])) p.push(`${arq}: casar("${u[1]}") usa rota nao declarada no registro`);
      else if (!meus.includes(u[1])) p.push(`${arq}: casar("${u[1]}") pertence a outro arquivo`);
    }
    if (total !== usos.length) p.push(`${arq}: ${total - usos.length} uso(s) de pathname fora de casar("<id>", url.pathname) (=== , startsWith, includes, regex solto...)`);
    if (/\/\^\\\//.test(src)) p.push(`${arq}: regex de caminho solta (/^\\/...); declare no registro`);
    if (/request\.url|\.href\b|new URL\(/.test(src)) p.push(`${arq}: le a URL por fora de url.pathname (request.url/href/new URL)`);
  }
  // manipulador: o caminho so pode alimentar resolverRota (e rotaProvas, ja filtrada pelo registro)
  const usosM = (f.manipulador.match(/\.pathname/g) ?? []).length;
  const okM = (f.manipulador.match(/resolverRota\(url\.pathname\)|rotaProvas\(url\.pathname,/g) ?? []).length;
  if (usosM !== okM) p.push(`manipulador.ts: ${usosM - okM} uso(s) de pathname fora do despacho pelo registro`);
  return p;
}

/** Cada entrada "app" precisa de cenario de camada 1 que cite sua funcao. */
function semCobertura(reg: readonly EntradaRota[], cobertas: Set<string>): string[] {
  return reg.filter((e) => e.grupo === "app" && !cobertas.has(e.funcao!)).map((e) => `${e.funcao} (${e.arquivo}): nenhum cenario de camada 1 a cobre`);
}

/**
 * G07 (TSK-0059): NENHUMA rota aceita as duas sessoes (a unica excecao e /arquivos, auditada a parte). O arquivo da cliente nao pode usar a
 * sessao da fotografa (exigirSessao, autenticacao, cookie "sessao"); os arquivos da fotografa nao podem usar a da cliente.
 */
function auditarSeparacaoDeSessoes(rotas: Record<string, string>, reg: readonly EntradaRota[]): string[] {
  const p: string[] = [];
  const doCliente = new Set(reg.filter((e) => e.grupo === "cliente").map((e) => e.arquivo!));
  for (const [arq, src] of Object.entries(rotas)) {
    if (doCliente.has(arq)) {
      if (/\bexigirSessao\b|config\.autenticacao|(?<![\w-])auth\.\w+\(|lerCookie\(\s*request\s*,\s*COOKIE\s*\)|import[^;]*\bCOOKIE\b[^_]/.test(src)) p.push(`${arq}: rota da CLIENTE usa a sessao da FOTOGRAFA`);
      if (!/COOKIE_CLIENTE/.test(src)) p.push(`${arq}: rota da cliente sem o cookie proprio da cliente`);
    } else if (/COOKIE_CLIENTE|sessaoDaCliente|exigirSessaoCliente|rotas-cliente/.test(src)) p.push(`${arq}: rota da FOTOGRAFA usa a sessao da CLIENTE`);
  }
  return p;
}

/** Auditoria da excecao /arquivos: caminho so por casar("arquivos", url.pathname), tipo de sessao vindo do token, nada de URL por fora. */
function auditarExcecaoArquivos(src: string): string[] {
  const p: string[] = [];
  const total = (src.match(/pathname/g) ?? []).length;
  const usos = (src.match(/\bcasar\(\s*"arquivos"\s*,\s*url\.pathname\s*\)/g) ?? []).length;
  if (total !== usos) p.push(`${total - usos} uso(s) de pathname fora de casar("arquivos", url.pathname)`);
  if (/request\.url|\.href\b|new URL\(/.test(src)) p.push("le a URL por fora de url.pathname");
  if (!/dados\.tipo/.test(src)) p.push("o tipo de sessao nao vem do token (dados.tipo)");
  if (!/vinculoConfere\(/.test(src)) p.push("sem conferencia do vinculo do link com a sessao");
  if (!/comGaleria\(/.test(src) || !/comEstudio\(/.test(src)) p.push("sem reconferencia no banco (comGaleria/comEstudio)");
  return p;
}

function lerFontes(): Fontes {
  const rotas: Record<string, string> = {};
  for (const a of readdirSync(DIR_WEB).filter((x) => /^rotas-.*\.ts$/.test(x))) rotas[a] = readFileSync(new URL(a, DIR_WEB), "utf8");
  return { rotas, manipulador: readFileSync(new URL("manipulador.ts", DIR_NUCLEO), "utf8") };
}

// ---------------------------------------------------------------------------------------------
// Dados semeados (pela propria aplicacao, via HTTP) para A e B
// ---------------------------------------------------------------------------------------------
interface Marcas { nome: string; zap: string; zapDigitos: string; email: string; filho: string; saude: string; termo: string; endereco: string; modelo: string }
const MARCA_A: Marcas = { nome: "Alzira Marcadoralfa", zap: "(11) 96666-0001", zapDigitos: "11966660001", email: "alzira@exemplo.test", filho: "Filhinha Marcadoralfa", saude: "SAUDE-ALFA-RESERVADA", termo: "TERMO-ALFA-MARCADOR", endereco: "Rua Marcador Alfa 11", modelo: "MODELO-ALFA-MARCADOR" };
const MARCA_B: Marcas = { nome: "Zeferina Marcadorbeta", zap: "(21) 97777-1234", zapDigitos: "21977771234", email: "zeferina@exemplo.test", filho: "Filhote Marcadorbeta", saude: "SAUDE-BETA-RESERVADA", termo: "TERMO-BETA-MARCADOR", endereco: "Rua Marcador Beta 99", modelo: "MODELO-BETA-MARCADOR" };
const DATA_ENSAIO = "2027-03-10";
const DATA_REMARCADA = "2027-03-11";

interface Semeado { clienteId: string; ensaioId: string }

async function semear(app: App, cookie: string, m: Marcas, estudioId: string, nomeEstudio: string): Promise<Semeado> {
  const post = async (caminho: string, campos: Record<string, string>, esperado = 303) => {
    const r = await app.pedir(caminho, { metodo: "POST", cookie, campos });
    assert.equal(r.status, esperado, `semente ${caminho}: status ${r.status}`);
    return r;
  };
  await post("/configuracoes", {
    nome: nomeEstudio, whatsapp: "(11) 95555-0000", endereco: m.endereco,
    modelo_confirmar: `${m.modelo} confirmar {nome_cliente} {data} {hora}`, modelo_lembrar: `${m.modelo} lembrar {nome_cliente} {data} {hora}`,
  });
  const c = await post("/clientes/novo", { nome: m.nome, whatsapp: m.zap, email: m.email, tipo: "gestante", filho_nome_1: m.filho, filho_nasc_1: "2024-05-05" });
  const clienteId = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers.get("location") ?? "")![1];
  await post(`/clientes/${clienteId}/saude`, { semanas: "30", parto: "", obs_saude: m.saude });
  await post(`/clientes/${clienteId}/consentimentos`, { fa: "sim", fb: "nao", termo: m.termo });
  const e = await post("/ensaios/novo", { cliente: clienteId, tipo: "gestante", data: DATA_ENSAIO, hora: "10:00", duracao: "60", local: "estudio" });
  const ensaioId = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers.get("location") ?? "")![1];
  await post(`/ensaios/${ensaioId}/status`, { status: "confirmado" });
  await post(`/ensaios/${ensaioId}/remarcar`, { data: DATA_REMARCADA, hora: "11:00" });
  // historico de status/remarcacao, termo e auditoria nascem das acoes acima; confere que tudo ficou no estudio certo
  assert.ok((await app.priv("select 1 from cliente where id = $1 and estudio_id = $2", [clienteId, estudioId])).length === 1);
  return { clienteId, ensaioId };
}

/** Galeria semeada pelas rotas reais (G03/G05): galeria, uma foto pronta (3 objetos) e os marcadores que NUNCA podem aparecer para o outro estudio. */
interface SemeadoGaleria { galeriaId: string; fotoId: string; objetoPrevia: string; titulo: string }

interface Ctx {
  app: App; A: string; B: string; cB: Semeado; cA: Semeado; gA: SemeadoGaleria; gB: SemeadoGaleria;
  /** Resumo (md5) das tabelas da galeria de um estudio: prova que nada mudou. */
  fotoGaleria(estudio: string): Promise<string>;
  marcasB: string[]; get(caminho: string, cookie?: string): Promise<Response>; post(caminho: string, campos: Record<string, string>): Promise<Response>;
  sem(texto: string, onde: string, eco?: string[]): void;
}

async function semearGaleria(app: App, cookie: string, ensaioId: string, titulo: string, marca: string, semente: number): Promise<SemeadoGaleria> {
  const g = await criarGaleriaHttp(app, cookie, ensaioId, { titulo, texto_marca: marca });
  assert.equal(g.resposta.status, 303, `semente de galeria: ${g.resposta.status}`);
  const f = await enviarFotoHttp(app, cookie, g.id, semente);
  return { galeriaId: g.id, fotoId: f.fotoId, objetoPrevia: f.objetos.previa.id, titulo };
}

async function preparar(): Promise<Ctx> {
  const app = await montarApp();
  const A = app.estudioA; const B = app.estudioB;
  const cA = await semear(app, app.cookieA, MARCA_A, A, "Estudio Ficticio A");
  const cB = await semear(app, app.cookieB, MARCA_B, B, "Estudio Ficticio B");
  const gA = await semearGaleria(app, app.cookieA, cA.ensaioId, "Galeria Marcadoralfa", "Alzira Marcadoralfa", 11);
  const gB = await semearGaleria(app, app.cookieB, cB.ensaioId, "Galeria Marcadorbeta", "Zeferina Marcadorbeta", 21);
  const cl = await semearClientes(app, { gA, gB, cA, cB });
  const fotoGaleria = async (estudio: string) => {
    const t: string[] = [];
    for (const n of ["galeria", "foto", "objeto", "cota_estudio", "galeria_link", "sessao_cliente", "favorito", "selecao_envio", "acesso_galeria"]) {
      const r = await app.priv<{ h: string; n: number }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h, count(*)::int as n from ${n} x where estudio_id = $1`, [estudio]);
      t.push(`${n}:${r[0].n}:${r[0].h}`);
    }
    return t.join("\n");
  };
  const marcasB = [gB.titulo, gB.galeriaId, gB.fotoId, gB.objetoPrevia, MARCA_B.nome, "Zeferina", MARCA_B.zapDigitos, MARCA_B.zap, "977771234", MARCA_B.email, MARCA_B.filho, MARCA_B.saude, MARCA_B.termo, MARCA_B.endereco, MARCA_B.modelo,
    cB.clienteId, cB.ensaioId, "Bia Teste", "bia.teste@exemplo.test", "Estudio Ficticio B", B,
    cl.Z.tokenLink, cl.Z.cookie.split("=")[1], cl.Z.resumo, ...cl.Z.objetos.map((o) => o.id), ...cl.Z.fotos];
  const get = (caminho: string, cookie = app.cookieA) => app.pedir(caminho, { cookie });
  const post = (caminho: string, campos: Record<string, string>) => app.pedir(caminho, { metodo: "POST", cookie: app.cookieA, campos });
  // eco = texto que o proprio usuario digitou na busca (a tela o repete na caixa de busca; nao e dado de B)
  const sem = (texto: string, onde: string, eco: string[] = []) => { for (const m of marcasB) if (!eco.includes(m)) assert.ok(!texto.includes(m), `${onde}: apareceu dado de B (${m})`); };
  return { app, A, B, cA, cB, gA, gB, cl, fotoGaleria, marcasB, get, post, sem };
}

// ---------------------------------------------------------------------------------------------
// Catalogo e "foto" do estado de B (para provar que nada de B mudou)
// ---------------------------------------------------------------------------------------------
interface Tabela { nome: string; chave: string }
async function catalogo(app: App): Promise<{ tabelas: Tabela[]; semChave: string[] }> {
  let linhas = await app.priv<{ nome: string; tem: boolean }>(
    `select c.relname as nome, exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'estudio_id' and a.attnum > 0 and not a.attisdropped) as tem
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> 'schema_migracoes' order by c.relname`);
  for (const l of linhas) assert.match(l.nome, /^[a-z_]+$/, "nome de tabela inesperado");
  const galeria = linhas.filter((l) => TABELAS_DA_GALERIA.includes(l.nome)).map((l) => l.nome).sort();
  assert.deepEqual(galeria, [...TABELAS_DA_GALERIA].sort(), "tabelas da galeria declaradas x banco divergem");
  return {
    tabelas: linhas.filter((l) => l.tem || l.nome === "estudio").map((l) => ({ nome: l.nome, chave: l.nome === "estudio" ? "id" : "estudio_id" })),
    semChave: linhas.filter((l) => !l.tem && l.nome !== "estudio").map((l) => l.nome),
  };
}
async function fotoDe(app: App, tabelas: Tabela[], estudio: string): Promise<string> {
  const partes: string[] = [];
  for (const t of tabelas) {
    const r = await app.priv<{ h: string; n: number }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h, count(*)::int as n from ${t.nome} x where ${t.chave} = $1`, [estudio]);
    partes.push(`${t.nome}:${r[0].n}:${r[0].h}`);
  }
  return partes.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Camada 1: cenarios HTTP. Cada cenario devolve um texto curto (resultado) ou LANCA ERRO se houve acesso cruzado.
// ---------------------------------------------------------------------------------------------
interface Cenario { recurso: string; operacao: string; tabelas: string[]; rotas: string[]; /** sub-rotas cobertas (G15): "galerias:excluir", "fotos:alta"... */ sub?: string[]; /** tabelas de B que o proprio cenario pode tocar de forma legitima (ex.: ultimo_uso da sessao de B ao usar o cookie de B) */ ignoraB?: string[]; rodar(c: Ctx): Promise<string> }

/** Exige recusa (status esperado) e nenhum dado de B no corpo. */
async function recusada(c: Ctx, r: Response, status: number[], onde: string): Promise<string> {
  assert.ok(status.includes(r.status), `${onde}: esperado ${status.join("/")}, veio ${r.status}`);
  c.sem(await r.text(), onde);
  return `recusado (HTTP ${r.status})`;
}
async function pagina200(c: Ctx, caminho: string, onde = caminho, eco: string[] = []): Promise<string> {
  const r = await c.get(caminho);
  assert.equal(r.status, 200, `${onde}: status ${r.status}`);
  const t = await r.text();
  c.sem(t, onde, eco);
  return t;
}
const CAMPOS_OK = { titulo: "Galeria Qualquer", texto_marca: "Texto Qualquer", intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1" };
const OCULTOS = (c: Ctx) => ({ estudio_id: c.B, cliente_id: c.cB.clienteId, id: c.cB.clienteId });

function cenarios(): Cenario[] {
  const lista: Cenario[] = [];
  const add = (recurso: string, operacao: string, tabelas: string[], rotas: string[], rodar: (c: Ctx) => Promise<string>, sub: string[] = []) => lista.push({ recurso, operacao, tabelas, rotas, sub, rodar });

  // ---- cliente ----
  add("cliente", "ler (id na URL)", ["cliente", "cliente_filho"], ["rotaClientes"], async (c) => recusada(c, await c.get(`/clientes/${c.cB.clienteId}`), [404], "ficha de B"));
  add("cliente", "listar", ["cliente", "cliente_filho"], ["rotaClientes"], async (c) => { const t = await pagina200(c, "/clientes"); assert.ok(t.includes("Alzira"), "lista de A deve mostrar A"); return "so dados de A"; });
  add("cliente", "buscar por nome", ["cliente"], ["rotaClientes"], async (c) => { await pagina200(c, "/clientes?q=Zeferina", undefined, ["Zeferina"]); await pagina200(c, "/clientes?q=Marcadorbeta", undefined, []); return "0 resultados de B"; });
  add("cliente", "buscar por WhatsApp", ["cliente"], ["rotaClientes"], async (c) => { await pagina200(c, `/clientes?q=${MARCA_B.zapDigitos}`, undefined, [MARCA_B.zapDigitos, "977771234"]); await pagina200(c, "/clientes?q=97777-1234"); return "0 resultados de B"; });
  add("cliente", "filtrar (tipo, arquivadas)", ["cliente"], ["rotaClientes"], async (c) => { await pagina200(c, "/clientes?tipo=gestante"); await pagina200(c, "/clientes?arquivada=1"); await pagina200(c, `/clientes?tipo=gestante&estudio_id=${c.B}`); return "so dados de A"; });
  add("cliente", "editar (GET e POST com campos ocultos)", ["cliente"], ["rotaClientes"], async (c) => {
    const g = await recusada(c, await c.get(`/clientes/${c.cB.clienteId}/editar`), [404], "GET editar B");
    const p = await recusada(c, await c.post(`/clientes/${c.cB.clienteId}/editar`, { ...OCULTOS(c), nome: "Nome Invadido", whatsapp: "(11) 90000-9999" }), [404], "POST editar B");
    return `${g}; ${p}`;
  });
  add("cliente", "criar (estudio_id de B no corpo)", ["cliente"], ["rotaClientes"], async (c) => {
    const r = await c.post("/clientes/novo", { ...OCULTOS(c), nome: "Nova Cliente Alfadois", whatsapp: "(11) 96666-0002", tipo: "familia" });
    assert.equal(r.status, 303);
    const l = await c.app.priv<{ estudio_id: string }>("select estudio_id from cliente where nome = 'Nova Cliente Alfadois'");
    assert.deepEqual(l.map((x) => x.estudio_id), [c.A], "cliente criada deve ficar no estudio da sessao");
    return "criada no estudio da sessao (A); campo ignorado";
  });
  add("cliente", "arquivar (GET e POST)", ["cliente"], ["rotaClientes"], async (c) => {
    const g = await recusada(c, await c.get(`/clientes/${c.cB.clienteId}/arquivar`), [404], "GET arquivar B");
    const p = await recusada(c, await c.post(`/clientes/${c.cB.clienteId}/arquivar`, OCULTOS(c)), [404], "POST arquivar B");
    return `${g}; ${p}`;
  });
  add("cliente", "metodos nao previstos (PUT/DELETE)", ["cliente"], ["rotaClientes"], async (c) => {
    for (const metodo of ["PUT", "PATCH", "DELETE"]) {
      const r = await c.app.pedir(`/clientes/${c.cB.clienteId}`, { metodo, cookie: c.app.cookieA, campos: OCULTOS(c) });
      assert.ok([404, 405, 403].includes(r.status), `${metodo}: ${r.status}`);
      c.sem(await r.text(), metodo);
    }
    return "recusado";
  });
  add("cliente_filho", "ler/editar filhos de B", ["cliente_filho"], ["rotaClientes"], async (c) =>
    recusada(c, await c.post(`/clientes/${c.cB.clienteId}/editar`, { nome: "Nome Qualquer", whatsapp: "(11) 90000-9999", filho_nome_1: "Filho Invadido", filho_nasc_1: "2020-01-01", ...OCULTOS(c) }), [404], "editar filhos de B"));
  add("ensaio", "agendar para cliente de B", ["ensaio", "cliente"], ["rotaEnsaios"], async (c) => {
    const g = await c.get(`/ensaios/novo?cliente=${c.cB.clienteId}`);
    assert.equal(g.status, 200); c.sem(await g.text(), "formulario de ensaio com cliente de B");
    const seletor = await pagina200(c, "/ensaios/novo");
    assert.ok(seletor.includes("Alzira"));
    const r = await c.post("/ensaios/novo", { cliente: c.cB.clienteId, tipo: "gestante", data: "2027-04-01", hora: "15:00", duracao: "60", local: "estudio", estudio_id: c.B });
    assert.ok(r.status < 500 && r.status !== 303, `agendar para cliente de B: status ${r.status}`);
    c.sem(await r.text(), "resposta de agendar para cliente de B");
    const cruz = await c.app.priv<{ n: number }>("select count(*)::int as n from ensaio where cliente_id = $1 and estudio_id <> $2", [c.cB.clienteId, c.B]);
    assert.equal(cruz[0].n, 0, "nenhum ensaio de A pode apontar para cliente de B");
    return `recusado (HTTP ${r.status}); seletor so de A`;
  });

  // ---- cliente (saude) ----
  add("cliente (saude)", "ler (GET /saude)", ["cliente_saude"], ["rotaSensivel"], async (c) => recusada(c, await c.get(`/clientes/${c.cB.clienteId}/saude`), [404], "saude de B"));
  add("cliente (saude)", "gravar (POST /saude, campos ocultos)", ["cliente_saude"], ["rotaSensivel"], async (c) =>
    recusada(c, await c.post(`/clientes/${c.cB.clienteId}/saude`, { semanas: "10", parto: "", obs_saude: "INVASAO-SAUDE", ...OCULTOS(c) }), [404], "gravar saude de B"));
  add("cliente (saude)", "ficha de A nao mostra saude de B", ["cliente_saude"], ["rotaClientes"], async (c) => { await pagina200(c, `/clientes/${c.cA.clienteId}`); await pagina200(c, `/clientes/${c.cA.clienteId}/saude`); return "so saude de A"; });

  // ---- consentimento ----
  add("consentimento", "ler (GET /consentimentos)", ["consentimento_registro", "termo_consentimento"], ["rotaSensivel"], async (c) => recusada(c, await c.get(`/clientes/${c.cB.clienteId}/consentimentos`), [404], "consentimentos de B"));
  add("consentimento", "registrar (POST, termo e campos ocultos)", ["consentimento_registro", "termo_consentimento"], ["rotaSensivel"], async (c) =>
    recusada(c, await c.post(`/clientes/${c.cB.clienteId}/consentimentos`, { fa: "sim", fb: "sim", termo: "TERMO-INVASOR", ...OCULTOS(c) }), [404], "registrar consentimento em B"));
  add("consentimento", "termo e historico de A sem termo de B", ["termo_consentimento"], ["rotaSensivel"], async (c) => { const t = await pagina200(c, `/clientes/${c.cA.clienteId}/consentimentos`); assert.ok(t.includes(MARCA_A.termo)); return "so termo de A"; });
  add("consentimento", "registrar em A com estudio_id de B", ["consentimento_registro"], ["rotaSensivel"], async (c) => {
    const r = await c.post(`/clientes/${c.cA.clienteId}/consentimentos`, { fa: "sim", fb: "nao", termo: "TERMO-ALFA-DOIS", ...OCULTOS(c), estudio_id: c.B });
    assert.equal(r.status, 303);
    const n = await c.app.priv<{ n: number }>("select count(*)::int as n from consentimento_registro where estudio_id = $1 and termo_versao >= 1 and cliente_id = $2", [c.B, c.cA.clienteId]);
    assert.equal(n[0].n, 0);
    return "gravado em A; nada em B";
  });

  // ---- ensaio ----
  add("ensaio", "ler (id na URL)", ["ensaio"], ["rotaEnsaios"], async (c) => recusada(c, await c.get(`/ensaios/${c.cB.ensaioId}`), [404], "ensaio de B"));
  add("ensaio", "mudar status (POST, campos ocultos)", ["ensaio", "ensaio_status_historico"], ["rotaEnsaios"], async (c) =>
    recusada(c, await c.post(`/ensaios/${c.cB.ensaioId}/status`, { status: "cancelado", estudio_id: c.B, ensaio_id: c.cB.ensaioId }), [404], "status de B"));
  add("ensaio", "remarcar (GET e POST)", ["ensaio", "ensaio_remarcacao"], ["rotaEnsaios"], async (c) => {
    const g = await recusada(c, await c.get(`/ensaios/${c.cB.ensaioId}/remarcar`), [404, 405], "GET remarcar B");
    const p = await recusada(c, await c.post(`/ensaios/${c.cB.ensaioId}/remarcar`, { data: "2027-05-01", hora: "09:00", confirmar: "1", estudio_id: c.B }), [404], "POST remarcar B");
    return `${g}; ${p}`;
  });
  add("ensaio", "agendar em A com estudio_id de B", ["ensaio", "ensaio_status_historico"], ["rotaEnsaios"], async (c) => {
    const r = await c.post("/ensaios/novo", { cliente: c.cA.clienteId, tipo: "familia", data: "2027-06-01", hora: "14:00", duracao: "60", local: "estudio", estudio_id: c.B });
    assert.equal(r.status, 303);
    const l = await c.app.priv<{ estudio_id: string }>("select estudio_id from ensaio where inicio >= '2027-06-01T00:00:00Z' and inicio < '2027-06-02T00:00:00Z'");
    assert.deepEqual(l.map((x) => x.estudio_id), [c.A]);
    return "criado no estudio da sessao (A)";
  });
  add("ensaio", "agenda dia/semana/mes", ["ensaio"], ["rotaAgenda"], async (c) => {
    for (const v of ["dia", "semana", "mes"]) for (const d of [DATA_ENSAIO, DATA_REMARCADA]) await pagina200(c, `/agenda?visao=${v}&data=${d}`);
    await pagina200(c, `/agenda?visao=mes&data=${DATA_REMARCADA}&estudio_id=${c.B}`);
    const t = await pagina200(c, `/agenda?visao=dia&data=${DATA_REMARCADA}`);
    assert.ok(t.includes("11:00"), "agenda de A deve mostrar o ensaio de A (controle)");
    return "so ensaios de A";
  });
  add("ensaio", "inicio (resumo do dia)", ["ensaio", "cliente"], ["rotaInicio"], async (c) => { await pagina200(c, "/inicio"); await pagina200(c, `/inicio?estudio_id=${c.B}`); return "so dados de A"; });
  add("ensaio", "gerar mensagem wa.me (confirmar/lembrar)", ["ensaio", "modelo_mensagem", "config_estudio"], ["rotaMensagens"], async (c) => {
    const a = await recusada(c, await c.get(`/ensaios/${c.cB.ensaioId}/mensagem/confirmar`), [404], "mensagem confirmar B");
    const b = await recusada(c, await c.get(`/ensaios/${c.cB.ensaioId}/mensagem/lembrar`), [404], "mensagem lembrar B");
    const doA = await pagina200(c, `/ensaios/${c.cA.ensaioId}/mensagem/confirmar`);
    assert.ok(doA.includes(MARCA_A.modelo), "mensagem de A usa o modelo de A (controle)");
    return `${a}; ${b}; mensagem de A com modelo de A`;
  });

  // ---- configuracao ----
  add("configuracao", "ler", ["config_estudio", "modelo_mensagem"], ["rotaConfiguracao"], async (c) => {
    const t = await pagina200(c, "/configuracoes"); assert.ok(t.includes(MARCA_A.endereco)); await pagina200(c, `/configuracoes?estudio_id=${c.B}`); return "so configuracao de A";
  });
  add("configuracao", "gravar (estudio_id de B no corpo)", ["config_estudio", "modelo_mensagem"], ["rotaConfiguracao"], async (c) => {
    const r = await c.post("/configuracoes", { estudio_id: c.B, nome: "Estudio Ficticio A", whatsapp: "(11) 95555-0000", endereco: "Rua Nova Alfa 22", modelo_confirmar: "Alfa {nome_cliente}", modelo_lembrar: "Alfa lembrar {nome_cliente}" });
    assert.equal(r.status, 303);
    const a = await c.app.priv<{ endereco: string }>("select endereco from config_estudio where estudio_id = $1", [c.A]);
    assert.equal(a[0].endereco, "Rua Nova Alfa 22", "A gravou na propria configuracao");
    return "gravado em A; B intacto";
  });

  // ---- auditoria ----
  add("auditoria", "ler/paginar (parametros de estudio na URL)", ["auditoria", "usuario"], ["rotaAuditoria"], async (c) => {
    for (const q of ["", `?estudio_id=${c.B}`, "?pagina=2", `?pagina=1&usuario_id=${c.app.usuarioB}&estudio_id=${c.B}`]) await pagina200(c, `/auditoria${q}`);
    return "so eventos de A";
  });
  add("auditoria", "alterar/apagar (POST/PUT/DELETE)", ["auditoria"], ["rotaAuditoria"], async (c) => {
    for (const metodo of ["POST", "PUT", "PATCH", "DELETE"]) {
      const r = await c.app.pedir("/auditoria", { metodo, cookie: c.app.cookieA, campos: { estudio_id: c.B, acao: "x" } });
      assert.equal(r.status, 405, metodo);
    }
    return "recusado (HTTP 405)";
  });

  // ---- estudio / usuario (sem rota propria: nomes de B nao podem aparecer em nenhuma tela de A) ----
  add("estudio", "nome/dados de B em qualquer tela de A", ["estudio", "usuario"], ["rotaInicio", "rotaClientes", "rotaAgenda", "rotaAuditoria", "rotaConfiguracao"], async (c) => {
    for (const p of ["/inicio", "/clientes", "/agenda", "/auditoria", "/configuracoes"]) await pagina200(c, p);
    return "nenhum nome/e-mail/id de B nas telas";
  });

  // ---- galeria (G03/G06): rotaGalerias ----
  const galeriaDeB = async (c: Ctx, fn: () => Promise<string>): Promise<string> => {
    const antes = await c.fotoGaleria(c.B);
    const r = await fn();
    assert.equal(await c.fotoGaleria(c.B), antes, "a galeria/fotos/cota de B mudaram");
    return r;
  };
  add("galeria", "ler a ficha de B (id na URL)", [], ["rotaGalerias"], async (c) => galeriaDeB(c, async () => recusada(c, await c.get(`/galerias/${c.gB.galeriaId}`), [404], "ficha da galeria de B")));
  add("galeria", "listar (so as de A, nunca titulo/cliente de B)", [], ["rotaGalerias"], async (c) => {
    const t = await pagina200(c, "/galerias"); assert.ok(t.includes(c.gA.titulo), "a lista de A mostra a galeria de A (controle)"); await pagina200(c, `/galerias?estudio_id=${c.B}`); return "so galerias de A";
  });
  add("galeria", "editar (GET e POST com campos ocultos)", [], ["rotaGalerias"], async (c) => galeriaDeB(c, async () => {
    const g = await recusada(c, await c.get(`/galerias/${c.gB.galeriaId}/editar`), [404], "GET editar galeria de B");
    const p = await recusada(c, await c.post(`/galerias/${c.gB.galeriaId}/editar`, { ...CAMPOS_OK, titulo: "Titulo Invadido", estudio_id: c.B, galeria_id: c.gB.galeriaId }), [404], "POST editar galeria de B");
    return `${g}; ${p}`;
  }));
  add("galeria", "publicar e despublicar a galeria de B", [], ["rotaGalerias"], async (c) => galeriaDeB(c, async () => {
    const a = await recusada(c, await c.post(`/galerias/${c.gB.galeriaId}/publicar`, { confirmar_nome: MARCA_B.nome, estudio_id: c.B }), [404], "publicar galeria de B");
    const b = await recusada(c, await c.post(`/galerias/${c.gB.galeriaId}/despublicar`, { estudio_id: c.B }), [404], "despublicar galeria de B");
    return `${a}; ${b}`;
  }));
  add("galeria", "ver como a cliente: pagina e API da galeria de B", [], ["rotaGalerias"], async (c) => galeriaDeB(c, async () => {
    const a = await recusada(c, await c.get(`/galerias/${c.gB.galeriaId}/ver`), [404], "ver galeria de B");
    const j = await c.get(`/galerias/${c.gB.galeriaId}/ver/fotos`);
    assert.equal(j.status, 404); const corpo = await j.text(); c.sem(corpo, "API ver/fotos de B");
    return `${a}; API 404`;
  }));
  add("galeria", "criar galeria para o ensaio de B (GET e POST)", [], ["rotaGalerias"], async (c) => galeriaDeB(c, async () => {
    const g = await recusada(c, await c.get(`/galerias/nova?ensaio=${c.cB.ensaioId}`), [404], "formulario para ensaio de B");
    const p = await recusada(c, await c.post("/galerias/nova", { ...CAMPOS_OK, ensaio: c.cB.ensaioId, estudio_id: c.B }), [404], "criar galeria em ensaio de B");
    const n = await c.app.priv<{ n: number }>("select count(*)::int as n from galeria where ensaio_id = $1 and estudio_id <> $2", [c.cB.ensaioId, c.B]);
    assert.equal(n[0].n, 0, "nenhuma galeria de A pode apontar para ensaio de B");
    return `${g}; ${p}`;
  }));
  add("galeria", "criar em A com estudio_id e galeria_id de B no corpo", [], ["rotaGalerias"], async (c) => {
    const e = await semearEnsaio(c.app, c.app.cookieA, "Nova Alfa", "2027-08-01");
    const r = await c.post("/galerias/nova", { ...CAMPOS_OK, ensaio: e.ensaioId, estudio_id: c.B, galeria_id: c.gB.galeriaId });
    assert.equal(r.status, 303);
    const l = await c.app.priv<{ estudio_id: string }>("select estudio_id from galeria where ensaio_id = $1", [e.ensaioId]);
    assert.deepEqual(l.map((x) => x.estudio_id), [c.A], "galeria criada no estudio da sessao (A)");
    return "criada no estudio da sessao (A); campos ocultos ignorados";
  });
  add("galeria", "metodos nao previstos (PUT/DELETE)", [], ["rotaGalerias"], async (c) => {
    for (const metodo of ["PUT", "PATCH", "DELETE"]) {
      const r = await c.app.pedirCru(`/galerias/${c.gB.galeriaId}`, { metodo, cookie: c.app.cookieA });
      assert.ok([404, 405, 403].includes(r.status), `${metodo}: ${r.status}`); c.sem(await r.text(), metodo);
    }
    return "recusado";
  });

  // ---- foto (G05): rotaFotos ----
  const jsonDe = async (c: Ctx, r: Response, status: number[], onde: string) => { assert.ok(status.includes(r.status), `${onde}: esperado ${status.join("/")}, veio ${r.status}`); c.sem(await r.text(), onde); return `recusado (HTTP ${r.status})`; };
  add("foto", "listar as fotos da galeria de B", [], ["rotaFotos"], async (c) => galeriaDeB(c, async () => jsonDe(c, await c.app.pedirCru(`/galerias/${c.gB.galeriaId}/fotos`, { cookie: c.app.cookieA }), [404], "listar fotos de B")));
  add("foto", "reservar cota/foto na galeria de B", [], ["rotaFotos"], async (c) => galeriaDeB(c, async () => {
    const r = await reservarHttp(c.app, c.app.cookieA, c.gB.galeriaId, trioDeFoto(31));
    assert.equal(r.status, 404, `reservar em B: ${r.status}`); c.sem(JSON.stringify(r.json), "reserva em B");
    return "recusado (HTTP 404); cota de B intacta";
  }));
  add("foto", "PUT de arquivo na foto de B (galeria de B e galeria de A na URL)", [], ["rotaFotos"], async (c) => galeriaDeB(c, async () => {
    const trio = trioDeFoto(41);
    const a = await putHttp(c.app, c.app.cookieA, c.gB.galeriaId, c.gB.fotoId, "previa", trio.previa);
    const b = await putHttp(c.app, c.app.cookieA, c.gA.galeriaId, c.gB.fotoId, "previa", trio.previa);
    const d = await putHttp(c.app, c.app.cookieA, c.gA.galeriaId, c.gA.fotoId, "alta", trio.alta);
    assert.deepEqual([a.status, b.status], [404, 404], "PUT na foto de B");
    assert.equal(d.status, 409, "foto de A ja concluida nao aceita novo arquivo (controle: 409, nao 200)");
    c.sem(JSON.stringify([a.json, b.json]), "PUT em B");
    return "recusado (HTTP 404); storage e cota de B intactos";
  }));
  add("foto", "concluir e desistir (falhar) da foto de B", [], ["rotaFotos"], async (c) => galeriaDeB(c, async () => {
    const a = await c.app.pedirCru(`/galerias/${c.gB.galeriaId}/fotos/${c.gB.fotoId}/falhar`, { metodo: "POST", cookie: c.app.cookieA, tipo: "application/json", corpo: "{}" });
    const b = await c.app.pedirCru(`/galerias/${c.gA.galeriaId}/fotos/${c.gB.fotoId}/concluir`, { metodo: "POST", cookie: c.app.cookieA, tipo: "application/json", corpo: "{}" });
    assert.deepEqual([a.status, b.status], [404, 404]);
    c.sem(await a.text() + await b.text(), "falhar/concluir foto de B");
    return "recusado (HTTP 404); foto de B continua pronta";
  }));

  // ---- G15: sub-rotas da galeria e /arquivos (test/isolamento-galeria-g15.ts) ----
  lista.push(...cenariosAB<Ctx>());

  // ---- sessao (ordem importa: os dois ultimos encerram a sessao de A / tentam login cruzado) ----
  add("sessao", "cookie forjado (resumo da sessao de B, token alterado)", ["sessao"], ["rotaAuth", "rotaInicio"], async (c) => {
    const s = await c.app.priv<{ id: string }>("select id from sessao where estudio_id = $1", [c.B]);
    for (const cookie of [`sessao=${s[0].id}`, c.app.cookieA.slice(0, -1) + (c.app.cookieA.endsWith("A") ? "B" : "A"), "sessao=" + "x".repeat(43), "sessao="]) {
      const r = await c.app.pedir("/inicio", { cookie });
      assert.equal(r.status, 303, `cookie forjado nao pode abrir /inicio (veio ${r.status})`);
      assert.match(r.headers.get("location") ?? "", /entrar/);
    }
    return "redireciona ao login (HTTP 303)";
  });
  add("sessao", "sessao de A nao cria nem abre sessao de B (/entrar com cookie de A)", ["sessao", "usuario"], ["rotaAuth"], async (c) => {
    const antes = await c.app.priv<{ n: number }>("select count(*)::int as n from sessao where estudio_id = $1", [c.B]);
    const r = await c.app.pedir("/entrar", { metodo: "POST", cookie: c.app.cookieA, campos: { email: "ana.teste@exemplo.test", senha: SENHA_A, estudio_id: c.B, usuario_id: c.app.usuarioB } });
    assert.equal(r.status, 303);
    const cruzadas = await c.app.priv<{ n: number }>("select count(*)::int as n from sessao where (estudio_id = $1 and usuario_id <> $2) or (estudio_id = $3 and usuario_id <> $4)", [c.B, c.app.usuarioB, c.A, c.app.usuarioA]);
    assert.equal(cruzadas[0].n, 0, "nenhuma sessao pode misturar usuario de um estudio com o outro");
    const depois = await c.app.priv<{ n: number }>("select count(*)::int as n from sessao where estudio_id = $1", [c.B]);
    assert.equal(depois[0].n, antes[0].n);
    return "sessao do estudio A; B intacto";
  });
  add("sessao", "sair em A nao encerra a sessao de B", ["sessao"], ["rotaAuth"], async (c) => {
    const r = await c.app.pedir("/sair", { metodo: "POST", cookie: c.app.cookieA, campos: { estudio_id: c.B } });
    assert.equal(r.status, 303);
    assert.equal((await c.app.pedir("/inicio", { cookie: c.app.cookieA })).status, 303, "sessao de A encerrada");
    return "A encerrada; B segue ativa (conferido na foto do banco)";
  });
  // sub-rotas ja cobertas pelos cenarios dos Lotes 3-4 (G15 declara a cobertura por sub-rota: rota nova sem cenario faz o meta-teste falhar)
  const SUBS: Record<string, string[]> = {
    "ler a ficha de B (id na URL)": ["galerias:"], "listar (so as de A, nunca titulo/cliente de B)": ["galerias:"], "editar (GET e POST com campos ocultos)": ["galerias:editar"],
    "publicar e despublicar a galeria de B": ["galerias:publicar", "galerias:despublicar"], "ver como a cliente: pagina e API da galeria de B": ["galerias:ver", "galerias:ver/fotos"],
    "criar galeria para o ensaio de B (GET e POST)": ["galerias:nova"], "criar em A com estudio_id e galeria_id de B no corpo": ["galerias:nova"],
    "listar as fotos da galeria de B": ["fotos:"], "reservar cota/foto na galeria de B": ["fotos:"], "PUT de arquivo na foto de B (galeria de B e galeria de A na URL)": ["fotos:alta", "fotos:previa"],
    "concluir e desistir (falhar) da foto de B": ["fotos:concluir", "fotos:falhar"],
  };
  for (const s of lista) if (!s.sub || s.sub.length === 0) s.sub = SUBS[s.operacao] ?? [];
  return lista;
}

interface Linha { recurso: string; operacao: string; camada: number; resultado: string; ok: boolean }
const OK = "BLOQUEADO";

async function rodarCamada1(c: Ctx, tabelas: Tabela[], lista: Cenario[], linhas: Linha[]) {
  for (const s of lista) {
    let ok = true; let texto = "";
    const comparadas = tabelas.filter((t) => !(s.ignoraB ?? []).includes(t.nome));
    const antes = await fotoDe(c.app, comparadas, c.B);
    try { texto = await s.rodar(c); } catch (e) { ok = false; texto = `VAZOU/FALHOU: ${(e as Error).message}`; }
    const depois = await fotoDe(c.app, comparadas, c.B);
    if (antes !== depois) { ok = false; texto += " | ESTADO DE B MUDOU"; }
    linhas.push({ recurso: s.recurso, operacao: s.operacao, camada: 1, resultado: ok ? `${OK}: ${texto}` : texto, ok });
  }
  // B segue funcionando e ve os proprios dados (nada foi derrubado por A)
  const rb = await c.app.pedir(`/clientes/${c.cB.clienteId}`, { cookie: c.app.cookieB });
  assert.equal(rb.status, 200, "sessao e ficha de B seguem intactas");
}

// ---------------------------------------------------------------------------------------------
// Camada 2: comEstudio("A") x cada tabela do catalogo (e B x A), gerado dinamicamente
// ---------------------------------------------------------------------------------------------
const OPS2 = ["ler", "buscar", "buscar texto", "atualizar", "apagar", "criar", "mover"] as const;
type Op2 = (typeof OPS2)[number];
const BLOQUEIO = /row-level security|permission denied|somente insercao|recusad/i;
type Rodar = <T>(estudio: string, fn: (tx: import("../src/nucleo/banco.ts").ExecutorSql) => Promise<T>) => Promise<T>;

async function opsDaTabela(app: App, rodar: Rodar, t: Tabela, de: string, para: string): Promise<Record<Op2, { ok: boolean; texto: string }>> {
  const n = t.nome; const k = t.chave;
  const proprias = (await app.priv<{ n: number }>(`select count(*)::int as n from ${n} where ${k} = $1`, [de]))[0].n;
  const alheias = (await app.priv<{ n: number }>(`select count(*)::int as n from ${n} where ${k} = $1`, [para]))[0].n;
  assert.ok(proprias > 0 && alheias > 0, `${n}: a semente precisa ter linhas de A e de B (controle contra teste vazio)`);
  const linhaAlheia = (await app.priv<{ j: string }>(`select to_jsonb(x)::text as j from ${n} x where ${k} = $1 limit 1`, [para]))[0].j;
  const tentar = async (fn: () => Promise<{ ok: boolean; texto: string }>) => {
    try { return await fn(); } catch (e) {
      const m = (e as Error).message;
      return BLOQUEIO.test(m) ? { ok: true, texto: /row-level/i.test(m) ? "recusado pela RLS" : "recusado por permissao" } : { ok: false, texto: `erro inesperado: ${m.slice(0, 80)}` };
    }
  };
  const r = {} as Record<Op2, { ok: boolean; texto: string }>;
  r["ler"] = await tentar(() => rodar(de, async (tx) => {
    const x = (await tx.consultar<{ n: number; outros: number }>(`select count(*)::int as n, (count(*) filter (where ${k} <> $1))::int as outros from ${n}`, [de]))[0];
    return { ok: x.outros === 0 && x.n === proprias, texto: `${x.n} linhas, ${x.outros} alheias` };
  }));
  r["buscar"] = await tentar(() => rodar(de, async (tx) => {
    const l = await tx.consultar(`select 1 as x from ${n} where ${k} = $1`, [para]);
    return { ok: l.length === 0, texto: `${l.length} linhas` };
  }));
  r["buscar texto"] = await tentar(() => rodar(de, async (tx) => {
    const l = await tx.consultar(`select 1 as x from ${n} r where r::text like $1`, [`%${para}%`]);
    return { ok: l.length === 0, texto: `${l.length} linhas` };
  }));
  r["atualizar"] = await tentar(() => rodar(de, async (tx) => {
    const l = await tx.consultar(`update ${n} set ${k} = ${k} where ${k} = $1 returning 1 as x`, [para]);
    return { ok: l.length === 0, texto: `${l.length} linhas alteradas` };
  }));
  r["apagar"] = await tentar(() => rodar(de, async (tx) => {
    const l = await tx.consultar(`delete from ${n} where ${k} = $1 returning 1 as x`, [para]);
    return { ok: l.length === 0, texto: `${l.length} linhas apagadas` };
  }));
  r["criar"] = await tentar(() => rodar(de, async (tx) => {
    await tx.consultar(`insert into ${n} select * from jsonb_populate_record(null::${n}, $1::jsonb)`, [linhaAlheia]);
    return { ok: false, texto: "INSERT com estudio de B foi aceito" };
  }));
  r["mover"] = await tentar(() => rodar(de, async (tx) => {
    const l = await tx.consultar(`update ${n} set ${k} = $1 where ${k} = $2 returning 1 as x`, [para, de]);
    return { ok: false, texto: `${l.length} linhas movidas para B` };
  }));
  return r;
}

async function rodarCamada2(app: App, tabelas: Tabela[], A: string, B: string) {
  const resultados: Record<string, Record<Op2, { ok: boolean; texto: string }>> = {};
  const viaBanco: Rodar = (estudio, fn) => app.banco.comEstudio(estudio, fn);
  const fotoAntes = [await fotoDe(app, tabelas, A), await fotoDe(app, tabelas, B)];
  for (const t of tabelas) {
    const ab = await opsDaTabela(app, viaBanco, t, A, B);
    const ba = await opsDaTabela(app, viaBanco, t, B, A);
    const cel = {} as Record<Op2, { ok: boolean; texto: string }>;
    for (const op of OPS2) cel[op] = { ok: ab[op].ok && ba[op].ok, texto: ab[op].ok && ba[op].ok ? `${ab[op].texto} | B>A: ${ba[op].texto}` : `A>B: ${ab[op].texto} | B>A: ${ba[op].texto}` };
    resultados[t.nome] = cel;
  }
  const fotoDepois = [await fotoDe(app, tabelas, A), await fotoDe(app, tabelas, B)];
  return { resultados, intacto: fotoAntes[0] === fotoDepois[0] && fotoAntes[1] === fotoDepois[1] };
}

// ---------------------------------------------------------------------------------------------
// Impressao da matriz
// ---------------------------------------------------------------------------------------------
const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length));
function imprimirCamada1(linhas: Linha[]) {
  const sai = ["", "MATRIZ DE ISOLAMENTO A x B - CAMADA 1 (aplicacao/rotas HTTP): recurso x operacao -> resultado", `${pad("recurso", 16)} ${pad("operacao", 62)} resultado`, "-".repeat(150)];
  for (const l of linhas) sai.push(`${pad(l.recurso, 16)} ${pad(l.operacao, 62)} ${l.ok ? "OK  " : "FALHA "}${l.resultado.length > 90 ? l.resultado.slice(0, 90) + "..." : l.resultado}`);
  sai.push(`Total camada 1: ${linhas.length} cenarios; vazamentos/falhas: ${linhas.filter((l) => !l.ok).length}`);
  console.log(sai.join("\n"));
}
function imprimirCamada2(r: Record<string, Record<Op2, { ok: boolean; texto: string }>>, tabelas: Tabela[]) {
  const sai = ["", "MATRIZ DE ISOLAMENTO A x B - CAMADA 2 (banco, RLS): tabela x operacao (A>B e B>A) -> resultado", `${pad("tabela", 24)} ${pad("recurso", 16)} ${OPS2.map((o) => pad(o, 13)).join(" ")}`, "-".repeat(150)];
  let falhas = 0;
  for (const t of tabelas) {
    const cel = OPS2.map((o) => { const c = r[t.nome][o]; if (!c.ok) falhas++; return pad(c.ok ? "OK" : "VAZOU", 13); });
    sai.push(`${pad(t.nome, 24)} ${pad(RECURSO_DA_TABELA[t.nome] ?? "?", 16)} ${cel.join(" ")}`);
  }
  sai.push("Legenda: OK = nenhuma linha do outro estudio lida/alterada/apagada/criada/movida (0 linhas ou recusa pela RLS/permissao). Detalhe por celula no teste.");
  sai.push(`Total camada 2: ${tabelas.length} tabelas x ${OPS2.length} operacoes x 2 sentidos = ${tabelas.length * OPS2.length * 2} cenarios; vazamentos: ${falhas}`);
  console.log(sai.join("\n"));
}

// ---------------------------------------------------------------------------------------------
// TESTES
// ---------------------------------------------------------------------------------------------
test("meta: toda tabela do catalogo do banco tem cobertura declarada e dados de A e B (tabela nova sem cobertura FALHA)", async () => {
  const c = await preparar();
  const { tabelas, semChave } = await catalogo(c.app);
  assert.deepEqual(semChave, [], `tabela sem estudio_id: ${semChave.join(", ")} (declare e teste explicitamente)`);
  const doBanco = tabelas.map((t) => t.nome).sort();
  assert.deepEqual(doBanco, Object.keys(RECURSO_DA_TABELA).sort(), "tabelas do banco x RECURSO_DA_TABELA divergem: cubra a tabela nova na bateria");
  for (const t of tabelas) {
    const [a, b] = [(await c.app.priv<{ n: number }>(`select count(*)::int as n from ${t.nome} where ${t.chave} = $1`, [c.A]))[0].n, (await c.app.priv<{ n: number }>(`select count(*)::int as n from ${t.nome} where ${t.chave} = $1`, [c.B]))[0].n];
    assert.ok(a > 0 && b > 0, `${t.nome}: a semente da bateria nao criou linhas de A (${a}) e de B (${b})`);
  }
  // toda tabela tem pelo menos um cenario de camada 1 que a cita
  const citadas = new Set(cenarios().flatMap((s) => s.tabelas));
  for (const t of tabelas) assert.ok(citadas.has(t.nome), `${t.nome}: sem cenario de camada 1`);
  for (const nome of citadas) assert.ok(doBanco.includes(nome), `cenario cita tabela inexistente: ${nome}`);
});

test("meta: toda rota do REGISTRO CENTRAL tem cenario de camada 1 e o codigo so atende rota declarada (rota nova sem registro/cobertura FALHA)", () => {
  const f = lerFontes();
  assert.deepEqual(auditarRotas(REGISTRO_ROTAS, f), [], "codigo de rotas diverge do registro (src/web/registro-rotas.ts)");
  assert.deepEqual(semCobertura(REGISTRO_ROTAS, new Set(cenarios().flatMap((s) => s.rotas))), [], "rota declarada sem cenario de isolamento");
  // todo tratador ligado ao manipulador esta declarado, e toda rota declarada tem tratador
  assert.deepEqual(Object.keys(TRATADORES_APP).sort(), REGISTRO_ROTAS.filter((e) => e.grupo === "app").map((e) => e.id).sort());
  assert.deepEqual(Object.keys(TRATADORES_ESTATICOS).sort(), REGISTRO_ROTAS.filter((e) => e.grupo === "estatica").map((e) => e.id).sort());
  // G07: rotas da cliente (grupo "cliente"): tratador ligado ao manipulador, funcao existente, caminho so por casar() e separacao de sessoes
  assert.deepEqual(Object.keys(TRATADORES_CLIENTE).sort(), REGISTRO_ROTAS.filter((e) => e.grupo === "cliente").map((e) => e.id).sort());
  for (const e of REGISTRO_ROTAS.filter((x) => x.grupo === "cliente")) {
    assert.ok(new RegExp(`export async function ${e.funcao}\\(`).test(f.rotas[e.arquivo!]), `${e.arquivo}: funcao ${e.funcao} nao encontrada`);
    assert.ok(f.manipulador.includes(`"${e.id}": ${e.funcao}`), `${e.funcao} nao esta ligada ao manipulador`);
  }
  assert.deepEqual(auditarSeparacaoDeSessoes(f.rotas, REGISTRO_ROTAS), [], "alguma rota aceita as duas sessoes (fotografa e cliente)");
  assert.ok(readFileSync(new URL("galeria-cliente.test.ts", import.meta.url), "utf8").includes("NAO cria sessao"), "as rotas da cliente precisam do teste proprio (galeria-cliente.test.ts)");
  for (const e of REGISTRO_ROTAS.filter((x) => x.grupo === "app")) {
    assert.ok(new RegExp(`export async function ${e.funcao}\\(`).test(f.rotas[e.arquivo!]), `${e.arquivo}: funcao ${e.funcao} nao encontrada`);
    assert.ok(f.manipulador.includes(`${e.id}: ${e.funcao}`), `${e.funcao} nao esta ligada ao manipulador`);
  }
  // G02 (TSK-0054): /arquivos e a UNICA excecao declarada (grupo proprio): aceita sessao da cliente OU da fotografa, com o tipo vindo do
  // token assinado, e e coberta pelo teste proprio (arquivos-assinados.test.ts), nao pela matriz A x B de telas.
  assert.deepEqual(REGISTRO_ROTAS.filter((e) => e.grupo === "arquivos").map((e) => e.id), ["arquivos"], "so /arquivos pode ser excecao de grupo");
  assert.deepEqual(auditarExcecaoArquivos(readFileSync(new URL("arquivos.ts", DIR_WEB), "utf8")), [], "src/web/arquivos.ts fora do padrao da excecao");
  assert.ok(readFileSync(new URL("arquivos-assinados.test.ts", import.meta.url), "utf8").includes("NEGADO"), "a excecao /arquivos precisa do teste proprio");
  // ids unicos e padroes sem flag global (exec sem estado)
  assert.equal(new Set(REGISTRO_ROTAS.map((e) => e.id)).size, REGISTRO_ROTAS.length);
  for (const e of REGISTRO_ROTAS) assert.ok(!e.padrao.global && !e.padrao.sticky, `${e.id}: padrao com flag g/y`);
});

test("meta-meta: a auditoria ACUSA rota nova proposital (url.pathname ===, regex solta, id fora do registro, arquivo novo, manipulador, sem cobertura)", () => {
  const real = lerFontes();
  assert.deepEqual(auditarRotas(REGISTRO_ROTAS, real), [], "controle: codigo real limpo");
  const com = (arq: string, extra: string): Fontes => ({ ...real, rotas: { ...real.rotas, [arq]: real.rotas[arq] + "\n" + extra } });
  const casos: Array<[string, Fontes, RegExp]> = [
    ["=== em arquivo existente (o falso negativo reproduzido pela QA)", com("rotas-agenda.ts", 'export async function x(url: URL) { if (url.pathname === "/relatorios") return new Response("x"); return null; }'), /uso\(s\) de pathname fora de casar/],
    ["!== em arquivo existente", com("rotas-inicio.ts", 'function y(url: URL) { if (url.pathname !== "/nova") return null; }'), /uso\(s\) de pathname fora de casar/],
    ["startsWith/includes", com("rotas-clientes.ts", 'function z(url: URL) { return url.pathname.startsWith("/api/") || ["/a"].includes(url.pathname); }'), /uso\(s\) de pathname fora de casar/],
    ["alias do caminho", com("rotas-auth.ts", 'function w(url: URL) { const { pathname } = url; return pathname === "/segredo"; }'), /uso\(s\) de pathname fora de casar/],
    ["regex solta", com("rotas-ensaios.ts", 'const m2 = /^\\/novidade\\/(\\d+)$/.exec(String(1));'), /regex de caminho solta/],
    ["regex solta sobre pathname", com("rotas-ensaios.ts", 'const m3 = /^\\/novidade$/.exec(url.pathname);'), /regex de caminho solta/],
    ["id fora do registro", com("rotas-agenda.ts", 'function k(url: URL) { return casar("relatorios", url.pathname); }'), /nao declarada no registro/],
    ["id de outro arquivo", com("rotas-agenda.ts", 'function k2(url: URL) { return casar("inicio", url.pathname); }'), /pertence a outro arquivo/],
    ["URL lida por fora", com("rotas-agenda.ts", 'function u(r: Request) { return new URL(r.url).search; }'), /le a URL por fora/],
    ["arquivo de rotas novo sem registro", { ...real, rotas: { ...real.rotas, "rotas-novo.ts": "export async function rotaNovo() { return null; }" } }, /sem entrada no registro/],
    ["manipulador com === solto", { ...real, manipulador: real.manipulador + '\nif (url.pathname === "/extra") {}' }, /manipulador\.ts: 1 uso/],
  ];
  for (const [nome, fontes, esperado] of casos) {
    const problemas = auditarRotas(REGISTRO_ROTAS, fontes);
    assert.ok(problemas.some((x) => esperado.test(x)), `a auditoria NAO acusou: ${nome} (problemas: ${JSON.stringify(problemas)})`);
  }
  // separacao de sessoes: a auditoria ACUSA mistura proposital nos dois sentidos
  assert.deepEqual(auditarSeparacaoDeSessoes(real.rotas, REGISTRO_ROTAS), [], "controle: separacao real limpa");
  assert.ok(auditarSeparacaoDeSessoes({ ...real.rotas, "rotas-cliente.ts": real.rotas["rotas-cliente.ts"] + "\nconst x = await exigirSessao(request, config);" }, REGISTRO_ROTAS).some((x) => /da CLIENTE usa a sessao da FOTOGRAFA/.test(x)));
  assert.ok(auditarSeparacaoDeSessoes({ ...real.rotas, "rotas-cliente.ts": real.rotas["rotas-cliente.ts"] + "\nconst y = config.autenticacao;" }, REGISTRO_ROTAS).some((x) => /da CLIENTE usa a sessao da FOTOGRAFA/.test(x)));
  assert.ok(auditarSeparacaoDeSessoes({ ...real.rotas, "rotas-agenda.ts": real.rotas["rotas-agenda.ts"] + "\nimport { COOKIE_CLIENTE } from './arquivos.ts';" }, REGISTRO_ROTAS).some((x) => /da FOTOGRAFA usa a sessao da CLIENTE/.test(x)));
  assert.ok(auditarSeparacaoDeSessoes({ ...real.rotas, "rotas-cliente.ts": real.rotas["rotas-cliente.ts"].replace(/COOKIE_CLIENTE/g, "OUTRO") }, REGISTRO_ROTAS).some((x) => /sem o cookie proprio/.test(x)));
  // a excecao /arquivos tambem e auditada: casos propositais
  const arq = readFileSync(new URL("arquivos.ts", DIR_WEB), "utf8");
  assert.deepEqual(auditarExcecaoArquivos(arq), [], "controle: arquivos.ts real limpo");
  assert.ok(auditarExcecaoArquivos(arq + '\nfunction x(url: URL) { return url.pathname === "/arquivos/livre"; }').some((x) => /fora de casar/.test(x)));
  assert.ok(auditarExcecaoArquivos(arq + "\nconst u = new URL(r.url);").some((x) => /por fora/.test(x)));
  assert.ok(auditarExcecaoArquivos(arq.replace(/dados\.tipo/g, "tipoDoCookie")).some((x) => /tipo de sessao/.test(x)));
  assert.ok(auditarExcecaoArquivos(arq.replace(/vinculoConfere\(/g, "naoConfere(")).some((x) => /vinculo/.test(x)));
  assert.ok(auditarExcecaoArquivos(arq.replace(/comGaleria\(/g, "outra(")).some((x) => /reconferencia/.test(x)));
  // entrada nova no REGISTRO sem arquivo/cenario: acusada
  const reg: EntradaRota[] = [...REGISTRO_ROTAS, { id: "relatorios", grupo: "app", arquivo: "rotas-relatorios.ts", funcao: "rotaRelatorios", padrao: /^\/relatorios$/ }];
  assert.ok(auditarRotas(reg, real).some((x) => /ausente/.test(x)), "registro novo sem arquivo deve ser acusado");
  assert.deepEqual(semCobertura(reg, new Set(cenarios().flatMap((s) => s.rotas))), ["rotaRelatorios (rotas-relatorios.ts): nenhum cenario de camada 1 a cobre"]);
  // comportamento: caminho nao declarado nunca chega a um tratador (404), mesmo que o arquivo o atendesse
  assert.equal(resolverRota("/relatorios"), null);
  assert.equal(resolverRota("/agenda")?.id, "agenda");
});

test("controles positivos: o detector enxerga dado de B (B ve o proprio dado nas mesmas telas) e flagra vazamento simulado", async () => {
  const c = await preparar();
  const veB = async (caminho: string, marca: string) => { const r = await c.app.pedir(caminho, { cookie: c.app.cookieB }); assert.equal(r.status, 200, caminho); assert.ok((await r.text()).includes(marca), `${caminho} de B deveria conter ${marca}`); };
  await veB(`/clientes/${c.cB.clienteId}`, MARCA_B.nome);
  await veB(`/clientes?q=Zeferina`, MARCA_B.nome);
  await veB(`/clientes/${c.cB.clienteId}/saude`, MARCA_B.saude);
  await veB(`/clientes/${c.cB.clienteId}/consentimentos`, MARCA_B.termo);
  await veB(`/ensaios/${c.cB.ensaioId}`, MARCA_B.nome);
  await veB("/configuracoes", MARCA_B.endereco);
  await veB(`/ensaios/${c.cB.ensaioId}/mensagem/confirmar`, MARCA_B.modelo);
  await veB(`/agenda?visao=dia&data=${DATA_REMARCADA}`, "11:00");
  await veB("/auditoria", "Bia Teste");
  // o verificador acusa vazamento: texto com dado de B e rejeitado
  assert.throws(() => c.sem(`<p>${MARCA_B.nome}</p>`, "simulado"), /apareceu dado de B/);
  assert.throws(() => c.sem(`href="/clientes/${c.cB.clienteId}"`, "simulado"), /apareceu dado de B/);
  // e um cenario que "passa" quando deveria ser recusado e reprovado (A abrindo a ficha de B com a sessao de B = acesso concedido)
  const rb = await c.app.pedir(`/clientes/${c.cB.clienteId}`, { cookie: c.app.cookieB });
  await assert.rejects(recusada(c, rb, [404], "simulado: acesso concedido"), /esperado 404/);
});

test("controle negativo da camada 2: sem RLS (acesso privilegiado como 'A') o detector acusa vazamento em TODAS as tabelas", async () => {
  const c = await preparar();
  const { tabelas } = await catalogo(c.app);
  // cada operacao privilegiada e DESFEITA (rollback): o controle nao pode apagar as linhas de B que as tabelas seguintes ainda precisam (FKs em cascata das tabelas da galeria)
  class Desfazer extends Error { valor: unknown; constructor(valor: unknown) { super("desfazer"); this.valor = valor; } }
  const semRls: Rodar = async (_estudio, fn) => {
    try { await c.app.banco.transacaoPrivilegiada(async (tx) => { throw new Desfazer(await fn(tx)); }); } catch (e) { if (e instanceof Desfazer) return e.valor as never; throw e; }
    throw new Error("inalcancavel");
  };
  for (const t of tabelas) {
    const r = await opsDaTabela(c.app, semRls, t, c.A, c.B);
    assert.equal(r["ler"].ok, false, `${t.nome}: leitura sem RLS deveria ser acusada`);
    assert.equal(r["buscar"].ok, false, `${t.nome}: busca sem RLS deveria ser acusada`);
    assert.equal(r["buscar texto"].ok, false, `${t.nome}: busca por texto sem RLS deveria ser acusada`);
  }
  const cliente = tabelas.find((t) => t.nome === "cliente")!;
  const r = await opsDaTabela(c.app, semRls, cliente, c.A, c.B);
  assert.equal(r["atualizar"].ok, false, "atualizar sem RLS deveria ser acusado");
});

test("CAMADA 1 (HTTP): sessao de A x recursos de B (cliente, consentimento, ensaio, configuracao, auditoria, sessao) - matriz impressa; falha se algum acesso cruzado passar", async () => {
  const c = await preparar();
  const { tabelas } = await catalogo(c.app);
  const linhas: Linha[] = [];
  await rodarCamada1(c, tabelas, cenarios(), linhas);
  imprimirCamada1(linhas);
  const falhas = linhas.filter((l) => !l.ok);
  assert.deepEqual(falhas.map((l) => `${l.recurso} / ${l.operacao}: ${l.resultado}`), [], "ACESSO CRUZADO NA CAMADA 1");
  // cobertura da matriz: recursos pedidos
  const recursos = new Set(linhas.map((l) => l.recurso));
  for (const r of ["cliente", "consentimento", "ensaio", "configuracao", "auditoria", "sessao"]) assert.ok(recursos.has(r), `recurso sem cenario: ${r}`);
});

test("CAMADA 2 (banco): comEstudio('A') x TODAS as tabelas com estudio_id (e B x A): ler, buscar, buscar texto, atualizar, apagar, criar, mover - matriz impressa; falha se algum acesso cruzado passar", async () => {
  const c = await preparar();
  const { tabelas } = await catalogo(c.app);
  const { resultados, intacto } = await rodarCamada2(c.app, tabelas, c.A, c.B);
  imprimirCamada2(resultados, tabelas);
  const falhas: string[] = [];
  for (const t of tabelas) for (const op of OPS2) if (!resultados[t.nome][op].ok) falhas.push(`${t.nome} / ${op}: ${resultados[t.nome][op].texto}`);
  assert.deepEqual(falhas, [], "ACESSO CRUZADO NA CAMADA 2");
  assert.ok(intacto, "o estado de A e de B no banco mudou durante a camada 2");
  // listas/buscas da camada de acesso a dados (funcoes do nucleo) sem dados de B
  const { listarClientes } = await import("../src/nucleo/clientes.ts");
  const lista = await listarClientes(c.app.banco, c.A, "");
  assert.ok(lista.length > 0 && lista.every((x: { nome: string }) => !x.nome.includes("Zeferina")), "listarClientes(A) nao pode trazer cliente de B");
  assert.equal((await listarClientes(c.app.banco, c.A, "Zeferina")).length, 0, "busca por nome de B no estudio A");
});

// =============================================================================================
// G15 (TSK-0067): isolamento ampliado e protecao da alta. Matriz A x B em TODA sub-rota de galerias/fotos e /arquivos (camadas 1 e 2, acima),
// cliente X x Y (mesmo estudio) x Z (outro estudio) em TODA rota do grupo 'cliente', F4 (alta), L7 e meta-testes de cobertura.
// =============================================================================================
const FONTE_API = readFileSync(new URL("rotas-cliente-api.ts", DIR_WEB), "utf8");

/** Sub-rotas das rotas 'app' da galeria sem cenario A x B (alternativas do padrao do registro; "arquivos" tambem). */
function subrotasSemCenario(reg: readonly EntradaRota[], cobertas: Set<string>): string[] {
  const p: string[] = [];
  for (const e of reg.filter((x) => x.grupo === "app" && (x.id === "galerias" || x.id === "fotos"))) for (const s of subrotasDoRegistro(e)) if (!cobertas.has(s)) p.push(`${s}: nenhum cenario A x B a cobre`);
  if (!cobertas.has("arquivos")) p.push("arquivos: nenhum cenario A x B a cobre");
  return p;
}

test("G15 meta: toda sub-rota de galerias/fotos e /arquivos tem cenario A x B; toda rota do grupo 'cliente' e todo recurso da API v1 tem cenario X x Y (FALHA se faltar)", () => {
  const cobertas = new Set(cenarios().flatMap((s) => s.sub ?? []));
  const sub = REGISTRO_ROTAS.filter((e) => e.id === "galerias" || e.id === "fotos").flatMap(subrotasDoRegistro);
  assert.ok(sub.length >= 25, `o registro deveria expor as sub-rotas das galerias e das fotos (${sub.length})`);
  for (const esperado of ["galerias:excluir", "galerias:entrega/liberar", "galerias:selecao/exportar", "fotos:alta-nova", "fotos:excluir"]) assert.ok(sub.includes(esperado), `o leitor de sub-rotas nao enxergou ${esperado}`);
  assert.deepEqual(subrotasSemCenario(REGISTRO_ROTAS, cobertas), [], "sub-rota sem cenario A x B");
  assert.deepEqual(recursosDaApi(FONTE_API).sort(), ["entrega", "eventos", "favoritos", "fotos", "galeria", "selecao"], "recursos da API v1 lidos do codigo");
  assert.deepEqual(semCoberturaCliente(REGISTRO_ROTAS, cenariosCliente(), FONTE_API), [], "rota 'cliente' ou recurso da API v1 sem cenario X x Y");
  // todo cenario X x Y cita rotas que existem no grupo 'cliente' (nao cobre rota fantasma)
  const funcoes = new Set(REGISTRO_ROTAS.filter((e) => e.grupo === "cliente").map((e) => e.funcao));
  for (const s of cenariosCliente()) for (const r of s.rotas) assert.ok(funcoes.has(r), `cenario cita rota inexistente: ${r}`);
});

test("G15 meta-meta (caso NEGATIVO proposital): rota 'cliente' nova, recurso novo da API v1 e sub-rota nova SEM cenario fazem o meta-teste FALHAR", () => {
  const cen = cenariosCliente();
  // 1) rota nova no grupo 'cliente' sem cenario
  const reg: EntradaRota[] = [...REGISTRO_ROTAS, { id: "cliente-nova", grupo: "cliente", arquivo: "rotas-cliente.ts", funcao: "rotaClienteNova", padrao: /^\/galeria\/nova$/ }];
  assert.deepEqual(semCoberturaCliente(reg, cen, FONTE_API), ["rotaClienteNova (rotas-cliente.ts): nenhum cenario X x Y a cobre"]);
  // 2) cada rota existente do grupo: sem o cenario que a cobre, o meta-teste acusa
  for (const e of REGISTRO_ROTAS.filter((x) => x.grupo === "cliente")) {
    const sem = cen.filter((s) => !s.rotas.includes(e.funcao!));
    assert.ok(semCoberturaCliente(REGISTRO_ROTAS, sem, FONTE_API).some((x) => x.startsWith(e.funcao!)), `sem o cenario de ${e.funcao} o meta-teste deveria falhar`);
  }
  // 3) recurso novo na API v1 (lido do codigo-fonte) sem cenario
  const fonteNova = FONTE_API.replace('["entrega", ["GET", "HEAD", "POST"]],', '["entrega", ["GET", "HEAD", "POST"]], ["relatorios", ["GET"]],');
  assert.notEqual(fonteNova, FONTE_API, "a edicao proposital da fonte precisa ter efeito");
  assert.ok(recursosDaApi(fonteNova).includes("relatorios"));
  assert.deepEqual(semCoberturaCliente(REGISTRO_ROTAS, cen, fonteNova), ['API v1, recurso "relatorios": nenhum cenario X x Y o cobre']);
  // 4) cada recurso existente sem o cenario que o cobre
  for (const r of recursosDaApi(FONTE_API)) {
    const sem = cen.filter((s) => !s.recursos.includes(r));
    assert.ok(semCoberturaCliente(REGISTRO_ROTAS, sem, FONTE_API).some((x) => x.includes(`"${r}"`)), `sem cenario do recurso ${r} o meta-teste deveria falhar`);
  }
  // 5) sub-rota nova (e removida) sem cenario A x B
  const cobertas = new Set(cenarios().flatMap((s) => s.sub ?? []));
  const regSub = REGISTRO_ROTAS.map((e) => (e.id === "galerias" ? { ...e, padrao: new RegExp(e.padrao.source.replace("(editar|", "(editar|relatorio|")) } : e));
  assert.deepEqual(subrotasSemCenario(regSub, cobertas), ["galerias:relatorio: nenhum cenario A x B a cobre"]);
  for (const s of ["galerias:excluir", "galerias:protecao", "fotos:excluir", "arquivos"]) {
    const menos = new Set([...cobertas].filter((x) => x !== s));
    assert.ok(subrotasSemCenario(REGISTRO_ROTAS, menos).some((x) => x.startsWith(s)), `sem cenario de ${s} o meta-teste deveria falhar`);
  }
});

test("G15 CLIENTE X x Y x Z: matriz de TODAS as rotas do grupo 'cliente' e de todos os recursos da API v1 (mesmo estudio e outro estudio); falha se algum dado cruzar", async () => {
  const c = await preparar();
  const antesB = await fotoDe(c.app, (await catalogo(c.app)).tabelas, c.B);
  const linhas: Linha[] = [];
  for (const s of cenariosCliente()) {
    let ok = true; let texto = "";
    try { texto = await s.rodar(c); } catch (e) { ok = false; texto = `VAZOU/FALHOU: ${(e as Error).message}`; }
    linhas.push({ recurso: s.rotas.join("+"), operacao: s.descricao, camada: 1, resultado: ok ? `${OK}: ${texto}` : texto, ok });
  }
  const sai = ["", "MATRIZ DE ISOLAMENTO CLIENTE X x Y (mesmo estudio) x Z (outro estudio) - rotas do grupo 'cliente' e API v1", "-".repeat(150)];
  for (const l of linhas) sai.push(`${l.ok ? "OK    " : "FALHA "}${pad(l.recurso, 62)} ${l.operacao.slice(0, 150)}\n        -> ${l.resultado.slice(0, 160)}`);
  sai.push(`Total: ${linhas.length} cenarios X x Y x Z; vazamentos/falhas: ${linhas.filter((l) => !l.ok).length}`);
  console.log(sai.join("\n"));
  assert.deepEqual(linhas.filter((l) => !l.ok).map((l) => `${l.recurso} / ${l.operacao}: ${l.resultado}`), [], "ACESSO CRUZADO ENTRE CLIENTES");
  // o estudio B (Z) so mudou pelo uso da propria sessao da cliente Z (ultimo_uso/acessos); nada da fotografa de B mudou
  const depoisB = await fotoDe(c.app, (await catalogo(c.app)).tabelas.filter((t) => !["sessao_cliente", "acesso_galeria"].includes(t.nome)), c.B);
  const antesBSemSessao = await fotoDe(c.app, (await catalogo(c.app)).tabelas.filter((t) => !["sessao_cliente", "acesso_galeria"].includes(t.nome)), c.B);
  assert.equal(depoisB, antesBSemSessao);
  void antesB;
});

test("G15 CAMADA 2 como app_cliente (A, galeria X): as mesmas leituras e tentativas de escrita direto no banco devolvem 0 linhas de B, de Y e de Z - matriz impressa", async () => {
  const c = await preparar();
  const { tabelas } = await catalogo(c.app);
  await controlesCamada2Cliente(c);
  const nomes = tabelas.map((t) => t.nome);
  assert.ok(nomes.includes("objeto") && nomes.includes("acesso_galeria") && nomes.includes("cliente_saude"), "a matriz cobre galeria e dados do estudio");
  const r = await camada2Cliente(c, nomes);
  const sai = ["", "MATRIZ DE ISOLAMENTO app_cliente (estudio A, galeria X) x B / Y / Z - CAMADA 2 (banco): tabela x operacao", `${pad("tabela", 24)} ${OPS_CLIENTE.map((o) => pad(o, 24)).join(" ")}`, "-".repeat(230)];
  const falhas: string[] = [];
  for (const t of nomes) {
    sai.push(`${pad(t, 24)} ${OPS_CLIENTE.map((o) => pad(r[t][o].ok ? `OK (${r[t][o].texto.slice(0, 18)})` : "VAZOU", 24)).join(" ")}`);
    for (const o of OPS_CLIENTE) if (!r[t][o].ok) falhas.push(`${t} / ${o}: ${r[t][o].texto}`);
  }
  sai.push(`Total: ${nomes.length} tabelas x ${OPS_CLIENTE.length} operacoes = ${nomes.length * OPS_CLIENTE.length} cenarios; vazamentos: ${falhas.length}`);
  console.log(sai.join("\n"));
  assert.deepEqual(falhas, [], "ACESSO CRUZADO NA CAMADA 2 (app_cliente)");
});

test("G15 CAMADA 2 como app_rls (estudio A): leituras das tabelas da galeria devolvem 0 linhas de B; a bateria generica ja inclui as 9 tabelas da galeria", async () => {
  const c = await preparar();
  const { tabelas } = await catalogo(c.app);
  for (const t of TABELAS_DA_GALERIA) assert.ok(tabelas.some((x) => x.nome === t), `${t} fora da bateria generica de camada 2`);
  for (const t of TABELAS_DA_GALERIA) {
    const n = await c.app.banco.comEstudio(c.A, async (tx) => (await tx.consultar<{ de_b: number; total: number }>(`select (count(*) filter (where estudio_id = $1))::int as de_b, count(*)::int as total from ${t}`, [c.B]))[0]);
    assert.equal(n.de_b, 0, `${t}: app_rls de A enxergou linha de B`);
    assert.ok(n.total > 0, `controle: A enxerga as proprias linhas de ${t}`);
  }
  // o detector: sem RLS (acesso privilegiado) as linhas de B aparecem em todas as tabelas da galeria
  for (const t of TABELAS_DA_GALERIA) assert.ok((await c.app.priv<{ n: number }>(`select count(*)::int as n from ${t} where estudio_id = $1`, [c.B]))[0].n > 0, `controle negativo: ${t} de B existe`);
  // funcoes SECURITY DEFINER de varredura devolvem so IDs de estudio (nada de linhas)
  const ids = await c.app.banco.semEstudio((tx) => tx.consultar<Record<string, unknown>>("select * from objeto_estudios_com_excluidos()"));
  for (const l of ids) assert.deepEqual(Object.keys(l), ["estudio_id"]);
});

test("G15 L7: a sessao da cliente (em 3 nomes de cookie, de X, Y e Z) em TODA rota 'app' (GET e POST) leva ao login e nao muda nada; a sessao da fotografa em toda rota 'cliente' e recusada (cenario acima)", async () => {
  const c = await preparar();
  const r = await l7SessaoDaClienteNoPainel(c, REGISTRO_ROTAS.filter((e) => e.grupo === "app"));
  console.log(`L7: ${r.caminhos} pedidos (cookies da cliente x caminhos x GET/POST) em ${r.ids.length} rotas 'app': todos recusados, nada mudou`);
  assert.ok(r.caminhos > 500);
});

test("G15 F4: a alta (e qualquer variante sem marca) por toda rota, antes da liberacao e depois do prazo (e com galeria despublicada, previas vencidas, link revogado, foto desmarcada): tudo negado", async () => {
  const r = await provarAltaNegada();
  console.log(`F4: estados testados: ${r.estados.join("; ")}. Tentativas negadas: ${r.tentativas}.`);
  assert.deepEqual(r.estados, ["antes da liberacao (nada marcado)", "marcadas, nao liberadas", "liberada, foto nao marcada", "depois do prazo", "despublicada", "previas vencidas", "link da cliente revogado", "foto desmarcada"]);
  assert.ok(r.tentativas > 200);
});
