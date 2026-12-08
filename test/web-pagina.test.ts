import { TOKENS_CLAROS, TOKENS_ESCUROS } from "../src/web/tokens.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { html, bruto, escapar } from "../src/web/html.ts";
import { pagina, paginaSimples, alerta, campoTexto, botao, cartao } from "../src/web/pagina.ts";
import { formatarData, formatarDataHora, formatarMoeda } from "../src/web/formatar.ts";
import { CSP, CABECALHOS_HTML } from "../src/web/seguranca.ts";
import { CSS_APP } from "../src/web/estilos.ts";
import { paginaExemplo } from "../src/web/exemplo.ts";
import { criarManipulador } from "../src/nucleo/manipulador.ts";

const XSS = [
  `<script>alert(1)</script>`,
  `"><img src=x onerror=alert(1)>`,
  `' onmouseover='alert(1)`,
  `<svg/onload=alert(1)>`,
  "`javascript:alert(1)`",
  `</title><script>alert(1)</script>`,
];

test("escapar troca os caracteres perigosos", () => {
  assert.equal(escapar(`<a href="x">&'\``), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&#96;");
});

test("html`` escapa por padrao e nao escapa duas vezes o que e bruto", () => {
  for (const x of XSS) {
    const s = html`<p>${x}</p>`.valor;
    assert.ok(!/<script|<img|<svg/i.test(s), s);
  }
  assert.equal(html`<b>${bruto("<i>ok</i>")}</b>`.valor, "<b><i>ok</i></b>");
  assert.equal(html`${[html`<li>${"<x>"}</li>`, "a&b"]}`.valor, "<li>&lt;x&gt;</li>a&amp;b");
  assert.equal(html`${null}${undefined}${false}${0}`.valor, "0");
});

test("objeto falso nao vira HTML seguro", () => {
  const falso = JSON.parse('{"valor":"<script>alert(1)</script>"}');
  assert.ok(!html`${falso}`.valor.includes("<script>"));
});

test("pagina escapa titulo, estudio, data, conteudo textual e componentes", () => {
  for (const x of XSS) {
    const p = pagina({
      titulo: x, estudio: x, dataTexto: x,
      conteudo: html`${alerta("error", x, x)}${campoTexto({ id: "n", nome: "n", rotulo: x, valor: x, erro: x, dica: x })}${botao(x, "/x")}${cartao(x, x)}`,
    });
    // unico <svg> permitido: o icone local do sprite (markup fixo gerado por icone()); qualquer outro continua reprovando
    const semIcones = p.replace(/<svg class="ico" aria-hidden="true" focusable="false"><use href="\/assets\/icones\.svg#[a-z0-9]+"\/><\/svg>/g, "");
    assert.ok(!/<script|<img|<svg/i.test(semIcones), p);
    assert.ok(!p.includes(x), "payload cru na pagina");
    assert.ok(p.includes(escapar(x)), "payload escapado ausente");
  }
  const s = paginaSimples(XSS[0], html`<p>${XSS[1]}</p>`);
  assert.ok(!s.includes("<script>"));
});

test("atributos: aspas do valor nao saem do atributo", () => {
  const s = campoTexto({ id: "n", nome: "n", rotulo: "Nome", valor: `" autofocus onfocus="alert(1)` }).valor;
  assert.ok(s.includes('value="&quot; autofocus onfocus=&quot;alert(1)"'));
  assert.ok(!s.includes('" autofocus'));
});

test("pagina: navegacao, idioma pt-BR, item atual e itens em breve sem link", () => {
  const p = pagina({ titulo: "Início", estudio: "Estúdio", ativo: "clientes", conteudo: html`<h1>x</h1>` });
  assert.ok(p.includes('<html lang="pt-BR" data-tema="automatico">'));
  assert.ok(p.includes('<nav class="nav" aria-label="Principal">'));
  assert.match(p, /<a href="\/clientes" aria-current="page"><svg class="ico"[^>]*><use href="\/assets\/icones\.svg#clientes"\/><\/svg><span>Clientes<\/span><\/a>/);
  assert.equal((p.match(/aria-current/g) ?? []).length, 1);
  assert.match(p, /<li class="soon"><svg class="ico"[^>]*><use href="\/assets\/icones\.svg#financeiro"\/><\/svg><span>Financeiro \(em breve\)<\/span><\/li>/);
  assert.ok(!/<a[^>]*>[^<]*(?:<svg[^>]*><use[^>]*><\/svg>)?<span>Financeiro/.test(p), "item em breve nao e link");
  // menu "Mais" do celular: mesmos destinos (historico e sair), sem segundo aria-current
  assert.ok(p.includes('<li class="nav-mais"><details><summary>') && (p.match(/href="\/auditoria"/g) ?? []).length === 2 && (p.match(/href="\/sair"/g) ?? []).length === 2);
  assert.ok(p.includes('name="theme-color"') && p.includes("viewport-fit=cover") && p.includes('name="color-scheme"'));
  assert.ok(p.includes('class="skip" href="#main"'));
  assert.ok(p.includes('name="viewport"'));
});

test("formatarData dd/mm/aaaa", () => {
  assert.equal(formatarData("2026-12-07"), "07/12/2026");
  assert.equal(formatarData("2026-12-07T23:59:00Z"), "07/12/2026");
  assert.equal(formatarData(new Date(Date.UTC(2026, 0, 5, 12))), "05/01/2026");
  // sempre America/Sao_Paulo (UTC-3)
  assert.equal(formatarData("2026-12-08T01:00Z"), "07/12/2026");
  assert.equal(formatarData("2026-12-08T01:00:00.000Z"), "07/12/2026");
  assert.equal(formatarData("2026-12-08T01:00:00+00:00"), "07/12/2026");
  assert.equal(formatarData(new Date("2026-12-08T01:00:00Z")), "07/12/2026");
  assert.equal(formatarData("2026-12-08T03:00:00Z"), "08/12/2026");
  assert.equal(formatarData("2026-02-30"), "");
  assert.equal(formatarData("07/12/2026"), "");
  assert.equal(formatarData("lixo"), "");
  assert.equal(formatarData(new Date("x")), "");
});

test("href: recusa javascript:/data:/vbscript: e aceita relativo, http(s) e wa.me", () => {
  for (const h of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\tscript:alert(1)", "java\nscript:alert(1)", "data:text/html,<b>", "vbscript:msgbox(1)", "//evil.example", "/\\evil.example", "file:///c:/x", "mailto:a@b.c", "", "   "]) {
    assert.throws(() => botao("x", h), RangeError, JSON.stringify(h));
  }
  for (const h of ["/clientes", "/clientes/1?x=1#a", "clientes/1", "#main", "http://127.0.0.1:4317/x", "https://exemplo.com.br/a", "https://wa.me/5511999999999?text=Ol%C3%A1"]) {
    assert.ok(botao("x", h).valor.includes(`href="${escapar(h)}"`), h);
  }
});

test("tipo, variante e id fora da lista sao recusados", () => {
  assert.throws(() => botao("x", "/a", "primary" as never), RangeError);
  assert.throws(() => botao("x", "/a", 'x" onclick="y' as never), RangeError);
  assert.throws(() => alerta("critical" as never, "t"), RangeError);
  assert.throws(() => alerta('x" onclick="y' as never, "t"), RangeError);
  assert.throws(() => campoTexto({ id: "n", nome: "n", rotulo: "r", tipo: "file" as never }), RangeError);
  for (const id of ['a" onfocus="x', "1abc", "", "a b", "<x>"]) {
    assert.throws(() => campoTexto({ id, nome: "n", rotulo: "r" }), RangeError, id);
  }
  assert.ok(campoTexto({ id: "nome-cliente_2", nome: "n", rotulo: "r", tipo: "tel" }).valor.includes('type="tel"'));
  assert.ok(alerta("warn", "t").valor.includes("alert-warn"));
});

test("formatarDataHora no fuso de Sao Paulo", () => {
  assert.equal(formatarDataHora("2026-12-07T15:30:00Z"), "07/12/2026 12:30");
  assert.equal(formatarDataHora("2026-12-08T02:00:00Z"), "07/12/2026 23:00");
  assert.equal(formatarDataHora("x"), "");
});

test("formatarMoeda em R$ com centavos inteiros", () => {
  assert.equal(formatarMoeda(123456), "R$ 1.234,56");
  assert.equal(formatarMoeda(0), "R$ 0,00");
  assert.equal(formatarMoeda(5), "R$ 0,05");
  assert.equal(formatarMoeda(100000000), "R$ 1.000.000,00");
  assert.equal(formatarMoeda(-1050), "-R$ 10,50");
  assert.throws(() => formatarMoeda(10.5), RangeError);
  assert.throws(() => formatarMoeda(NaN), RangeError);
});

test("CSP restritiva: sem unsafe-inline/eval, sem origem externa", () => {
  assert.ok(CSP.startsWith("default-src 'self'"));
  assert.ok(!/unsafe-inline|unsafe-eval|https?:|\*/.test(CSP));
  for (const d of ["object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"]) assert.ok(CSP.includes(d), d);
  assert.equal(CABECALHOS_HTML["content-security-policy"], CSP);
});

test("nenhum estilo inline, script ou manipulador de evento nas paginas", () => {
  for (const p of [paginaExemplo(), pagina({ titulo: "t", estudio: "e", conteudo: html`<p>x</p>` }), paginaSimples("t", html`<p>x</p>`)]) {
    assert.ok(!/\sstyle\s*=/i.test(p), "style=");
    assert.ok(!/<script|<style/i.test(p));
    assert.ok(!/\son[a-z]+\s*=/i.test(p));
    assert.ok(!/javascript:/i.test(p));
  }
});

// contraste WCAG
function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const razao = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test("foco dentro do menu tem contraste >= 3:1 nos dois temas (usa o token de foco)", () => {
  assert.ok(/\.nav :focus-visible\{outline:3px solid var\(--focus\)/.test(CSS_APP), "regra de foco do menu ausente");
  assert.ok(razao(TOKENS_ESCUROS["focus"], TOKENS_ESCUROS["nav-bg"]) >= 3);
  assert.ok(razao(TOKENS_CLAROS["focus"], "#FFFFFF") >= 3); // fundo do menu claro: branco quase opaco (96%)
});

test("CSS sem recurso externo e com regras contra rolagem horizontal em 360 px", () => {
  assert.ok(!/@import|url\(\s*["']?https?:|\/\/[a-z]/i.test(CSS_APP.replace(/\/\*[\s\S]*?\*\//g, "")));
  assert.ok(/html,body\{max-width:100%;overflow-x:clip\}/.test(CSS_APP));
  assert.ok(/body\{[^}]*overflow-wrap:anywhere/.test(CSS_APP));
  assert.ok(/img,svg,video,canvas\{max-width:100%/.test(CSS_APP));
  assert.ok(/box-sizing:border-box/.test(CSS_APP));
  // nenhuma largura fixa (px) acima de 360 fora de media queries de computador
  const base = CSS_APP.split(/@media \(min-width:(?:600|900)px\)/)[0];
  assert.ok(!/(?<!max-|min-)width:\s*(3[6-9]\d|[4-9]\d\d|\d{4,})px/.test(base));
});

test("manipulador serve CSS e pagina de exemplo com cabecalhos de seguranca", async () => {
  const m = criarManipulador({ porta: 4320 });
  const h = { host: "127.0.0.1:4320" };
  const css = await m(new Request("http://127.0.0.1:4320/assets/app.css", { headers: h }));
  assert.equal(css.status, 200);
  assert.ok(css.headers.get("content-type")!.startsWith("text/css"));
  assert.equal(css.headers.get("x-content-type-options"), "nosniff");
  const pg = await m(new Request("http://127.0.0.1:4320/exemplo", { headers: h }));
  assert.equal(pg.status, 200);
  assert.equal(pg.headers.get("content-security-policy"), CSP);
  assert.ok((await pg.text()).includes("R$ 1.234,56"));
});
