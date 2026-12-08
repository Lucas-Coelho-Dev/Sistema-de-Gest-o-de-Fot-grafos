// Tema claro/escuro/automatico e botao "Voltar" (TSK-0050).
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarManipulador } from "../src/nucleo/manipulador.ts";
import { CSS_APP } from "../src/web/estilos.ts";
import { CSS_LANDING } from "../src/web/landing-estilos.ts";
import { TOKENS_CLAROS, TOKENS_ESCUROS, type Tokens } from "../src/web/tokens.ts";
import { caminhoInterno, ehTema, temaDoPedido } from "../src/web/tema.ts";
import { montarApp, ORIGEM, PORTA } from "./ajuda-app.ts";

// ---- contraste WCAG 2.x ----
function rgb(hex: string): [number, number, number] {
  const m = /^#([0-9A-Fa-f]{6})$/.exec(hex);
  assert.ok(m, `cor opaca esperada: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as [number, number, number];
}
const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (hex: string) => { const [r, g, b] = rgb(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
export const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// pares de texto (AA, 4,5:1): texto principal, secundario e terciario sobre todos os fundos de superficie; ok/warn/err sobre cartao e fundo;
// texto do botao principal sobre o ambar. Componentes de interface (3:1): borda de campo, foco e ambar sobre o fundo.
function pares(t: Tokens): [string, string, string, number][] {
  const p: [string, string, string, number][] = [];
  for (const fg of ["tx-1", "tx-2", "tx-3"]) for (const bg of ["bg-0", "bg-1", "bg-2", "bg-3"]) p.push([`${fg} sobre ${bg}`, t[fg], t[bg], 4.5]);
  for (const fg of ["ok", "warn", "err"]) for (const bg of ["bg-0", "bg-1"]) p.push([`${fg} sobre ${bg}`, t[fg], t[bg], 4.5]);
  p.push(["on-acc sobre acc", t["on-acc"], t["acc"], 4.5], ["on-acc sobre acc-hi", t["on-acc"], t["acc-hi"], 4.5]);
  for (const bg of ["bg-0", "bg-1"]) p.push([`line-ui sobre ${bg}`, t["line-ui"], t[bg], 3], [`focus sobre ${bg}`, t["focus"], t[bg], 3], [`acc sobre ${bg}`, t["acc"], t[bg], 3]);
  return p;
}
for (const [nome, t] of [["claro", TOKENS_CLAROS], ["escuro", TOKENS_ESCUROS]] as const) {
  test(`contraste AA nos tokens do tema ${nome}`, () => {
    for (const [rotulo, fg, bg, min] of pares(t)) assert.ok(contraste(fg, bg) >= min, `${nome}: ${rotulo} = ${contraste(fg, bg).toFixed(2)}:1 (minimo ${min}:1)`);
  });
}

test("tokens claros sao os aprovados na DEC-0021 e iguais ao portal", () => {
  assert.equal(TOKENS_CLAROS["bg-0"], "#F2F2F2");
  assert.equal(TOKENS_CLAROS["bg-1"], "#FFFFFF");
  assert.deepEqual([TOKENS_CLAROS["tx-1"], TOKENS_CLAROS["tx-2"], TOKENS_CLAROS["tx-3"]], ["#1A1A1A", "#4A4A4A", "#626262"]);
  assert.equal(TOKENS_CLAROS["acc"], "#C73F14");
  assert.equal(TOKENS_ESCUROS["acc"], "#F2612B");
});

test("o CSS do painel e o da landing trazem os dois temas e o automatico por prefers-color-scheme, sem cores soltas", () => {
  for (const css of [CSS_APP, CSS_LANDING]) {
    assert.ok(css.includes(':root[data-tema="claro"]{'));
    assert.ok(/@media \(prefers-color-scheme:light\)\{:root\[data-tema="automatico"\]\{/.test(css));
    assert.ok(!/italic/.test(css), "sem itálico");
  }
  assert.ok(CSS_LANDING.includes(':root[data-tema="claro"] .sec-claro{color-scheme:dark;'), "a landing mantém a alternância nos dois temas");
  assert.ok(!/#121212|#FFFFFF/i.test(CSS_APP.replace(/--[a-z0-9-]+:[^;}]*/g, "")), "cor fixa fora dos tokens (painel)");
});

// ---- cookie e redirecionamento ----
test("caminhoInterno aceita so caminho interno simples", () => {
  for (const ok of ["/", "/inicio", "/clientes?q=ana", "/apresentacao"]) assert.equal(caminhoInterno(ok), ok);
  for (const ruim of ["//evil.com", "/\\evil.com", "https://evil.com", "http://127.0.0.1:4320/", "evil.com", "", "javascript:alert(1)", "/a\\b", "/a b", "/á", "/ensaios?q=João", "/Ā", "/☃", "/a\nb", "/\tevil", "/preferencias/tema", "/".padEnd(400, "a"), null, undefined, 3]) {
    assert.equal(caminhoInterno(ruim as string), null, String(ruim));
  }
});

test("temaDoPedido: lista fechada, valor estranho vira automatico", () => {
  const com = (c: string) => new Request("http://127.0.0.1:4320/", { headers: { cookie: c } });
  assert.equal(temaDoPedido(com("tema=claro")), "claro");
  assert.equal(temaDoPedido(com("sessao=abc; tema=escuro")), "escuro");
  assert.equal(temaDoPedido(com("tema=roxo")), "automatico");
  assert.equal(temaDoPedido(com("tema=<script>")), "automatico");
  assert.equal(temaDoPedido(new Request("http://127.0.0.1:4320/")), "automatico");
  assert.ok(ehTema("claro") && !ehTema("CLARO") && !ehTema(undefined));
});

test("POST /preferencias/tema: grava o cookie, redireciona 303 e nao mexe na sessao", async () => {
  const app = await montarApp();
  const r = await app.pedir("/preferencias/tema", { metodo: "POST", campos: { tema: "claro", voltar: "/configuracoes" } });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), "/configuracoes");
  const c = r.headers.get("set-cookie") ?? "";
  assert.ok(/^tema=claro; Path=\/; Max-Age=\d+; SameSite=Lax; HttpOnly$/.test(c), c);
  assert.ok(!/sessao/.test(c));
  for (const t of ["automatico", "escuro"]) assert.ok((await app.pedir("/preferencias/tema", { metodo: "POST", campos: { tema: t } })).headers.get("set-cookie")!.startsWith(`tema=${t};`));
});

test("valor fora da lista e ignorado: nenhum cookie gravado", async () => {
  const app = await montarApp();
  for (const v of ["roxo", "", "CLARO", "claro;Domain=evil.com", "claro\r\nSet-Cookie: x=1"]) {
    const r = await app.pedir("/preferencias/tema", { metodo: "POST", campos: { tema: v, voltar: "/inicio" } });
    assert.equal(r.status, 303, v);
    assert.equal(r.headers.get("set-cookie"), null, v);
    assert.equal(r.headers.get("location"), "/inicio");
  }
});

test("redirecionamento externo e recusado: cai na tela de origem (Referer) ou na raiz", async () => {
  const app = await montarApp();
  for (const v of ["https://evil.com", "//evil.com", "/\\evil.com", "http://127.0.0.1:4320/x", "javascript:alert(1)", "/clientes?q=João☃", "/Ā"]) {
    const r = await app.pedir("/preferencias/tema", { metodo: "POST", campos: { tema: "escuro", voltar: v } });
    assert.equal(r.status, 303);
    assert.equal(r.headers.get("location"), "/", v);
  }
  // sem "voltar": volta para a tela de onde veio (Referer do proprio site)
  const m = criarManipulador({ porta: PORTA, autenticacao: app.auth, banco: app.banco });
  const r = await m(new Request(`${ORIGEM}/preferencias/tema`, { method: "POST", headers: { host: `127.0.0.1:${PORTA}`, origin: ORIGEM, referer: `${ORIGEM}/clientes?q=ana`, "content-type": "application/x-www-form-urlencoded" }, body: "tema=claro" }));
  assert.equal(r.headers.get("location"), "/clientes?q=ana");
  const fora = await m(new Request(`${ORIGEM}/preferencias/tema`, { method: "POST", headers: { host: `127.0.0.1:${PORTA}`, origin: ORIGEM, referer: "https://evil.com/phish", "content-type": "application/x-www-form-urlencoded" }, body: "tema=claro" }));
  assert.equal(fora.headers.get("location"), "/");
});

test("POST sem origem valida: 403 e nenhum cookie; GET: 405", async () => {
  const app = await montarApp();
  for (const origin of [null, "https://evil.com", "null", "http://127.0.0.1:9999"]) {
    const r = await app.pedir("/preferencias/tema", { metodo: "POST", campos: { tema: "claro" }, origin });
    assert.equal(r.status, 403, String(origin));
    assert.equal(r.headers.get("set-cookie"), null);
  }
  assert.equal((await app.pedir("/preferencias/tema")).status, 405);
  assert.equal((await app.pedir("/preferencias/tema", { metodo: "POST", campos: { tema: "claro" }, tipo: "text/plain" })).status, 400);
});

test("o servidor escreve data-tema no <html> conforme o cookie (painel, login e landing), sem inline", async () => {
  const app = await montarApp();
  for (const caminho of ["/entrar", "/apresentacao"]) {
    for (const [cookie, esperado] of [[undefined, "automatico"], ["tema=claro", "claro"], ["tema=escuro", "escuro"], ["tema=lixo", "automatico"]] as const) {
      const h = await (await app.pedir(caminho, { cookie })).text();
      assert.ok(h.includes(`<html lang="pt-BR" data-tema="${esperado}">`), `${caminho} ${cookie}`);
      assert.ok(!/\sstyle=|<style|<script|\son[a-z]+=/i.test(h), "sem estilo nem script inline");
      assert.ok(h.includes('action="/preferencias/tema"'), `${caminho}: seletor de tema`);
    }
  }
  const inicio = await (await app.pedir("/inicio", { cookie: `${app.cookieA}; tema=claro` })).text();
  assert.ok(inicio.includes('<html lang="pt-BR" data-tema="claro">'));
  const cfg = await (await app.pedir("/configuracoes", { cookie: app.cookieA })).text();
  assert.ok(cfg.includes('id="tema"') && cfg.includes('name="tema" value="escuro"'), "seletor em Configurações");
  assert.ok(inicio.includes('href="/configuracoes#tema"'), "tema acessível pelo menu");
});

// ---- Voltar ----
test("toda tela de detalhe tem o link Voltar antes do titulo, apontando para a tela-mae", async () => {
  const app = await montarApp();
  const post = async (caminho: string, campos: Record<string, string>) => app.pedir(caminho, { metodo: "POST", cookie: app.cookieA, campos });
  const c = await post("/clientes/novo", { nome: "Cliente Voltar", whatsapp: "(11) 90000-0101" });
  const cid = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers.get("location")!)![1];
  const e = await post("/ensaios/novo", { cliente: cid, tipo: "gestante", data: "2027-03-10", hora: "09:00", duracao: "60", local: "estudio" });
  assert.equal(e.status, 303, "ensaio criado");
  const eid = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers.get("location")!)![1];
  const casos: [string, string, string][] = [
    [`/clientes/${cid}`, "Clientes", "/clientes"],
    [`/clientes/${cid}/editar`, "Ficha da cliente", `/clientes/${cid}`],
    [`/clientes/${cid}/arquivar`, "Ficha da cliente", `/clientes/${cid}`],
    [`/clientes/${cid}/saude`, "Ficha da cliente", `/clientes/${cid}`],
    [`/clientes/${cid}/consentimentos`, "Ficha da cliente", `/clientes/${cid}`],
    ["/clientes/novo", "Clientes", "/clientes"],
    [`/ensaios/${eid}`, "Agenda", "/agenda"],
    ["/ensaios/novo", "Agenda", "/agenda"],
    [`/ensaios/novo?cliente=${cid}`, "Ficha da cliente", `/clientes/${cid}`],
    [`/ensaios/${eid}/mensagem/confirmar`, "Ensaio", `/ensaios/${eid}`],
    [`/ensaios/${eid}/mensagem/lembrar`, "Ensaio", `/ensaios/${eid}`],
  ];
  for (const [caminho, rotulo, destino] of casos) {
    const r = await app.pedir(caminho, { cookie: app.cookieA });
    assert.equal(r.status, 200, caminho);
    const h = await r.text();
    const m = /<a class="voltar" href="([^"]+)"><svg[^>]*>.*?<\/svg><span>Voltar para ([^<]+)<\/span><\/a>/.exec(h);
    assert.ok(m, `${caminho}: sem link Voltar`);
    assert.equal(m[1], destino, caminho);
    assert.equal(m[2], rotulo, caminho);
    assert.ok(h.indexOf('class="voltar"') < h.indexOf("<h1"), `${caminho}: Voltar vem antes do titulo`);
    assert.ok(!/history\.back|<script|onclick/i.test(h));
    assert.equal((await app.pedir(destino, { cookie: app.cookieA })).status, 200, `${caminho}: destino ${destino} nao abre`);
  }
  // telas de primeiro nivel nao levam Voltar
  for (const topo of ["/inicio", "/agenda", "/clientes", "/configuracoes", "/auditoria"]) assert.ok(!(await (await app.pedir(topo, { cookie: app.cookieA })).text()).includes('class="voltar"'), topo);
});
