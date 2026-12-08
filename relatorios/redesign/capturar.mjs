// Capturas e verificacoes do redesign (TSK-0041). Uso: PORTA=4325 npm start (em outro terminal) e depois: node relatorios/redesign/capturar.mjs
// Usuarios ficticios da semente (relatorios/e1.md). Chromium em 360 e 1440 px; WebKit em 390 e 820 px.
import { chromium, webkit } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = "http://127.0.0.1:4325";
const SAIDA = import.meta.dirname;
const EMAIL = "ana.ficticia@exemplo.test", SENHA = "Senha-Ficticia-A-123";
const CASOS = [
  { motor: chromium, nome: "chromium", largura: 360, altura: 780 },
  { motor: webkit, nome: "webkit", largura: 390, altura: 844 },
  { motor: webkit, nome: "webkit", largura: 820, altura: 1180 },
  { motor: chromium, nome: "chromium", largura: 1440, altura: 900 },
];
const resultado = { medidas: [], paridade: [], erros: [] };

async function entrar(page) {
  await page.goto(`${BASE}/entrar`);
  await page.fill("#email", EMAIL);
  await page.fill("#senha", SENHA);
  await Promise.all([page.waitForURL(/\/inicio/), page.click('button[type=submit]')]);
}

async function descobrir(page) {
  await page.goto(`${BASE}/clientes`);
  const cli = await page.$eval('a.row[href^="/clientes/"]', (a) => a.getAttribute("href"));
  await page.goto(`${BASE}/agenda?visao=semana`);
  const ens = await page.$$eval('a[href^="/ensaios/"]', (as) => as.map((a) => a.getAttribute("href")).find((h) => /^\/ensaios\/[0-9a-f-]{36}$/.test(h)));
  return { cli, ens };
}

/** links e botoes alcancaveis (visiveis; no celular abre o menu Mais antes) */
async function alcancaveis(page) {
  await page.evaluate(() => document.querySelectorAll(".nav details").forEach((d) => (d.open = true)));
  const r = await page.evaluate(() => {
    const vis = (el) => { const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return b.width > 0 && b.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
    const links = [...document.querySelectorAll("a[href]")].filter(vis).map((a) => a.getAttribute("href"));
    const botoes = [...document.querySelectorAll("button, input[type=submit]")].filter(vis).map((b) => (b.textContent || b.value || "").trim());
    const soon = [...document.querySelectorAll(".nav .soon")].filter(vis).map((x) => x.textContent.trim());
    return { links: [...new Set(links)].sort(), botoes: [...new Set(botoes)].sort(), soon: [...new Set(soon)].sort() };
  });
  await page.evaluate(() => document.querySelectorAll(".nav details").forEach((d) => (d.open = false)));
  return r;
}

const porCaso = {};
for (const c of CASOS) {
  const browser = await c.motor.launch();
  const ctx = await browser.newContext({ viewport: { width: c.largura, height: c.altura }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => resultado.erros.push(`${c.nome}-${c.largura}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Refused to apply a stylesheet/.test(m.text()) /* webkit: folha injetada pelo proprio screenshot do Playwright */) resultado.erros.push(`${c.nome}-${c.largura}: console: ${m.text().slice(0, 60)}`); });
  page.on("requestfailed", (r) => resultado.erros.push(`${c.nome}-${c.largura}: requisicao falhou ${r.url()}`));
  const pre = `${c.nome}-${c.largura}`;
  // 1) login (sem sessao)
  await page.goto(`${BASE}/entrar`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(SAIDA, `login-${pre}.png`) });
  await medir(page, "login", c);
  await entrar(page);
  const { cli, ens } = await descobrir(page);
  const telas = [
    ["inicio", "/inicio"], ["clientes", "/clientes"], ["clientes-novo", "/clientes/novo"], ["ficha", cli],
    ["saude", `${cli}/saude`], ["consentimentos", `${cli}/consentimentos`],
    ["ensaio", ens], ["ensaio-novo", "/ensaios/novo"],
    ["agenda-dia", "/agenda?visao=dia"], ["agenda-semana", "/agenda?visao=semana"], ["agenda-mes", "/agenda?visao=mes"],
    ["mensagem", `${ens}/mensagem/confirmar`], ["historico", "/auditoria"], ["configuracoes", "/configuracoes"],
  ];
  for (const [nome, rota] of telas) {
    await page.goto(`${BASE}${rota}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(SAIDA, `${nome}-${pre}.png`) });
    await medir(page, nome, c);
    (porCaso[pre] ??= {})[nome] = await alcancaveis(page);
  }
  // menu Mais aberto (celular)
  if (c.largura < 768) {
    await page.goto(`${BASE}/inicio`);
    await page.click(".nav summary");
    await page.screenshot({ path: join(SAIDA, `menu-mais-${pre}.png`) });
  }
  // fonte e glifos
  if (c.nome === "chromium" && c.largura === 1440) {
    await page.goto(`${BASE}/inicio`);
    resultado.fontes = await page.evaluate(async () => {
      await document.fonts.ready;
      const t = "Olá, ação, coração, não, você, gestação, órfã, Início, Configurações, Histórico, ÁÉÍÓÚÂÊÔÃÕÇ áéíóúâêôãõç";
      return {
        carregadas: [...document.fonts].filter((f) => f.status === "loaded").map((f) => `${f.family} ${f.style}`),
        sans: document.fonts.check('16px "Instrument Sans"', t), serif: document.fonts.check('16px "Instrument Serif"', t),
        h1: getComputedStyle(document.querySelector("h1")).fontFamily,
      };
    });
  }
  await browser.close();
}

async function medir(page, tela, c) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: window.innerWidth }));
  resultado.medidas.push({ tela, motor: c.nome, largura: c.largura, scrollWidth: Math.max(m.sw, m.bw), janela: m.iw, ok: Math.max(m.sw, m.bw) <= m.iw });
}

// paridade 360 x 1440 (chromium): mesmos links e botoes nas duas larguras
for (const tela of Object.keys(porCaso["chromium-360"])) {
  const a = porCaso["chromium-360"][tela], b = porCaso["chromium-1440"][tela];
  const dif = (x, y) => x.filter((v) => !y.includes(v));
  const falta360 = { links: dif(b.links, a.links), botoes: dif(b.botoes, a.botoes), soon: dif(b.soon, a.soon) };
  const falta1440 = { links: dif(a.links, b.links), botoes: dif(a.botoes, b.botoes), soon: dif(a.soon, b.soon) };
  resultado.paridade.push({ tela, links360: a.links.length, links1440: b.links.length, botoes360: a.botoes.length, botoes1440: b.botoes.length, falta360, falta1440,
    ok: Object.values(falta360).every((l) => l.length === 0) && Object.values(falta1440).every((l) => l.length === 0) });
}
resultado.resumo = {
  semRolagemHorizontal: resultado.medidas.every((m) => m.ok), medidas: resultado.medidas.length,
  paridadeOk: resultado.paridade.every((p) => p.ok), telasParidade: resultado.paridade.length, erros: resultado.erros.length,
};
writeFileSync(join(SAIDA, "resultado.json"), JSON.stringify(resultado, null, 2));
console.log(JSON.stringify(resultado.resumo), "\n", JSON.stringify(resultado.fontes), "\n", resultado.erros.slice(0, 10).join("\n"));
for (const p of resultado.paridade.filter((x) => !x.ok)) console.log("PARIDADE", JSON.stringify(p));
for (const m of resultado.medidas.filter((x) => !x.ok)) console.log("ROLAGEM", JSON.stringify(m));
