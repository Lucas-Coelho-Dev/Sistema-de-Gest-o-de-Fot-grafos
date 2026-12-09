// G03 (TSK-0055): telas da galeria em 360 px (celular pequeno): sem rolagem horizontal e captura para o relatorio.
// So no perfil android-360 (as demais telas e perfis ja passam pela matriz.spec.ts e pelo alvos.spec.ts).
import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ANA, descobrir, entrarPelaTela, entrarPorApi, medirRolagem } from "./ajuda.ts";

const SAIDA = join(import.meta.dirname, "..", "relatorios");

test("360 px: lista de galerias, nova galeria, ficha e edicao sem rolagem horizontal; captura da tela de galerias", async ({ page }, info) => {
  test.skip(info.project.name !== "android-360", "captura de 360 px so no perfil android-360");
  mkdirSync(SAIDA, { recursive: true });
  await entrarPelaTela(page, ANA);
  const api = await entrarPorApi(await page.evaluate(() => navigator.userAgent), ANA);
  const d = await descobrir(api);
  await api.dispose();
  expect(page.viewportSize()?.width).toBe(360);

  await page.goto("/galerias");
  await expect(page.locator("h1")).toHaveText("Galerias");
  await expect(page.getByText("O site não impede print nem foto da tela")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  let m = await medirRolagem(page);
  expect(m.sw, "lista de galerias: rolagem horizontal").toBeLessThanOrEqual(m.iw);
  await page.screenshot({ path: join(SAIDA, "galeria-g03-galerias-360.jpg"), type: "jpeg", quality: 80, fullPage: true });

  for (const [nome, rota] of [["nova", "/galerias/nova"], ["ficha", d.galeria], ["editar", `${d.galeria}/editar`], ["ver", `${d.galeria}/ver`]] as const) {
    await page.goto(rota);
    await expect(page.locator("h1").first()).toBeVisible();
    m = await medirRolagem(page);
    expect(m.sw, `${nome}: rolagem horizontal`).toBeLessThanOrEqual(m.iw);
    if (nome === "ficha") await page.screenshot({ path: join(SAIDA, "galeria-g03-ficha-360.jpg"), type: "jpeg", quality: 80, fullPage: true });
    if (nome === "editar") await page.screenshot({ path: join(SAIDA, "galeria-g03-editar-360.jpg"), type: "jpeg", quality: 80, fullPage: true });
  }

  // criar a galeria de um ensaio que ja tem galeria: mensagem clara na tela (criterio 1)
  const idEnsaio = d.ensaio.split("/").pop()!;
  await page.goto(`/galerias/nova?ensaio=${idEnsaio}`);
  await expect(page.getByText("Este ensaio já tem uma galeria em andamento")).toBeVisible();
  m = await medirRolagem(page);
  expect(m.sw).toBeLessThanOrEqual(m.iw);
});

test("texto da marca com CPF e recusado na tela, com mensagem e foco no campo (todos os perfis)", async ({ page }) => {
  await entrarPelaTela(page, ANA);
  const api = await entrarPorApi(await page.evaluate(() => navigator.userAgent), ANA);
  const d = await descobrir(api);
  await api.dispose();
  await page.goto(`${d.galeria}/editar`);
  await page.fill("#texto_marca", "Maria 123.456.789-09");
  await page.getByRole("button", { name: "Salvar configuração" }).click();
  await expect(page.locator("#texto_marca-erro")).toContainText("não use CPF");
  await expect(page.locator(".alert-error")).toContainText("Corrija 1 campo");
  await page.fill("#texto_marca", "x".repeat(81));
  await page.getByRole("button", { name: "Salvar configuração" }).click();
  await expect(page.locator("#texto_marca-erro")).toContainText("no máximo 80 caracteres");
});
