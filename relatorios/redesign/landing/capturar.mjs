// Capturas e medicoes da landing /apresentacao (TSK-0043). Pagina inteira. Chromium 360 e 1440; WebKit 390 e 820.
// Uso: WHATSAPP_CONTATO=<numero ficticio> PORTA=4332 npm start (outro terminal) e depois: node relatorios/redesign/landing/capturar.mjs
// O numero nao e lido nem gravado aqui: so a pagina servida o usa. Porta sempre em 127.0.0.1.
import { chromium, webkit } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = "http://127.0.0.1:4332";
const SAIDA = import.meta.dirname;
const CASOS = [
  { motor: chromium, nome: "chromium", largura: 360, altura: 780 },
  { motor: webkit, nome: "webkit", largura: 390, altura: 844 },
  { motor: webkit, nome: "webkit", largura: 820, altura: 1180 },
  { motor: chromium, nome: "chromium", largura: 1440, altura: 900 },
];
const resultado = { medidas: [], erros: [], externas: [] };
for (const c of CASOS) {
  const browser = await c.motor.launch();
  const ctx = await browser.newContext({ viewport: { width: c.largura, height: c.altura } });
  const page = await ctx.newPage();
  const pre = `${c.nome}-${c.largura}`;
  page.on("pageerror", (e) => resultado.erros.push(`${pre}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Refused to apply a stylesheet/.test(m.text())) resultado.erros.push(`${pre}: console: ${m.text().slice(0, 80)}`); });
  page.on("requestfailed", (r) => resultado.erros.push(`${pre}: requisicao falhou ${r.url()}`));
  page.on("request", (r) => { if (!r.url().startsWith(BASE) && !r.url().startsWith("data:")) resultado.externas.push(`${pre}: ${r.url()}`); });
  await page.goto(`${BASE}/apresentacao`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200); // fim da animacao de entrada
  // forca as imagens lazy a carregar antes da captura da pagina inteira
  await page.evaluate(async () => {
    for (const i of document.images) { i.loading = "eager"; i.decoding = "sync"; }
    await Promise.all([...document.images].map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = r; })).then(() => i.decode().catch(() => 0))));
    await new Promise((r) => setTimeout(r, 600));
  });
  const m = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, innerWidth: window.innerWidth,
    fontes: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "")),
    botoesWhatsapp: document.querySelectorAll('a[href^="https://wa.me/"]').length,
    imgsQuebradas: [...document.images].filter((i) => !i.naturalWidth).length,
    maisLargosQueATela: [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => `${e.tagName}.${e.className}`).slice(0, 5),
  }));
  resultado.medidas.push({ caso: pre, ...m, ok: m.scrollWidth <= m.innerWidth && m.bodyScrollWidth <= m.innerWidth });
  await page.screenshot({ path: join(SAIDA, `landing-${pre}.png`), fullPage: true });
  if (c.largura < 1000) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click(".menu summary");
    await page.screenshot({ path: join(SAIDA, `landing-menu-${pre}.png`) });
  }
  await browser.close();
}
writeFileSync(join(SAIDA, "resultado.json"), JSON.stringify(resultado, null, 2));
console.log(JSON.stringify(resultado, null, 2));
