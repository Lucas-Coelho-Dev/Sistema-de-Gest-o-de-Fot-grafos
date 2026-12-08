// Alvos de toque >= 44 px (TSK-0048): REPROVA se houver alvo interativo menor, em todas as telas e perfis.
// Excecoes justificadas e listadas em alvosPequenos() (e/ou relatorios/redesign/refino.md).
// ALVOS_LISTAR=1 grava a lista por tela em relatorios/redesign/refino-dados/<perfil>.json (modo diagnostico, nao reprova).
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { alvosPequenos, ANA, descobrir, entrarPelaTela, entrarPorApi, telasPainel } from "./ajuda.ts";

const SAIDA = join(import.meta.dirname, "..", "relatorios", "redesign", "refino-dados");

test("nenhum alvo interativo abaixo de 44 px em nenhuma tela", async ({ page }, info) => {
  const perfil = info.project.name;
  const achados: Record<string, unknown[]> = {};
  const medir = async (nome: string) => { achados[nome] = await alvosPequenos(page); };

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
  if (process.env.ALVOS_LISTAR) {
    mkdirSync(SAIDA, { recursive: true });
    writeFileSync(join(SAIDA, `${perfil}.json`), JSON.stringify(achados, null, 1));
    return;
  }
  for (const [tela, lista] of Object.entries(achados)) {
    expect.soft(lista, `${perfil}/${tela}: alvos < 44 px`).toEqual([]);
  }
});
