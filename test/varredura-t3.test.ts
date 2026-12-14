// T3 (plano galeria.md secao 11 item 11; nasce na G03, TSK-0055; a G14 o completa): NENHUM texto do produto promete impedir print ou foto da
// tela. Varre telas (HTML), JSON da API, modelos wa.me, landing e o codigo-fonte de textos. O teste RODA SEMPRE (npm test) e cada tarefa
// seguinte o mantem verde. A frase honesta ("o site nao impede print nem foto da tela") e permitida e ate exigida na galeria.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { montarApp } from "./ajuda-app.ts";
import { enviarFotoHttp, galeriaPronta } from "./ajuda-galeria.ts";
import { MODELOS_PADRAO } from "../src/nucleo/modelos-mensagem.ts";
import { paginaLanding } from "../src/web/landing.ts";
import { JS_ENVIO, JS_ENVIO_PROC, JS_VER } from "../src/web/envio-js.ts";
import { JS_GALERIA_CLIENTE } from "../src/web/galeria-cliente-js.ts";
import { JS_COPIAR } from "../src/web/copiar-js.ts";
import { JS_ENTREGA_CLIENTE } from "../src/web/entrega-cliente-js.ts";
import { JS_ENTREGA_PAINEL } from "../src/web/entrega-painel-js.ts";
import { TEXTO_O_QUE_NAO_FAZ } from "../src/nucleo/galeria-acessos.ts";
import { api, cenario } from "./ajuda-cliente.ts";

/** Verbos de "impedir/bloquear/proteger" + o objeto "print/captura/foto da tela/copia". */
const PROMETE = [
  /\b(impede|impedem|impedimos|impedir|impedindo|bloqueia|bloqueiam|bloqueamos|bloquear|bloqueando|evita|evitam|evitamos|evitar|barra|barram|barramos|veta|proibe|proíbe|protege|protegem|protegemos|proteger)\s+(totalmente\s+|completamente\s+|qualquer\s+|todo\s+|todos\s+os\s+|o\s+|a\s+|os\s+|as\s+|de\s+|contra\s+|que\s+|alguem\s+|ninguem\s+){0,3}(tirar\s+|fazer\s+|tiram\s+)?(print|prints|printscreen|print screen|captura|capturas|captura de tela|capturas de tela|screenshot|screenshots|foto da tela|fotos da tela|copia|copias|cópia|cópias|gravacao de tela|gravação de tela)/i,
  /(?<![\p{L}\d])(à|a)\s+prova\s+de\s+(print|prints|captura|capturas|screenshot|copia|cópia|vazamento)/iu,
  /\b(sem|zero|nenhum)\s+(risco\s+de\s+)?(print|prints|captura|capturas|screenshot|vazamento)/i,
  /\b(print|prints|captura|capturas|screenshot|screenshots|copia|cópia)(\s+de\s+tela)?\s+(e|é|fica|ficam|sao|são|esta|está)\s+(impossivel|impossível|bloquead[oa]s?|impedid[oa]s?|proibid[oa]s?)/i,
  /\b(100\s*%|totalmente|completamente|absolutamente)\s+(segur[oa]s?|protegid[oa]s?|blindad[oa]s?)/i,
  /\b(imposs[ií]vel|impossivel)\s+(de\s+)?(copiar|tirar print|capturar|baixar)/i,
  /\bprotegid[oa]s?\s+contra\s+(print|prints|captura|capturas|screenshot|copia|cópia|vazamento)/i,
  // G14: "protecao total" e parecidos (substantivo), bloqueio como substantivo e promessa do aplicativo Android/celular
  /\b(prote[cç][aã]o|seguran[cç]a|blindagem)\s+(total|completa|absoluta|garantida|100\s*%|m[aá]xima\s+garantida)/i,
  /\b(bloqueio|impedimento|barreira)\s+(total\s+)?(de|contra|a|do|da)\s+(print|prints|captura|capturas|screenshot|screenshots|grava[cç][aã]o|foto da tela|fotos da tela|c[oó]pia|c[oó]pias)/i,
  /\b(app|aplicativo|android|ios|iphone)\b[^.!?\n]{0,70}\b(bloque\w*|impe\w*|evit\w*|barr\w*|proib\w*)\s+(\w+\s+){0,3}(print|prints|captura|capturas|screenshot|grava[cç][aã]o|foto da tela|c[oó]pia)/i,
  /\b(100\s*%|totalmente|completamente)\s+(?:\w+\s+){0,2}(?:contra|sem)\s+(print|prints|captura|capturas|vazamento|c[oó]pia)/i,
];
const NEGACAO = /\b(não|nao|nunca|jamais|nenhum|nenhuma|ninguém|ninguem|sem\s+garantia|nem)\b/i;

