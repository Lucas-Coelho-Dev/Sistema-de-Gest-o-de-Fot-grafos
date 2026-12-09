// R7b (TSK-0050): "Voltar" em toda tela de detalhe e seletor de tema, em todos os perfis (360 e 1440 px inclusos).
import { test, expect } from "@playwright/test";
import { ANA, descobrir, entrarPelaTela, entrarPorApi, medirRolagem } from "./ajuda.ts";

test("toda rota de detalhe tem o link Voltar visivel, antes do titulo, com alvo >= 44 px e destino valido", async ({ page }) => {
  await entrarPelaTela(page, ANA);
  const api = await entrarPorApi(await page.evaluate(() => navigator.userAgent), ANA);
  const d = await descobrir(api);
  await api.dispose();
  const rotas = [d.cliente, `${d.cliente}/editar`, `${d.cliente}/arquivar`, `${d.cliente}/saude`, `${d.cliente}/consentimentos`, "/clientes/novo",
    d.ensaio, "/ensaios/novo", `/ensaios/novo?cliente=${d.cliente.split("/").pop()}`, `${d.ensaio}/mensagem/confirmar`, `${d.ensaio}/mensagem/lembrar`,
    "/galerias/nova", d.galeria, `${d.galeria}/editar`, `${d.galeria}/ver`];
  for (const rota of rotas) {
    await page.goto(rota);
    const voltar = page.locator("main a.voltar");
    await expect(voltar, rota).toBeVisible();
    await expect(voltar, rota).toContainText("Voltar para");
    const caixa = await voltar.boundingBox();
    expect(caixa!.height, `${rota}: altura do alvo`).toBeGreaterThanOrEqual(44);
    expect(caixa!.width, `${rota}: largura do alvo`).toBeGreaterThanOrEqual(44);
    // antes do titulo
    const yTitulo = (await page.locator("main h1").first().boundingBox())!.y;
    expect(caixa!.y, `${rota}: Voltar acima do titulo`).toBeLessThan(yTitulo);
    // sem rolagem horizontal
    const m = await medirRolagem(page);
    expect(m.sw, `${rota}: rolagem horizontal`).toBeLessThanOrEqual(m.iw);
    // aponta para rota valida: o link real abre uma tela (200) com titulo
    const href = (await voltar.getAttribute("href"))!;
    expect(href, rota).toMatch(/^\/(?!\/)/);
    const r = await page.request.get(href);
    expect(r.status(), `${rota}: destino ${href}`).toBe(200);
  }
  // e o clique funciona (link real): ensaio -> Agenda; ficha -> Clientes
  await page.goto(d.ensaio);
  await page.locator("main a.voltar").click();
  await expect(page).toHaveURL(/\/agenda$/);
  await page.goto(d.cliente);
  await page.locator("main a.voltar").click();
  await expect(page).toHaveURL(/\/clientes$/);
});

test("tema: escolher Claro e Escuro pelo formulario muda a pagina, persiste e vale no login e na landing", async ({ page, context }) => {
  const fundo = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  // Automatico segue o aparelho
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/entrar");
  await expect(page.locator("html")).toHaveAttribute("data-tema", "automatico");
  expect(await fundo()).toBe("rgb(18, 18, 18)");
  await page.emulateMedia({ colorScheme: "light" });
  expect(await fundo()).toBe("rgb(242, 242, 242)");
  // Escuro explicito ganha do aparelho claro
  await page.getByRole("button", { name: /^Escuro/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "escuro");
  expect(await fundo()).toBe("rgb(18, 18, 18)");
  const cookie = (await context.cookies()).find((c) => c.name === "tema")!;
  expect(cookie.value).toBe("escuro");
  // SameSite=Lax conferido no teste unitario (o WebKit informa "None" para Lax pela API de cookies)
  // Claro explicito ganha do aparelho escuro
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByRole("button", { name: /^Claro/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "claro");
  expect(await fundo()).toBe("rgb(242, 242, 242)");
  await expect(page).toHaveURL(/\/entrar$/); // volta para a tela de onde veio
  // landing e painel respeitam a escolha
  await page.goto("/apresentacao");
  await expect(page.locator("html")).toHaveAttribute("data-tema", "claro");
  expect(await fundo()).toBe("rgb(242, 242, 242)");
  await entrarPelaTela(page, ANA);
  await expect(page.locator("html")).toHaveAttribute("data-tema", "claro");
  expect(await fundo()).toBe("rgb(242, 242, 242)");
  // Configuracoes: seletor, e o menu leva a ele
  await page.goto("/configuracoes");
  await expect(page.locator("#tema")).toBeVisible();
  await page.getByRole("button", { name: /^Escuro/ }).click();
  await expect(page).toHaveURL(/\/configuracoes$/);
  await expect(page.locator("html")).toHaveAttribute("data-tema", "escuro");
  await page.goto("/inicio");
  const resumo = page.locator(".nav summary");
  if (await resumo.isVisible()) await resumo.click();
  const linkTema = page.locator('.nav a[href="/configuracoes#tema"]:visible');
  await expect(linkTema).toHaveCount(1);
  await linkTema.click();
  await expect(page).toHaveURL(/\/configuracoes#tema$/);
  await expect(page.locator("#tema")).toBeVisible();
});
