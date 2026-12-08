// Capturas da TSK-0050 (R7b): landing, inicio, ficha, ensaio e Configuracoes (seletor) nos temas claro e escuro, em 360 e 1440 px.
// Uso: PORTA=4332 node relatorios/redesign/r7b/servidor.ts (outro terminal) e depois: PORTA=4332 node relatorios/redesign/r7b/capturar.mjs
import { chromium } from "@playwright/test";
import { join } from "node:path";
const BASE = `http://127.0.0.1:${process.env.PORTA ?? 4332}`;
const SAIDA = import.meta.dirname;
const USUARIA = { email: "ana.ficticia@exemplo.test", senha: "Senha-Ficticia-A-123" }; // semente ficticia
const browser = await chromium.launch();
const resultado = [];
for (const largura of [360, 1440]) {
  for (const tema of ["claro", "escuro"]) {
    // aparelho no tema oposto: a escolha explicita vence
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura === 360 ? 780 : 900 }, colorScheme: tema === "claro" ? "dark" : "light" });
    await ctx.addCookies([{ name: "tema", value: tema, url: BASE }]);
    const page = await ctx.newPage();
    const tirar = async (nome, cheia = false) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(900);
      await page.screenshot({ path: join(SAIDA, `${nome}-${tema}-${largura}.png`), fullPage: cheia });
      resultado.push({ nome, tema, largura, fundo: await page.evaluate(() => getComputedStyle(document.body).backgroundColor), dataTema: await page.evaluate(() => document.documentElement.dataset.tema) });
    };
    await page.goto(`${BASE}/apresentacao`);
    await page.evaluate(async () => { for (const i of document.images) { i.loading = "eager"; } await new Promise((r) => setTimeout(r, 800)); });
    await tirar("landing", true);
    await page.goto(`${BASE}/entrar`);
    await page.fill("#email", USUARIA.email);
    await page.fill("#senha", USUARIA.senha);
    await Promise.all([page.waitForURL(/\/inicio/), page.click("button[type=submit]")]);
    await tirar("inicio");
    await page.goto(`${BASE}/clientes`);
    const cli = await page.$eval('a.row[href^="/clientes/"]', (a) => a.getAttribute("href"));
    await page.goto(`${BASE}${cli}`);
    await tirar("ficha");
    const ens = await page.$eval('a.row[href^="/ensaios/"]', (a) => a.getAttribute("href"));
    await page.goto(`${BASE}${ens}`);
    await tirar("ensaio");
    await page.goto(`${BASE}/configuracoes#tema`);
    await tirar("configuracoes-tema");
    await ctx.close();
  }
}
await browser.close();
console.log(JSON.stringify(resultado, null, 1));
