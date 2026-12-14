// G12 (TSK-0064): entrega em alta em navegador real (Chromium) contra o servidor do e2e (porta 4331): painel da fotografa (marcar, liberar com
// "pagamento conferido", substituir a alta, prazo) e a pagina de entrega da cliente (360 px e computador): download individual e "Baixar todas"
// uma a uma, sem ZIP, link novo a cada clique. Capturas em relatorios/. Dados 100% ficticios; fotos desenhadas no canvas.
// Roda so no perfil desktop-chrome-1440 (a cliente usa contextos proprios de 360 px e 1440 px).
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { BASE, BIA, entrarPelaTela } from "./ajuda.ts";

const RELATORIOS = join(import.meta.dirname, "..", "relatorios");
test.describe.configure({ mode: "serial" });
test.beforeEach(({}, info) => { test.skip(info.project.name !== "desktop-chrome-1440", "fluxo da entrega: perfil desktop-chrome-1440"); });

async function jpeg(page: Page, n: number, w: number, h: number, q: number): Promise<Buffer> {
  const b64 = await page.evaluate(async ({ n, w, h, q }) => new Promise<string>((ok) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!;
    const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${(n * 67) % 360},35%,72%)`); g.addColorStop(1, `hsl(${(n * 67 + 50) % 360},45%,32%)`);
    x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = "rgba(255,255,255,.55)"; x.beginPath(); x.arc(w * (0.25 + 0.1 * n), h * 0.45, h * 0.22, 0, Math.PI * 2); x.fill();
    c.toBlob((b) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(",")[1]); f.readAsDataURL(b!); }, "image/jpeg", q);
  }), { n, w, h, q });
  return Buffer.from(b64, "base64");
}

test("entrega em alta: painel (marcar, liberar, substituir a alta, prazo) e cliente (360 px e computador, baixar uma foto e todas, sem ZIP)", async ({ page, browser }) => {
  test.setTimeout(300_000);
  mkdirSync(RELATORIOS, { recursive: true });
  await entrarPelaTela(page, BIA);
  const nome = "Camila Duarte";
  const post = (rota: string, form: Record<string, string>) => page.request.post(rota, { form, headers: { origin: BASE }, maxRedirects: 0 });
  const c = await post("/clientes/novo", { nome, whatsapp: "(11) 98877-1122", tipo: "familia" });
  const cliente = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers().location ?? "")![1];
  const e = await post("/ensaios/novo", { cliente, tipo: "familia", data: "2027-07-10", hora: "10:00", duracao: "60", local: "estudio", confirmar: "1" });
  const ensaio = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers().location ?? "")![1];
  const g = await post("/galerias/nova", { ensaio, titulo: "Familia Duarte", texto_marca: `${nome} · #${ensaio.replace(/-/g, "").slice(0, 6).toUpperCase()}`, intensidade: "40", limite_previas: "60", limite_finais: "3", previas_dias: "90", exige_codigo: "1" });
  expect(g.status()).toBe(303);
  const galeria = /\/galerias\/[0-9a-f-]{36}/.exec(g.headers().location ?? "")![0];
  const fotos: string[] = [];
  for (let i = 1; i <= 3; i++) {
    const b = { alta: await jpeg(page, i, 1800, 1200, 0.85), previa: await jpeg(page, i, 1536, 1024, 0.7), miniatura: await jpeg(page, i, 400, 267, 0.6) };
    const r = await page.request.post(`${galeria}/fotos`, { data: { nome: `DSC_${String(i).padStart(4, "0")}.jpg`, largura: 1536, altura: 1024, semente: i, bytes: { alta: b.alta.length, previa: b.previa.length, miniatura: b.miniatura.length } }, headers: { origin: BASE } });
    expect(r.status(), await r.text()).toBe(201);
    const fotoId = ((await r.json()) as { foto: { id: string } }).foto.id;
    for (const v of ["alta", "previa", "miniatura"] as const) expect((await page.request.put(`${galeria}/fotos/${fotoId}/${v}`, { data: b[v], headers: { origin: BASE, "content-type": "image/jpeg" } })).status()).toBe(200);
    expect((await page.request.post(`${galeria}/fotos/${fotoId}/concluir`, { data: {}, headers: { origin: BASE } })).status()).toBe(200);
    fotos.push(fotoId);
  }
  expect((await post(`${galeria}/publicar`, { confirmar_nome: nome })).status()).toBe(303);
  await page.goto(galeria);
  await page.getByRole("button", { name: "Gerar link para a cliente" }).click();
  const link = await page.locator("#link-url").inputValue();
  const codigo = (await page.locator("#link-codigo").innerText()).trim();

  // ---- painel: antes da liberacao ----
  await page.goto(`${galeria}/entrega`);
  await expect(page.getByRole("heading", { name: "Entrega das fotos finais" })).toBeVisible();
  await expect(page.locator("#h-sit")).toBeVisible();
  await expect(page.getByText("Ainda não liberada", { exact: false }).first()).toBeVisible();
  await expect(page.locator("#entrega-fotos li")).toHaveCount(3);
  await page.screenshot({ path: join(RELATORIOS, "galeria-g12-entrega-painel-antes.jpg"), type: "jpeg", quality: 80, fullPage: true });
  // liberar SEM a confirmacao: a propria tela recusa (campo obrigatorio) e o servidor tambem
  const semConf = await page.request.post(`${galeria}/entrega/liberar`, { form: { dias: "20" }, headers: { origin: BASE }, maxRedirects: 0 });
  expect(semConf.status()).toBe(400);
  // marcar duas fotos (a 3a fica de fora)
  await page.locator(`#ent-${fotos[0]}`).check();
  await page.locator(`#ent-${fotos[1]}`).check();
  await Promise.all([page.waitForURL(/ok=marcada/), page.getByRole("button", { name: "Salvar marcação" }).click()]);
  await expect(page.locator("#entrega-contagem")).toContainText("2 de 3 fotos marcadas");
  // substituir a alta da 1a foto pela versao editada (outro arquivo)
  const editada = await jpeg(page, 9, 1800, 1200, 0.5);
  await expect(page.locator(".subst-botao").first()).toBeVisible();
  const antesTxt = await page.locator("#entrega-fotos li").first().locator("p.muted.small").first().innerText();
  const put = page.waitForResponse((r) => r.url().includes("/alta-nova") && r.request().method() === "PUT");
  await page.locator(".subst-arquivo").first().setInputFiles({ name: "editada.jpg", mimeType: "image/jpeg", buffer: editada });
  expect((await put).status()).toBe(200);
  await page.waitForLoadState("load");
  await expect(page.locator("#entrega-fotos li").first().locator("p.muted.small").first()).not.toHaveText(antesTxt, { timeout: 20_000 });
  // liberar com a confirmacao
  await page.locator("#dias").fill("2"); // prazo curto de proposito: o Inicio mostra o aviso urgente (G13)
  await page.locator("#pagamento_conferido").check();
  await Promise.all([page.waitForURL(/ok=liberada/), page.getByRole("button", { name: "Liberar entrega" }).click()]);
  await expect(page.getByText("Entrega liberada.", { exact: false }).first()).toBeVisible();
  await expect(page.locator("#entrega-prazo")).toContainText(/Baixe até \d{2}\/\d{2}/);
  await page.screenshot({ path: join(RELATORIOS, "galeria-g12-entrega-painel.jpg"), type: "jpeg", quality: 80, fullPage: true });
  await page.setViewportSize({ width: 360, height: 740 });
  const painel360 = await page.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), iw: window.innerWidth }));
  expect(painel360.sw).toBeLessThanOrEqual(painel360.iw);
  await page.screenshot({ path: join(RELATORIOS, "galeria-g12-entrega-painel-360px.jpg"), type: "jpeg", quality: 80, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });

  // ---- Inicio da fotografa: avisos de 7 e 2 dias (G13) ----
  await page.goto("/inicio");
  await expect(page.locator("#avisos-prazo")).toContainText("Arquivos que vão sair do ar");
  await expect(page.locator("#avisos-prazo")).toContainText("Camila Duarte");
  await expect(page.locator("#avisos-prazo")).toContainText("Urgente: 2 dias ou menos");
  await page.screenshot({ path: join(RELATORIOS, "galeria-g13-avisos-inicio.jpg"), type: "jpeg", quality: 80, fullPage: true });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.screenshot({ path: join(RELATORIOS, "galeria-g13-avisos-inicio-360px.jpg"), type: "jpeg", quality: 80, fullPage: true });
  const ini360 = await page.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), iw: window.innerWidth }));
  expect(ini360.sw).toBeLessThanOrEqual(ini360.iw);
  await page.setViewportSize({ width: 1440, height: 900 });

  // ---- a cliente no celular (360 px) ----
  const mobile = await browser.newContext({ baseURL: BASE, viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, locale: "pt-BR", acceptDownloads: true });
  try {
    const cli = await mobile.newPage();
    await cli.goto(link);
    await cli.fill("#codigo", codigo);
    await Promise.all([cli.waitForURL(`${BASE}/galeria`), cli.getByRole("button", { name: "Abrir a galeria" }).click()]);
    await expect(cli.locator(".gal-item").first()).toBeVisible();
    await expect(cli.locator("#gal-entrega")).toBeVisible();
    await Promise.all([cli.waitForURL(`${BASE}/galeria/entrega`), cli.locator("#gal-entrega a").click()]);
    await expect(cli.locator("#ent-prazo")).toHaveText(/^Baixe até \d{2}\/\d{2}$/);
    await expect(cli.locator(".ent-item")).toHaveCount(2); // so as 2 marcadas
    await cli.waitForFunction(() => [...document.querySelectorAll("#ent-lista img")].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0));
    const m = await cli.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), iw: window.innerWidth }));
    expect(m.sw, "rolagem horizontal em 360 px").toBeLessThanOrEqual(m.iw);
    const pequenos = await cli.evaluate(() => [...document.querySelectorAll("button, a[href]")].filter((el) => { const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return b.width > 0 && b.height > 0 && cs.visibility !== "hidden" && (b.width < 44 || b.height < 44) && !el.closest(".skip") && !el.matches(".skip"); }).map((el) => `${el.tagName}:${(el.textContent ?? "").trim().slice(0, 30)}`));
    expect(pequenos, "alvos < 44 px na entrega").toEqual([]);
    // sem ZIP e sem promessa de bloqueio de print
    await expect(cli.getByRole("button", { name: /zip/i })).toHaveCount(0);
    await expect(cli.locator("#ent-vazia")).toBeHidden();
    await cli.screenshot({ path: join(RELATORIOS, "galeria-g12-entrega-cliente-360px.jpg"), type: "jpeg", quality: 82, fullPage: true });

    // baixar UMA foto: attachment, nome do arquivo, bytes da alta (a editada, na 1a foto)
    const respostas: { disp: string; cache: string; url: string }[] = [];
    cli.on("response", (r) => { if (/\/arquivos\//.test(r.url()) && r.headers()["content-disposition"]?.startsWith("attachment")) respostas.push({ disp: r.headers()["content-disposition"], cache: r.headers()["cache-control"] ?? "", url: r.url() }); });
    const [d1] = await Promise.all([cli.waitForEvent("download"), cli.locator(".ent-baixar").first().click()]);
    expect(d1.suggestedFilename()).toBe("DSC_0001.jpg");
    expect(cli.url()).toBe(`${BASE}/galeria/entrega`); // a pagina nao saiu do lugar
    const caminho = await d1.path();
    const { readFileSync } = await import("node:fs");
    const baixado = readFileSync(caminho);
    expect(baixado.length).toBe(editada.length);
    expect(baixado.equals(editada), "a cliente recebe a alta EDITADA").toBe(true);
    // baixar TODAS, uma a uma: 2 downloads, 2 links diferentes
    const nomes: string[] = [];
    cli.on("download", (d) => nomes.push(d.suggestedFilename()));
    await cli.locator("#ent-todas").click();
    await expect(cli.locator("#ent-progresso")).toHaveText("2 de 2 downloads iniciados.", { timeout: 30_000 });
    expect(nomes.sort()).toEqual(["DSC_0001.jpg", "DSC_0002.jpg"]);
    expect(new Set(respostas.map((r) => r.url)).size, "link novo a cada clique").toBe(3);
    expect(respostas.every((r) => r.cache === "no-store")).toBe(true);
  } finally { await mobile.close(); }

  // ---- a cliente no computador ----
  const desk = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 }, locale: "pt-BR", acceptDownloads: true });
  try {
    const cli = await desk.newPage();
    await cli.goto(link);
    await cli.fill("#codigo", codigo);
    await Promise.all([cli.waitForURL(`${BASE}/galeria`), cli.getByRole("button", { name: "Abrir a galeria" }).click()]);
    await cli.goto(`${BASE}/galeria/entrega`);
    await expect(cli.locator(".ent-item")).toHaveCount(2);
    await cli.waitForFunction(() => [...document.querySelectorAll("#ent-lista img")].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0));
    await cli.screenshot({ path: join(RELATORIOS, "galeria-g12-entrega-cliente-computador.jpg"), type: "jpeg", quality: 82, fullPage: true });
    // depois do fim do prazo (prorrogar nao vale aqui): a pagina mostra a mensagem humana
    // a foto NAO marcada nao tem botao nem link
    await expect(cli.locator("body")).not.toContainText("DSC_0003");
  } finally { await desk.close(); }
});