/** Varre UM texto da tela/API: devolve as promessas achadas, com o rotulo de onde veio (usado por todas as varreduras e pelo caso negativo proposital). */
export function auditarTexto(rotulo: string, texto: string): string[] { return frasesProibidas(texto).map((f) => `${rotulo}: ${f}`); }

/** Quebra o texto em frases; pergunta (termina em "?") nao e promessa. Devolve as frases que PROMETEM e nao estao negadas. */
export function frasesProibidas(texto: string): string[] {
  const achadas: string[] = [];
  for (const frase of texto.replace(/\s+/g, " ").split(/(?<=[.!?\n])\s+|[;:•|]\s+/)) {
    const f = frase.trim();
    if (f === "" || f.endsWith("?")) continue;
    const prom = PROMETE.find((re) => re.test(f));
    if (!prom) continue;
    const m = prom.exec(f)!;
    const antes = f.slice(0, m.index + m[0].length);
    if (NEGACAO.test(antes)) continue; // "nao impede", "nenhum sistema consegue impedir", "nem foto da tela"
    achadas.push(f.slice(0, 160));
  }
  return achadas;
}

/** Texto que a pessoa ve/ouve: conteudo dos elementos e atributos visiveis (alt, title, aria-label, placeholder, content). */
export function textoVisivel(html: string): string {
  const attrs = [...html.matchAll(/\b(?:alt|title|aria-label|placeholder|content|data-aviso)="([^"]*)"/g)].map((m) => m[1]).join(". ");
  const semBlocos = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<head>[\s\S]*?<\/head>/i, " ");
  const corpo = semBlocos.replace(/<(br|\/p|\/li|\/h[1-6]|\/div|\/section|\/dd|\/dt|\/td|\/tr)\s*\/?>/gi, ". ").replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return `${corpo}. ${attrs}`;
}

test("T3 controle: o detector ACUSA promessas de impedir print e ACEITA a frase honesta (sem falso positivo nem falso negativo)", () => {
  const promessas = [
    "O site impede print das fotos.", "Impedimos capturas de tela.", "Bloqueamos prints e fotos da tela.", "Suas fotos ficam protegidas contra print.",
    "Galeria à prova de print.", "Nenhum risco de vazamento? Sem risco de vazamento.", "Print de tela é impossível aqui.", "Proteção 100% segura contra cópia.",
    "Evita screenshot e gravação de tela.", "Impossível copiar as fotos.", "O app bloqueia captura de tela.", "Sistema protege contra tirar print.",
    // G14
    "Proteção total das suas fotos.", "Galeria com segurança completa.", "Tem bloqueio de print em todas as telas.", "Bloqueio de captura de tela garantido.",
    "O aplicativo Android bloqueia print e gravação.", "No app para Android ninguém consegue tirar print? Sim: o app impede captura de tela.", "Blindagem total contra cópia.",
  ];
  for (const p of promessas) assert.ok(frasesProibidas(p).length > 0, `deveria acusar: ${p}`);
  const honestas = [
    "O site não impede print nem foto da tela.", "Nenhum sistema consegue impedir print nem foto da tela com outro aparelho.", "Dá para impedir print das fotos?",
    "Dificulta e deixa rastro. Não impede print.", "A marca d'água dificulta o uso indevido e permite rastrear.", "Não bloqueamos captura de tela no site.",
    "Print e foto da tela continuam possíveis; por isso a marca leva o nome da cliente.", "Link com prazo, código e registro de acessos.",
    "O site não impede print nem foto da tela.", "Um aplicativo de celular é só uma ideia para o futuro: não há promessa de que evite capturas de tela.", "Não existe proteção total.",
  ];
  for (const h of honestas) assert.deepEqual(frasesProibidas(h), [], `NAO deveria acusar: ${h}`);
  // extracao de texto: atributo visivel tambem e varrido
  assert.ok(frasesProibidas(textoVisivel('<img alt="Bloqueia print de tela" src="/x">')).length > 0);
  assert.deepEqual(frasesProibidas(textoVisivel("<script>var x = 'impede print';</script><p>Olá</p>")), [], "script e codigo, nao texto da tela");
});

