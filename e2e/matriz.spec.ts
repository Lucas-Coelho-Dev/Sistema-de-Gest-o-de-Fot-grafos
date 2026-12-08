// Matriz perfis x telas (TSK-0045): rolagem horizontal, capturas, erros de console, acoes alcancaveis e teclado.
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { acoesAlcancaveis, ANA, descobrir, entrarPelaTela, entrarPorApi, medirRolagem, telasPainel, vigiarErros } from "./ajuda.ts";

const RAIZ = join(import.meta.dirname, "..", "relatorios", "redesign", "multiplataforma");
export const PASTA_CAPTURAS = join(RAIZ, "capturas");
export const PASTA_DADOS = join(RAIZ, "dados");

test("todas as telas do perfil: sem rolagem horizontal, sem erros, acoes registradas", async ({ page }, info) => {
  mkdirSync(PASTA_CAPTURAS, { recursive: true });
  mkdirSync(PASTA_DADOS, { recursive: true });
  const perfil = info.project.name;
  const erros = vigiarErros(page);
  const saida: { perfil: string; viewport: unknown; userAgent: string; telas: Record<string, { sw: number; iw: number; ok: boolean; acoes: unknown; menorAlvoPx: number | null; alvosPequenos: number }>; foco: unknown; menuMais: unknown; erros: string[] } =
    { perfil, viewport: info.project.use.viewport, userAgent: "", telas: {}, foco: null, menuMais: null, erros };
  const toque = !!info.project.use.hasTouch;
  const capturar = async (nome: string) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(PASTA_CAPTURAS, `${nome}-${perfil}.jpg`), type: "jpeg", quality: 72 });
  };
  const medir = async (nome: string) => {
    const m = await medirRolagem(page);
    // alvos de toque: elementos interativos visiveis (informativo; a regra de aceite desta tarefa e a rolagem e a paridade)
    const alvos = await page.evaluate(() => {
      const el = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")].filter((e) => {
        const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 0 && b.height > 0 && cs.visibility !== "hidden";
      }).filter((e) => !e.closest("p, li.texto, .prosa") || e.matches("button, input, summary"));
      const menor = el.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height));
      return { menor: menor.length ? Math.round(Math.min(...menor)) : null, pequenos: menor.filter((v) => v < 44).length };
    });
    saida.telas[nome] = { sw: m.sw, iw: m.iw, ok: m.sw <= m.iw, acoes: await acoesAlcancaveis(page), menorAlvoPx: alvos.menor, alvosPequenos: alvos.pequenos };
    expect.soft(m.sw, `${perfil}/${nome}: rolagem horizontal (scrollWidth ${m.sw} > innerWidth ${m.iw})`).toBeLessThanOrEqual(m.iw);
  };
  saida.userAgent = await page.evaluate(() => navigator.userAgent);

  // landing e login (sem sessao)
  await page.goto("/apresentacao"); await capturar("landing"); await medir("landing");
  await page.goto("/entrar"); await capturar("login"); await medir("login");

  // teclado (so onde ha teclado fisico): Tab leva o foco a um controle com indicador visivel
  if (!toque) {
    await page.keyboard.press("Tab");
    saida.foco = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || a === document.body) return { ok: false };
      const cs = getComputedStyle(a);
      const visivel = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow !== "none");
      return { ok: true, elemento: a.tagName.toLowerCase(), indicadorVisivel: visivel };
    });
    expect.soft((saida.foco as { ok: boolean }).ok, `${perfil}: Tab nao moveu o foco`).toBe(true);
  }

  // tela logada
  await entrarPelaTela(page, ANA);
  const api = await entrarPorApi(await page.evaluate(() => navigator.userAgent), ANA);
  const ids = await descobrir(api);
  await api.dispose();
  for (const [nome, rota] of telasPainel(ids)) {
    await page.goto(rota);
    await expect(page.locator("h1").first()).toBeVisible();
    await capturar(nome);
    await medir(nome);
  }

  // menu "Mais" no celular: abrir de verdade (toque/clique) e conferir que os destinos ficam alcancaveis
  await page.goto("/inicio");
  const resumo = page.locator(".nav summary");
  if (await resumo.isVisible()) {
    await resumo.click();
    const abertos = await page.locator(".nav details[open] a[href]").evaluateAll((as) => as.filter((a) => a.getBoundingClientRect().width > 0).map((a) => a.getAttribute("href")));
    saida.menuMais = { aberto: true, destinos: abertos };
    expect.soft(abertos.length, `${perfil}: menu Mais abriu sem destinos`).toBeGreaterThan(0);
    await capturar("menu-mais");
  } else {
    saida.menuMais = { aberto: false, motivo: "sem botao Mais neste perfil (menu lateral ou trilho)" };
  }

  writeFileSync(join(PASTA_DADOS, `${perfil}.json`), JSON.stringify(saida, null, 2));
  expect.soft(erros, `${perfil}: erros de console/rede`).toEqual([]);
});
