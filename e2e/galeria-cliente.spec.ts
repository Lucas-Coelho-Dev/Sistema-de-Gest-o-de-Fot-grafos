// G07 (TSK-0059): fluxo COMPLETO da cliente em navegador real (Chromium) contra o servidor do e2e:
// abrir /g/<token> -> pagina intermediaria -> codigo errado -> codigo certo -> 303 -> /galeria (sem token), com os atributos do cookie,
// os cabecalhos e a revogacao com a galeria aberta. Roda so no perfil desktop-chrome-1440 (a cliente real usa celular, mas o comportamento
// de cookie/redirecionamento/historico e o mesmo; a paridade de telas fica nos specs de matriz). Estudio B (BIA), para nao alterar a
// lista de galerias do estudio A usada na paridade entre perfis.
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { BASE, BIA, entrarPelaTela } from "./ajuda.ts";
import { trioDeFoto } from "../test/jpeg-sintetico.ts";

const RELATORIOS = join(import.meta.dirname, "..", "relatorios");

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, info) => { test.skip(info.project.name !== "desktop-chrome-1440", "fluxo da cliente: perfil desktop-chrome-1440"); });

async function galeriaPublicada(page: Page, nome: string, data: string, titulo: string): Promise<string> {
  const post = (rota: string, form: Record<string, string>) => page.request.post(rota, { form, headers: { origin: BASE }, maxRedirects: 0 });
  const c = await post("/clientes/novo", { nome, whatsapp: "(11) 98877-6655", tipo: "familia" });
  const cliente = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers().location ?? "")![1];
  const e = await post("/ensaios/novo", { cliente, tipo: "familia", data, hora: "10:00", duracao: "60", local: "estudio", confirmar: "1" });
  const ensaio = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers().location ?? "")![1];
  const g = await post("/galerias/nova", { ensaio, titulo, texto_marca: `${nome} · #${ensaio.replace(/-/g, "").slice(0, 6).toUpperCase()}`, intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1" });
  expect(g.status()).toBe(303);
  const galeria = /\/galerias\/[0-9a-f-]{36}/.exec(g.headers().location ?? "")![0];
  // uma foto sintetica pelas rotas reais de envio
  const trio = trioDeFoto(3);
  const r = await page.request.post(`${galeria}/fotos`, { data: { nome: "IMG_0001.jpg", largura: trio.largura, altura: trio.altura, semente: 3, bytes: { alta: trio.alta.length, previa: trio.previa.length, miniatura: trio.miniatura.length } }, headers: { origin: BASE } });
  expect(r.status()).toBe(201);
  const fotoId = ((await r.json()) as { foto: { id: string } }).foto.id;
  for (const v of ["alta", "previa", "miniatura"] as const) {
    const p = await page.request.put(`${galeria}/fotos/${fotoId}/${v}`, { data: Buffer.from(trio[v]), headers: { origin: BASE, "content-type": "image/jpeg" } });
    expect(p.status(), `PUT ${v}`).toBe(200);
  }
  expect((await page.request.post(`${galeria}/fotos/${fotoId}/concluir`, { data: {}, headers: { origin: BASE } })).status()).toBe(200);
  const pub = await post(`${galeria}/publicar`, { confirmar_nome: nome });
  expect(pub.status()).toBe(303);
  return galeria;
}

test("fluxo completo da cliente: link -> pagina intermediaria -> codigo errado -> codigo certo -> 303 -> /galeria sem token; cookie e cabecalhos; revogar derruba", async ({ page, browser }) => {
  await entrarPelaTela(page, BIA);
  const galeria = await galeriaPublicada(page, "Helena Prado", "2027-05-10", "Familia Prado");
  // a fotografa gera o link pela tela (clique real) e le o link e o codigo
  await page.goto(galeria);
  await expect(page.getByRole("heading", { name: "Link da cliente" })).toBeVisible();
  await page.getByRole("button", { name: "Gerar link para a cliente" }).click();
  await expect(page.getByRole("heading", { name: "Link e código da galeria" })).toBeVisible();
  const link = await page.locator("#link-url").inputValue();
  const codigo = (await page.locator("#link-codigo").innerText()).trim();
  expect(link).toMatch(/^http:\/\/127\.0\.0\.1:4331\/g\/[A-Za-z0-9_-]{43}$/);
  expect(codigo).toMatch(/^\d{6}$/);
  const token = link.split("/g/")[1];
  // duas mensagens SEPARADAS para o WhatsApp (o sistema so monta o endereco)
  const waLinks = await page.locator('a[href^="https://wa.me/"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  expect(waLinks).toHaveLength(2);
  const textos = waLinks.map((h) => new URL(h).searchParams.get("text")!);
  expect(textos[0]).toContain(link);
  expect(textos[0]).not.toContain(codigo);
  expect(textos[1]).toContain(codigo);
  expect(textos[1]).not.toContain(token);
  mkdirSync(RELATORIOS, { recursive: true });

  // a cliente: navegador SEM nenhum cookie da fotografa
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  try {
    const cliente = await ctx.newPage();
    const erros: string[] = [];
    cliente.on("pageerror", (e) => erros.push(e.message));
    cliente.on("console", (m) => { if (m.type() === "error" && !/status of 401/.test(m.text())) erros.push(m.text()); }); // os 401 sao esperados (codigo errado e link cancelado)
    const abriu = await cliente.goto(link);
    expect(abriu!.status()).toBe(200);
    const h = abriu!.headers();
    expect(h["cache-control"]).toBe("no-store");
    expect(h["x-robots-tag"]).toMatch(/noindex/);
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["referrer-policy"]).toBe("origin");
    // pagina intermediaria: o simples ato de abrir NAO criou sessao (so o POST cria) e o token nao aparece no corpo da pagina
    await expect(cliente.getByRole("heading", { name: "Sua galeria de fotos" })).toBeVisible();
    expect(await cliente.content()).not.toContain(token);
    expect((await ctx.cookies()).filter((c) => c.name === "galeria_sessao")).toHaveLength(0);
    await cliente.screenshot({ path: join(RELATORIOS, "galeria-g07-link-da-cliente.jpg"), type: "jpeg", quality: 80 });

    // codigo errado: mensagem, nenhuma sessao
    await cliente.fill("#codigo", codigo === "000000" ? "111111" : "000000");
    await cliente.getByRole("button", { name: "Abrir a galeria" }).click();
    await expect(cliente.getByText("Código incorreto.")).toBeVisible();
    expect((await ctx.cookies()).filter((c) => c.name === "galeria_sessao")).toHaveLength(0);

    // codigo certo: 303 -> /galeria SEM token na barra de endereco
    await cliente.fill("#codigo", codigo);
    await Promise.all([cliente.waitForURL(`${BASE}/galeria`), cliente.getByRole("button", { name: "Abrir a galeria" }).click()]);
    expect(cliente.url()).toBe(`${BASE}/galeria`);
    expect(cliente.url()).not.toContain(token);
    await expect(cliente.getByRole("heading", { name: "Familia Prado" })).toBeVisible(); // G09: o titulo vem da API v1
    await expect(cliente.locator(".gal-item")).toHaveCount(1);
    await cliente.screenshot({ path: join(RELATORIOS, "galeria-g07-galeria-aberta.jpg"), type: "jpeg", quality: 80 });

    // atributos do cookie no navegador real
    const cookies = (await ctx.cookies()).filter((c) => c.name === "galeria_sessao");
    expect(cookies).toHaveLength(1);
    const c = cookies[0];
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe("Lax");
    expect(c.path).toBe("/");
    expect(c.secure).toBe(false); // http local; a Fase 2 liga o Secure
    const dias = (c.expires - Date.now() / 1000) / 86400;
    expect(dias).toBeGreaterThan(6.9);
    expect(dias).toBeLessThanOrEqual(7.01);
    // JavaScript da pagina nao enxerga o cookie (HttpOnly)
    expect(await cliente.evaluate(() => document.cookie)).not.toContain("galeria_sessao");
    expect((await ctx.cookies()).some((x) => x.name === "sessao"), "nenhum cookie da fotografa neste navegador").toBe(false);

    // LIMITE CONHECIDO (documentado): o endereco /g/<token> continua no historico do navegador; a mitigacao e a validade (30 dias) e a revogacao
    const historico = await ctx.newPage();
    await historico.goto(link);
    await historico.goto("/galeria");
    await historico.goBack();
    expect(historico.url()).toBe(link);
    await historico.close();

    // revogar COM a galeria aberta: a proxima requisicao da cliente e recusada
    await page.goto(galeria);
    await page.getByRole("button", { name: "Cancelar o link" }).click();
    await expect(page.getByText("Link cancelado.", { exact: true })).toBeVisible();
    const depois = await cliente.reload();
    expect(depois!.status()).toBe(401);
    await expect(cliente.getByRole("heading", { name: "Link indisponível" })).toBeVisible();
    expect((await ctx.cookies()).filter((x) => x.name === "galeria_sessao")).toHaveLength(0);
    expect(erros, `erros no navegador: ${erros.join(" | ")}`).toEqual([]);
  } finally { await ctx.close(); }
});
