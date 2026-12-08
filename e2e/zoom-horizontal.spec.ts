// Zoom de 200% e celular na horizontal (TSK-0048): sem rolagem horizontal, sem acao perdida, sem alvo < 44 px.
// Zoom de 200% equivale a metade da largura em px CSS: 1280 -> 640, 1440 -> 720 (e 360 de largura para 720 de tela).
// Roda so em 2 perfis (Chromium desktop e WebKit/iPhone) para nao repetir os mesmos viewports 10 vezes.
import { test, expect, type Browser } from "@playwright/test";
import { acoesAlcancaveis, alvosPequenos, ANA, descobrir, entrarPelaTela, entrarPorApi, medirRolagem, telasPainel } from "./ajuda.ts";

const VIEWPORTS: [string, number, number][] = [
  ["zoom200-de-1280 (640x360)", 640, 360],
  ["zoom200-de-1440 (720x450)", 720, 450],
  ["zoom200-de-720 (360x400)", 360, 400],
  ["celular-horizontal iPhone 13 (844x390)", 844, 390],
  ["celular-horizontal Pixel 5 (851x393)", 851, 393],
  ["celular-horizontal iPhone SE (667x375)", 667, 375],
];

async function coletar(browser: Browser, w: number, h: number, mobile: boolean, userAgent?: string) {
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:4331", viewport: { width: w, height: h }, hasTouch: mobile, isMobile: mobile && browser.browserType().name() !== "firefox", userAgent, locale: "pt-BR" });
  const page = await ctx.newPage();
  const tela: Record<string, { sw: number; iw: number; acoes: string; pequenos: unknown[] }> = {};
  const medir = async (nome: string) => {
    const m = await medirRolagem(page);
    const a = await acoesAlcancaveis(page);
    tela[nome] = { sw: m.sw, iw: m.iw, acoes: JSON.stringify({ l: a.links, b: a.botoes, f: a.formularios }), pequenos: await alvosPequenos(page) };
  };
  await page.goto("/apresentacao"); await medir("landing");
  await page.goto("/entrar"); await medir("login");
  await entrarPelaTela(page, ANA);
  const api = await entrarPorApi(await page.evaluate(() => navigator.userAgent), ANA);
  const ids = await descobrir(api);
  await api.dispose();
  for (const [nome, rota] of telasPainel(ids)) {
    await page.goto(rota);
    await expect(page.locator("h1").first()).toBeVisible();
    await medir(nome);
  }
  await ctx.close();
  return tela;
}

test("zoom 200% e celular na horizontal: sem rolagem horizontal, sem acao perdida, sem alvo < 44 px", async ({ browser }, info) => {
  test.skip(!["desktop-chrome-1440", "iphone-13-390"].includes(info.project.name), "cobertura em 2 perfis");
  const mobile = info.project.name === "iphone-13-390";
  const ua = mobile ? (info.project.use.userAgent as string | undefined) : undefined;
  // referencia: tela cheia no mesmo navegador (as acoes alcancaveis precisam existir em todos os viewports)
  const ref = await coletar(browser, mobile ? 390 : 1440, mobile ? 844 : 900, mobile, ua);
  for (const [rotulo, w, h] of VIEWPORTS) {
    if (mobile && w < 640 && !rotulo.startsWith("celular")) continue;
    const t = await coletar(browser, w, h, mobile || rotulo.startsWith("celular"), ua);
    for (const [nome, r] of Object.entries(t)) {
      const id = `${info.project.name} ${rotulo} / ${nome}`;
      expect.soft(r.sw, `${id}: rolagem horizontal (scrollWidth ${r.sw} > ${r.iw})`).toBeLessThanOrEqual(r.iw);
      expect.soft(r.pequenos, `${id}: alvos < 44 px`).toEqual([]);
      // nenhuma acao se perde: tudo que o perfil de referencia alcanca (links, botoes, formularios) continua alcancavel
      const a = JSON.parse(r.acoes) as { l: string[]; b: string[]; f: string[] };
      const base = JSON.parse(ref[nome].acoes) as { l: string[]; b: string[]; f: string[] };
      for (const k of ["l", "b", "f"] as const) {
        const perdidas = base[k].filter((x) => !a[k].includes(x));
        expect.soft(perdidas, `${id}: acao(oes) perdida(s) [${k}]`).toEqual([]);
      }
    }
  }
});
