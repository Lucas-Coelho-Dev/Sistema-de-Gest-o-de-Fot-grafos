// Gera as telas de exemplo da landing (TSK-0043) a partir das telas REAIS com a semente de dados ficticios.
// Uso: PORTA=4331 npm start (outro terminal) e depois: node relatorios/redesign/landing/gerar-mockups.mjs
import { chromium } from "@playwright/test";
import { join } from "node:path";
const BASE = "http://127.0.0.1:4331";
const SAIDA = join(import.meta.dirname, "..", "..", "..", "src", "web", "assets", "landing");
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1200, height: 760 } })).newPage();
await page.goto(`${BASE}/entrar`);
await page.fill("#email", "ana.ficticia@exemplo.test");
await page.fill("#senha", "Senha-Ficticia-A-123");
await Promise.all([page.waitForURL(/\/inicio/), page.click("button[type=submit]")]);
await page.goto(`${BASE}/clientes`);
const cli = await page.$eval('a.row[href^="/clientes/"]', (a) => a.getAttribute("href"));
await page.goto(`${BASE}/agenda?visao=semana`);
const ens = await page.$$eval('a[href^="/ensaios/"]', (as) => as.map((a) => a.getAttribute("href")).find((h) => /^\/ensaios\/[0-9a-f-]{36}$/.test(h)));
const telas = { inicio: "/inicio", ficha: cli, agenda: "/agenda?visao=semana", mensagem: `${ens}/mensagem/confirmar` };
for (const [nome, rota] of Object.entries(telas)) {
  await page.goto(`${BASE}${rota}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(SAIDA, `${nome}.jpg`), type: "jpeg", quality: 68, clip: { x: 0, y: 0, width: 1200, height: nome === "mensagem" ? 400 : 760 } });
}
await browser.close();