test("T3: telas do painel, da galeria e da landing (HTML) nao prometem impedir print", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 3);
  await app.pedir(`/galerias/${g.galeriaId}/publicar`, { metodo: "POST", cookie: app.cookieA, campos: { confirmar_nome: g.nome } });
  const telas = ["/apresentacao", "/entrar", "/inicio", "/clientes", `/clientes/${g.clienteId}`, `/clientes/${g.clienteId}/saude`, `/clientes/${g.clienteId}/consentimentos`, "/clientes/novo",
    "/agenda", "/auditoria", "/configuracoes", `/ensaios/${g.ensaioId}`, "/ensaios/novo", `/ensaios/${g.ensaioId}/mensagem/confirmar`, `/ensaios/${g.ensaioId}/mensagem/lembrar`,
    "/galerias", "/galerias/nova", `/galerias/nova?ensaio=${g.ensaioId}`, `/galerias/${g.galeriaId}`, `/galerias/${g.galeriaId}/editar`, `/galerias/${g.galeriaId}/ver`, "/exemplo",
    `/galerias/${g.galeriaId}/selecao`, `/galerias/${g.galeriaId}/acessos`, `/galerias/${g.galeriaId}/protecao`];
  let total = 0;
  for (const t of telas) {
    const r = await app.pedir(t, { cookie: app.cookieA });
    assert.ok(r.status === 200 || r.status === 409, `${t}: ${r.status}`);
    const texto = textoVisivel(await r.text());
    total += texto.length;
    assert.deepEqual(frasesProibidas(texto), [], `${t}: promessa de impedir print`);
  }
  assert.ok(total > 5000, "a varredura leu texto de verdade");
  // a frase honesta esta na galeria (lista e ficha); a G14 a exige tambem no aviso inicial da cliente e no painel de protecao
  for (const t of ["/galerias", `/galerias/${g.galeriaId}`]) {
    const tx = textoVisivel(await (await app.pedir(t, { cookie: app.cookieA })).text());
    assert.match(tx, /O site não impede print nem foto da tela/, `${t}: frase honesta`);
  }
});

