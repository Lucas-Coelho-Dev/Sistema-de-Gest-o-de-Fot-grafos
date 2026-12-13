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
];
const NEGACAO = /\b(não|nao|nunca|jamais|nenhum|nenhuma|ninguém|ninguem|sem\s+garantia|nem)\b/i;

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
  ];
  for (const p of promessas) assert.ok(frasesProibidas(p).length > 0, `deveria acusar: ${p}`);
  const honestas = [
    "O site não impede print nem foto da tela.", "Nenhum sistema consegue impedir print nem foto da tela com outro aparelho.", "Dá para impedir print das fotos?",
    "Dificulta e deixa rastro. Não impede print.", "A marca d'água dificulta o uso indevido e permite rastrear.", "Não bloqueamos captura de tela no site.",
    "Print e foto da tela continuam possíveis; por isso a marca leva o nome da cliente.", "Link com prazo, código e registro de acessos.",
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