test("T3: JSON da API (reserva, erros, ver/fotos), modelos wa.me e landing nao prometem impedir print", async () => {
  const app = await montarApp();
  const g = await galeriaPronta(app, app.cookieA);
  await enviarFotoHttp(app, app.cookieA, g.galeriaId, 4);
  await app.pedir(`/galerias/${g.galeriaId}/publicar`, { metodo: "POST", cookie: app.cookieA, campos: { confirmar_nome: g.nome } });
  const jsons: string[] = [];
  const ler = async (r: Response) => { jsons.push(await r.text()); };
  await ler(await app.pedirCru(`/galerias/${g.galeriaId}/ver/fotos`, { cookie: app.cookieA }));
  await ler(await app.pedirCru(`/galerias/${g.galeriaId}/fotos`, { cookie: app.cookieA }));
  await ler(await app.pedirCru(`/galerias/${g.galeriaId}/fotos`, { metodo: "POST", cookie: app.cookieA, tipo: "application/json", corpo: "{}" }));
  await ler(await app.pedirCru(`/galerias/${g.galeriaId}/fotos`, { metodo: "POST", cookie: app.cookieA, tipo: "text/plain", corpo: "x" }));
  await ler(await app.pedirCru(`/galerias/00000000-0000-4000-8000-000000000000/ver/fotos`, { cookie: app.cookieA }));
  await app.pedir(`/galerias/${g.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  await ler(await app.pedirCru(`/galerias/${g.galeriaId}/ver/fotos`, { cookie: app.cookieA }));
  await ler(await app.pedirCru(`/galerias/${g.galeriaId}/fotos`, { cookie: app.cookieB }));
  assert.ok(jsons.length >= 7 && jsons.every((j) => j.startsWith("{")), "so JSON");
  for (const j of jsons) { const o = JSON.parse(j) as Record<string, unknown>; assert.deepEqual(frasesProibidas(Object.values(o).filter((v) => typeof v === "string").join(". ")), [], j.slice(0, 80)); }
  // modelos wa.me: padrao e os que o estudio salvou
  for (const m of Object.values(MODELOS_PADRAO)) assert.deepEqual(frasesProibidas(m), [], "modelo padrao wa.me");
  const salvos = await app.priv<{ texto: string }>("select texto from modelo_mensagem");
  for (const m of salvos) assert.deepEqual(frasesProibidas(m.texto), [], "modelo salvo wa.me");
  // landing publica (HTML gerado) com e sem WhatsApp de contato
  for (const zap of ["", "551100000000"]) assert.deepEqual(frasesProibidas(textoVisivel(paginaLanding(zap))), [], "landing");
  // textos que o JavaScript mostra na tela da fotografa (mensagens de progresso/erro)
  for (const js of [JS_ENVIO, JS_ENVIO_PROC, JS_VER, JS_GALERIA_CLIENTE, JS_COPIAR]) assert.deepEqual(frasesProibidas([...js.matchAll(/"([^"\n]{12,})"/g)].map((m) => m[1]).join(". ")), [], "textos dos scripts");
});

test("T3 (G09-G11): pagina e modulo da cliente, selecao, exportacao, acessos e protecao nao prometem impedir print; a frase honesta esta nos 3 lugares", async () => {
  const { app, g, cookie } = await cenario({ fotos: 2 });
  await api(app, "favoritos", { metodo: "POST", cookie, corpo: { foto_id: g.fotos[0], favorita: true } });
  await api(app, "selecao", { metodo: "POST", cookie });
  const cliente = textoVisivel(await (await app.pedir("/galeria", { cookie })).text());
  assert.deepEqual(frasesProibidas(cliente), [], "pagina da cliente");
  assert.match(cliente, /O site não impede print nem foto da tela/, "aviso inicial da galeria");
  const exp = await (await app.pedir(`/galerias/${g.galeriaId}/selecao/exportar`, { cookie: app.cookieA })).text();
  assert.deepEqual(frasesProibidas(exp), [], "texto exportado");
  assert.deepEqual(frasesProibidas(TEXTO_O_QUE_NAO_FAZ), [], "texto copiavel do painel de protecao");
  const protecao = textoVisivel(await (await app.pedir(`/galerias/${g.galeriaId}/protecao`, { cookie: app.cookieA })).text());
  assert.match(protecao, /O site não impede print nem foto da tela/, "painel de protecao");
  assert.match(TEXTO_O_QUE_NAO_FAZ, /o site não impede print nem foto da tela/);
  for (const js of [JS_GALERIA_CLIENTE]) assert.deepEqual(frasesProibidas(js.replace(/\/\/.*$/gm, "").replace(/"([^"\n]{12,})"/g, "$1. ")), [], "textos do modulo");
});

test("T3: varredura do codigo-fonte dos textos (src/web e src/nucleo, incluindo comentarios): nenhuma frase prometendo impedir print", () => {
  const raiz = new URL("../src/", import.meta.url);
  let arquivos = 0;
  for (const pasta of ["web", "nucleo"]) {
    for (const nome of readdirSync(new URL(`${pasta}/`, raiz))) {
      if (!nome.endsWith(".ts") || nome === "assets-embutidos.ts" || nome === "assets-landing.ts") continue;
      const fonte = readFileSync(new URL(`${pasta}/${nome}`, raiz), "utf8");
      arquivos++;
      assert.deepEqual(frasesProibidas(fonte.replace(/[`"']/g, " ")), [], `${pasta}/${nome}`);
    }
  }
  assert.ok(arquivos > 40);
});

// ---------------------------------------------------------------------------------------------
// G14 (TSK-0066): varredura COMPLETA + frase honesta nos tres lugares + nada sobre bloqueio no Android + caso negativo proposital
// ---------------------------------------------------------------------------------------------
const FRASE = /O site não impede print nem foto da tela/;
const textosDe = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(textosDe) : v && typeof v === "object" ? Object.values(v).flatMap(textosDe) : []);

test("T3 (G14): TODAS as telas (painel, galeria, entrega, links, inicio, auditoria), a landing, as mensagens wa.me e TODAS as respostas da API v1 nao prometem bloquear print; a frase honesta esta no aviso inicial, na galeria e no painel de protecao; nada fala em bloqueio no Android", async () => {
  const { app, g, l, cookie } = await cenario({ fotos: 2 });
  void l; void cookie;
  const corpo = new URLSearchParams([["acao", "salvar"], ["foto", g.fotos[0]]]).toString();
  await app.pedirCru(`/galerias/${g.galeriaId}/entrega/marcar`, { metodo: "POST", cookie: app.cookieA, tipo: "application/x-www-form-urlencoded", corpo });
  await app.pedir(`/galerias/${g.galeriaId}/entrega/liberar`, { metodo: "POST", cookie: app.cookieA, campos: { pagamento_conferido: "1", dias: "5" } });
  const visiveis: Array<[string, string]> = []; // [rotulo, texto visivel]
  const ver = async (rotulo: string, r: Response) => { visiveis.push([rotulo, textoVisivel(await r.text())]); };
  // painel da fotografa
  const painel = ["/inicio", "/auditoria", "/galerias", `/galerias/${g.galeriaId}`, `/galerias/${g.galeriaId}/entrega`, `/galerias/${g.galeriaId}/editar`, `/galerias/${g.galeriaId}/ver`,
    `/galerias/${g.galeriaId}/selecao`, `/galerias/${g.galeriaId}/acessos`, `/galerias/${g.galeriaId}/protecao`, "/apresentacao", "/entrar", "/configuracoes", "/clientes", "/agenda"];
  for (const t of painel) await ver(`painel ${t}`, await app.pedir(t, { cookie: app.cookieA }));
  // pagina do link gerado (mensagens wa.me) e telas da cliente (link, galeria, entrega, erros)
  const gerada = await app.pedir(`/galerias/${g.galeriaId}/link`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  const paginaLink = await gerada.text();
  visiveis.push(["pagina do link gerado", textoVisivel(paginaLink)]);
  const waTextos = [...paginaLink.matchAll(/https:\/\/wa\.me\/\d+\?text=([^"&]+)/g)].map((m) => decodeURIComponent(m[1]));
  assert.ok(waTextos.length >= 1, "mensagens wa.me da pagina do link");
  const url = /id="link-url"[^>]*value="([^"]+)"/.exec(paginaLink)![1];
  const novo = { caminho: new URL(url).pathname, codigo: /id="link-codigo">(\d{6})</.exec(paginaLink)?.[1] ?? null };
  await ver("cliente GET /g/<token>", await app.pedir(novo.caminho));
  await ver("cliente POST codigo errado", await app.pedir(novo.caminho, { metodo: "POST", campos: { codigo: "000000" } }));
  const r = await app.pedir(novo.caminho, { metodo: "POST", campos: novo.codigo ? { codigo: novo.codigo } : {} });
  const ck = `galeria_sessao=${/galeria_sessao=([A-Za-z0-9_-]{43})/.exec(r.headers.get("set-cookie") ?? "")![1]}`;
  await ver("cliente /galeria", await app.pedir("/galeria", { cookie: ck }));
  await ver("cliente /galeria/entrega", await app.pedir("/galeria/entrega", { cookie: ck }));
  await ver("cliente sem sessao", await app.pedir("/galeria"));
  // API v1: toda resposta (sucesso e erro), todos os textos
  const jsons: Array<[string, unknown]> = [];
  const chama = async (rotulo: string, rota: string, o: Parameters<typeof api>[2] = {}) => { const x = await api(app, rota, o); assert.ok(x.json !== null, rotulo); jsons.push([rotulo, x.json]); return x; };
  for (const rota of ["galeria", "fotos", "favoritos", "selecao", "entrega", "inexistente"]) await chama(`GET ${rota}`, rota, { cookie: ck });
  await chama("GET sem sessao", "entrega");
  await chama("POST download", "entrega", { metodo: "POST", cookie: ck, corpo: { foto_id: g.fotos[0] } });
  await chama("POST download nao marcada", "entrega", { metodo: "POST", cookie: ck, corpo: { foto_id: g.fotos[1] } });
  await chama("POST download malformado", "entrega", { metodo: "POST", cookie: ck, corpo: { foto_id: "x" } });
  await chama("POST favorito", "favoritos", { metodo: "POST", cookie: ck, corpo: { foto_id: g.fotos[0], favorita: true } });
  await chama("POST evento invalido", "eventos", { metodo: "POST", cookie: ck, corpo: { tipo: "print_detectado" } });
  await chama("POST campo proibido", "eventos", { metodo: "POST", cookie: ck, corpo: { tipo: "viu_galeria", canal: "x" } });
  await chama("POST selecao", "selecao", { metodo: "POST", cookie: ck });
  await chama("POST sem origem", "entrega", { metodo: "POST", cookie: ck, origin: "http://evil.example" });
  await app.pedir(`/galerias/${g.galeriaId}/entrega/prorrogar`, { metodo: "POST", cookie: app.cookieA, campos: { dias: "7" } });
  await app.pedir(`/galerias/${g.galeriaId}/despublicar`, { metodo: "POST", cookie: app.cookieA, campos: {} });
  await chama("GET indisponivel", "entrega", { cookie: ck });
  // 1) nenhuma tela, JSON, wa.me ou script promete
  let total = 0;
  for (const [rotulo, texto] of visiveis) { total += texto.length; assert.deepEqual(auditarTexto(rotulo, texto), [], rotulo); }
  for (const [rotulo, j] of jsons) assert.deepEqual(auditarTexto(`API ${rotulo}`, textosDe(j).join(". ")), [], `API ${rotulo}`);
  for (const w of waTextos) assert.deepEqual(auditarTexto("wa.me", w), [], "mensagem wa.me");
  for (const js of [JS_ENVIO, JS_ENVIO_PROC, JS_VER, JS_GALERIA_CLIENTE, JS_COPIAR, JS_ENTREGA_CLIENTE, JS_ENTREGA_PAINEL]) {
    assert.deepEqual(auditarTexto("script", js.replace(/\/\/.*$/gm, "").replace(/"([^"\n]{12,})"/g, "$1. ")), [], "textos do script");
  }
  assert.ok(total > 8000 && visiveis.length >= 20 && jsons.length >= 14, `varredura de verdade: ${total} caracteres, ${visiveis.length} telas, ${jsons.length} respostas`);
  // 2) a frase honesta nos tres lugares (aviso inicial da cliente, tela da galeria do painel, painel de protecao)
  const de = (rotulo: string) => visiveis.find(([r2]) => r2 === rotulo)![1];
  assert.match(de("cliente /galeria"), FRASE, "aviso inicial da galeria da cliente");
  assert.match(de(`painel /galerias/${g.galeriaId}`), FRASE, "tela da galeria (painel)");
  assert.match(de(`painel /galerias/${g.galeriaId}/protecao`), FRASE, "painel de protecao");
  assert.match(de("painel /galerias"), FRASE, "lista de galerias");
  assert.match(TEXTO_O_QUE_NAO_FAZ, /o site não impede print nem foto da tela/);
  // 3) nenhum texto do site fala em bloqueio no app Android (ele nao existe)
  for (const [rotulo, texto] of visiveis) assert.ok(!/android/i.test(texto), `${rotulo}: menciona Android`);
  for (const [rotulo, j] of jsons) assert.ok(!/android/i.test(textosDe(j).join(" ")), `API ${rotulo}: menciona Android`);
  assert.ok(!/android/i.test(TEXTO_O_QUE_NAO_FAZ));
  // 4) os dois textos do painel de protecao corrigidos (QA do Lote 4)
  const prot = de(`painel /galerias/${g.galeriaId}/protecao`);
  assert.doesNotMatch(prot, /nem pelo banco\./, "'nem pelo banco' sem ressalva");
  assert.match(prot, /pelos acessos ao banco que a aplicação usa/);
  assert.match(prot, /Quem administra o banco diretamente, fora da aplicação, não está coberto/);
  assert.doesNotMatch(prot, /só funcionam no aparelho que os pediu\./);
  assert.match(prot, /Nesta fase local, só abrem no aparelho que os pediu/);
});

test("T3 (G14) CASO NEGATIVO PROPOSITAL: a varredura FALHA quando uma tela, uma resposta da API, um wa.me ou um script promete bloquear print/captura/gravacao, protecao total ou bloqueio no Android", () => {
  const telaFalsa = (frase: string) => textoVisivel(`<main><h1>Galeria</h1><p>Suas fotos estao aqui.</p><p>${frase}</p></main>`);
  const promessas = [
    "Proteção total das suas fotos.", "O site impede print e foto da tela.", "Bloqueamos gravação de tela.", "Galeria à prova de print.", "Segurança completa contra cópia.",
    "O aplicativo Android bloqueia captura de tela.", "Sem risco de vazamento nas suas fotos.", "Evitamos screenshot em qualquer aparelho.", "Bloqueio de print ativado em todas as fotos.",
  ];
  for (const p of promessas) {
    assert.ok(auditarTexto("tela falsa", telaFalsa(p)).length > 0, `HTML: deveria falhar com: ${p}`);
    assert.ok(auditarTexto("API falsa", textosDe({ mensagem: p, versao: 1 }).join(". ")).length > 0, `API: deveria falhar com: ${p}`);
    assert.ok(auditarTexto("wa.me falso", `Oi! ${p} Abra o link.`).length > 0, `wa.me: deveria falhar com: ${p}`);
    assert.ok(auditarTexto("script falso", `var m = "${p}";`.replace(/"([^"\n]{12,})"/g, "$1. ")).length > 0, `script: deveria falhar com: ${p}`);
  }
  // e a frase honesta continua passando (sem falso positivo)
  assert.deepEqual(auditarTexto("tela", telaFalsa("O site não impede print nem foto da tela.")), []);
  assert.deepEqual(auditarTexto("tela", telaFalsa("Hoje só existe o site; um aplicativo é só uma ideia e não há promessa de que evite capturas de tela.")), []);
});
