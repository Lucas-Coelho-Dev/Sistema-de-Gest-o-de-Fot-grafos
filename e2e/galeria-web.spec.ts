// G09/G10/G11 (TSK-0061/0062/0063): a galeria da CLIENTE em navegador real (Chromium) contra o servidor do e2e (porta 4331):
// abrir o link, digitar o codigo, ver a grade, tela cheia (teclado e deslize), favoritos, extras, revisar e enviar, travas, mensagens humanas,
// 360 px e zoom de 200% sem rolagem horizontal, alvos de 44 px, texto alternativo, clique direito e arrastar desligados, so previa (nunca a alta).
// Tambem o painel da fotografa (selecao, exportacao e "Protecao desta galeria"). Capturas em relatorios/. Dados 100% ficticios; fotos desenhadas no canvas.
// Roda so no perfil desktop-chrome-1440 (a cliente real usa celular: aqui os contextos da cliente tem 360 px, 180 px e 1440 px).
import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { BASE, BIA, entrarPelaTela } from "./ajuda.ts";

const RELATORIOS = join(import.meta.dirname, "..", "relatorios");
const TITULO = 'Família <img src=x onerror="window.__xss=1"> Prado';

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, info) => { test.skip(info.project.name !== "desktop-chrome-1440", "fluxo da cliente: perfil desktop-chrome-1440"); });

/** Foto desenhada no canvas do navegador (JPEG real, sem EXIF): alta 1800x1200, previa 1536x1024 com marca d'agua, miniatura 400x267. */
async function jpegs(page: Page, n: number) {
  return page.evaluate(async (n) => {
    const desenhar = (w: number, h: number, q: number, marca: boolean) => new Promise<string>((ok) => {
      const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!;
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${(n * 67) % 360},35%,72%)`); g.addColorStop(1, `hsl(${(n * 67 + 50) % 360},45%,32%)`);
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.fillStyle = "rgba(255,255,255,.55)"; x.beginPath(); x.arc(w * (0.25 + 0.1 * n), h * 0.45, h * 0.22, 0, Math.PI * 2); x.fill();
      x.fillStyle = "rgba(0,0,0,.35)"; x.fillRect(w * 0.55, h * 0.3, w * 0.25, h * 0.45);
      if (marca) { x.save(); x.translate(w / 2, h / 2); x.rotate(-0.4); x.font = `${Math.round(w / 18)}px sans-serif`; x.fillStyle = "rgba(255,255,255,.45)"; x.textAlign = "center"; x.fillText("HELENA PRADO · #E2E001", 0, 0); x.restore(); }
      c.toBlob((b) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(",")[1]); f.readAsDataURL(b!); }, "image/jpeg", q);
    });
    return { alta: await desenhar(1800, 1200, 0.85, false), previa: await desenhar(1536, 1024, 0.7, true), miniatura: await desenhar(400, 267, 0.6, true) };
  }, n);
}

async function galeriaPublicada(page: Page, nome: string, data: string, fotos: number): Promise<{ galeria: string; id: string }> {
  const post = (rota: string, form: Record<string, string>) => page.request.post(rota, { form, headers: { origin: BASE }, maxRedirects: 0 });
  const c = await post("/clientes/novo", { nome, whatsapp: "(11) 98877-6655", tipo: "familia" });
  const cliente = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers().location ?? "")![1];
  const e = await post("/ensaios/novo", { cliente, tipo: "familia", data, hora: "10:00", duracao: "60", local: "estudio", confirmar: "1" });
  const ensaio = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers().location ?? "")![1];
  const g = await post("/galerias/nova", { ensaio, titulo: TITULO, texto_marca: `${nome} · #${ensaio.replace(/-/g, "").slice(0, 6).toUpperCase()}`, intensidade: "40", limite_previas: "60", limite_finais: "2", previas_dias: "90", exige_codigo: "1" });
  expect(g.status()).toBe(303);
  const galeria = /\/galerias\/[0-9a-f-]{36}/.exec(g.headers().location ?? "")![0];
  for (let i = 1; i <= fotos; i++) {
    const t = await jpegs(page, i);
    const b = { alta: Buffer.from(t.alta, "base64"), previa: Buffer.from(t.previa, "base64"), miniatura: Buffer.from(t.miniatura, "base64") };
    const r = await page.request.post(`${galeria}/fotos`, { data: { nome: `DSC_${String(i).padStart(4, "0")}.jpg`, largura: 1536, altura: 1024, semente: i, bytes: { alta: b.alta.length, previa: b.previa.length, miniatura: b.miniatura.length } }, headers: { origin: BASE } });
    expect(r.status(), `reserva ${i}: ${await r.text()}`).toBe(201);
    const fotoId = ((await r.json()) as { foto: { id: string } }).foto.id;
    for (const v of ["alta", "previa", "miniatura"] as const) {
      const p = await page.request.put(`${galeria}/fotos/${fotoId}/${v}`, { data: b[v], headers: { origin: BASE, "content-type": "image/jpeg" } });
      expect(p.status(), `PUT ${v} ${i}: ${await p.text()}`).toBe(200);
    }
    expect((await page.request.post(`${galeria}/fotos/${fotoId}/concluir`, { data: {}, headers: { origin: BASE } })).status()).toBe(200);
  }
  expect((await post(`${galeria}/publicar`, { confirmar_nome: nome })).status()).toBe(303);
  return { galeria, id: galeria.split("/").pop()! };
}

async function abrirComoCliente(ctx: BrowserContext, link: string, codigo: string): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(link);
  await p.fill("#codigo", codigo);
  await Promise.all([p.waitForURL(`${BASE}/galeria`), p.getByRole("button", { name: "Abrir a galeria" }).click()]);
  await expect(p.locator(".gal-item").first()).toBeVisible();
  return p;
}

const semRolagem = (p: Page) => p.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), iw: window.innerWidth }));

test("galeria da cliente: link, codigo, grade, tela cheia, favoritos e extras, revisar e enviar, travas, 360 px, zoom 200%, mensagens humanas e painel da fotografa", async ({ page, browser }) => {
  test.setTimeout(300_000);
  mkdirSync(RELATORIOS, { recursive: true });
  await entrarPelaTela(page, BIA);
  const nome = "Helena Prado";
  const { galeria, id } = await galeriaPublicada(page, nome, "2027-06-12", 3);
  await page.goto(galeria);
  await page.getByRole("button", { name: "Gerar link para a cliente" }).click();
  const link = await page.locator("#link-url").inputValue();
  const codigo = (await page.locator("#link-codigo").innerText()).trim();

  // ---- a cliente no CELULAR (360 px) ----
  const mobile = await browser.newContext({ baseURL: BASE, viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, locale: "pt-BR" });
  const errosPagina: string[] = [];
  const arquivos: { url: string; disposicao: string; tipo: string }[] = [];
  try {
    const cli = await abrirComoCliente(mobile, link, codigo);
    cli.on("pageerror", (e) => errosPagina.push(e.message));
    cli.on("response", (r) => { if (r.url().includes("/arquivos/")) arquivos.push({ url: r.url(), disposicao: r.headers()["content-disposition"] ?? "", tipo: r.headers()["content-type"] ?? "" }); });
    await cli.reload();
    await expect(cli.locator(".gal-item")).toHaveCount(3);

    // titulo do banco aparece como TEXTO (nada de HTML injetado)
    await expect(cli.locator("#gal-titulo")).toHaveText(TITULO);
    expect(await cli.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    expect(await cli.locator("#gal-titulo img").count()).toBe(0);

    // aviso honesto ANTES da grade
    const aviso = cli.locator("#gal-protecao");
    await expect(aviso).toContainText("O site não impede print nem foto da tela");
    const yAviso = (await aviso.boundingBox())!.y;
    const yGrade = (await cli.locator("#gal-grade").boundingBox())!.y;
    expect(yAviso).toBeLessThan(yGrade);

    // texto alternativo em TODA foto; contador "N de M"
    const imgs = cli.locator("#gal-grade img");
    await expect(imgs).toHaveCount(3);
    for (let i = 0; i < 3; i++) expect((await imgs.nth(i).getAttribute("alt")) ?? "").toMatch(/^Foto \d de 3, com marca d'água$/);
    await expect(cli.locator("#gal-contador")).toHaveText("0 de 2 escolhidas");
    await cli.waitForFunction(() => [...document.querySelectorAll("#gal-grade img")].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0));

    // alvos de toque >= 44 px (favorito, ampliar, botoes) e sem rolagem horizontal em 360 px
    const pequenos = await cli.evaluate(() => [...document.querySelectorAll("button, a[href]")].filter((e) => { const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 0 && b.height > 0 && cs.visibility !== "hidden" && (b.width < 43.5 || b.height < 43.5) && !e.closest("dialog:not([open])"); }).map((e) => `${e.className}:${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
    expect(pequenos, "alvos < 44 px na galeria").toEqual([]);
    const m360 = await semRolagem(cli);
    expect(m360.sw, `rolagem horizontal em 360 px: ${m360.sw} > ${m360.iw}`).toBeLessThanOrEqual(m360.iw);

    // favoritos: 3 escolhidas num pacote de 2 -> a 3a e EXTRA
    for (let i = 0; i < 3; i++) {
      await cli.locator(".gal-fav").nth(i).click();
      await expect(cli.locator(".gal-fav").nth(i)).toHaveAttribute("aria-pressed", "true");
    }
    await expect(cli.locator("#gal-contador")).toHaveText("3 de 2 escolhidas (1 extra)");
    await expect(cli.locator(".gal-item .gal-extra:visible")).toHaveCount(1);
    await expect(cli.locator("#gal-dica")).toContainText("ficam marcadas como extras");
    await expect(cli.locator("#gal-dica")).toContainText("Nada é cobrado aqui");
    await cli.screenshot({ path: join(RELATORIOS, "galeria-g09-grade-360px.jpg"), type: "jpeg", quality: 82 });
    await cli.locator("#gal-contador").scrollIntoViewIfNeeded();

    // clique direito e arrastar: so incomodo, descrito como tal no aviso
    await cli.evaluate(() => { (window as unknown as { __cm: boolean[] }).__cm = []; document.addEventListener("contextmenu", (e) => (window as unknown as { __cm: boolean[] }).__cm.push(e.defaultPrevented)); });
    await cli.locator("#gal-grade img").first().click({ button: "right", force: true });
    expect(await cli.evaluate(() => (window as unknown as { __cm: boolean[] }).__cm)).toEqual([true]);
    const arrastar = await cli.evaluate(() => { const ev = new DragEvent("dragstart", { bubbles: true, cancelable: true }); document.querySelector("#gal-grade img")!.dispatchEvent(ev); return ev.defaultPrevented; });
    expect(arrastar).toBe(true);
    await expect(aviso).toContainText("só um incômodo");

    // tela cheia: abre, contador "Foto N de M", teclado, deslize, favorito grande, Esc
    await cli.locator(".gal-abrir").first().click();
    await expect(cli.locator("#gal-ver")).toBeVisible();
    await expect(cli.locator("#gal-ver-contador")).toHaveText("Foto 1 de 3");
    await expect(cli.locator("#gal-ver-img")).toHaveAttribute("alt", "Foto 1 de 3, com marca d'água");
    await expect(cli.locator("#gal-ver-ant")).toBeDisabled();
    await cli.keyboard.press("ArrowRight");
    await expect(cli.locator("#gal-ver-contador")).toHaveText("Foto 2 de 3");
    await cli.keyboard.press("ArrowLeft");
    await expect(cli.locator("#gal-ver-contador")).toHaveText("Foto 1 de 3");
    const palco = (await cli.locator("#gal-ver-palco").boundingBox())!;
    const y = palco.y + palco.height / 2;
    await cli.mouse.move(palco.x + palco.width * 0.8, y); await cli.mouse.down(); await cli.mouse.move(palco.x + palco.width * 0.2, y + 5, { steps: 6 }); await cli.mouse.up();
    await expect(cli.locator("#gal-ver-contador")).toHaveText("Foto 2 de 3");
    await cli.mouse.move(palco.x + palco.width * 0.2, y); await cli.mouse.down(); await cli.mouse.move(palco.x + palco.width * 0.8, y, { steps: 6 }); await cli.mouse.up();
    await expect(cli.locator("#gal-ver-contador")).toHaveText("Foto 1 de 3");
    const fav = (await cli.locator("#gal-ver-fav").boundingBox())!;
    expect(fav.height).toBeGreaterThanOrEqual(44); expect(fav.width).toBeGreaterThanOrEqual(44);
    for (const sel of ["#gal-ver-ant", "#gal-ver-prox", "#gal-ver-fechar"]) { const b = (await cli.locator(sel).boundingBox())!; expect(b.width, sel).toBeGreaterThanOrEqual(44); expect(b.height, sel).toBeGreaterThanOrEqual(44); }
    await cli.waitForFunction(() => { const i = document.querySelector("#gal-ver-img") as HTMLImageElement; return i.complete && i.naturalWidth > 0; });
    await cli.screenshot({ path: join(RELATORIOS, "galeria-g09-tela-cheia-360px.jpg"), type: "jpeg", quality: 82 });
    const mv = await cli.evaluate(() => { const d = document.querySelector("#gal-ver") as HTMLElement; return { sw: d.scrollWidth, cw: d.clientWidth }; });
    expect(mv.sw).toBeLessThanOrEqual(mv.cw);
    await cli.keyboard.press("Escape");
    await expect(cli.locator("#gal-ver")).toBeHidden();

    // zoom 200% em 360 px = 180 px de largura: sem rolagem horizontal na grade, na tela cheia e na revisao
    await cli.setViewportSize({ width: 180, height: 740 });
    const m180 = await semRolagem(cli);
    expect(m180.sw, `rolagem horizontal em 180 px (zoom 200% de 360): ${m180.sw} > ${m180.iw}`).toBeLessThanOrEqual(m180.iw);
    await cli.locator(".gal-abrir").first().click();
    await expect(cli.locator("#gal-ver")).toBeVisible();
    const v180 = await cli.evaluate(() => { const d = document.querySelector("#gal-ver") as HTMLElement; const f = document.querySelector("#gal-ver .gal-ver-pe") as HTMLElement; return { sw: d.scrollWidth, cw: d.clientWidth, fim: f.getBoundingClientRect().right, iw: window.innerWidth }; });
    expect(v180.sw).toBeLessThanOrEqual(v180.cw);
    expect(v180.fim).toBeLessThanOrEqual(v180.iw + 0.5);
    await cli.keyboard.press("Escape");

    // revisar e enviar (com confirmacao), em 180 px e em 360 px
    await cli.getByRole("button", { name: /Revisar e enviar/ }).click();
    await expect(cli.locator("#gal-revisar")).toBeVisible();
    const r180 = await cli.evaluate(() => { const d = document.querySelector("#gal-revisar") as HTMLElement; return { sw: d.scrollWidth, cw: d.clientWidth }; });
    expect(r180.sw).toBeLessThanOrEqual(r180.cw);
    await cli.setViewportSize({ width: 360, height: 740 });
    await expect(cli.locator("#gal-revisar-resumo")).toContainText("Você escolheu 3 fotos. 2 fazem parte do pacote de 2 e 1 é extra");
    await expect(cli.locator("#gal-revisar-lista li")).toHaveCount(3);
    await expect(cli.locator("#gal-revisar-lista .gal-extra")).toHaveCount(1);
    await expect(cli.locator("#gal-revisar")).toContainText("Depois de enviar, não dá para mudar");
    await cli.screenshot({ path: join(RELATORIOS, "galeria-g10-revisar-360px.jpg"), type: "jpeg", quality: 82 });
    await cli.getByRole("button", { name: "Voltar e rever" }).click();
    await expect(cli.locator("#gal-revisar")).toBeHidden();
    expect(await cli.locator("#gal-enviada").isHidden()).toBe(true); // nada foi enviado so por abrir a revisao
    await cli.getByRole("button", { name: /Revisar e enviar/ }).click();
    // sem marcar a confirmacao nada e enviado
    await cli.getByRole("button", { name: "Enviar a seleção" }).click();
    await expect(cli.locator("#gal-revisar-erro")).toHaveText("Marque a confirmação para enviar a seleção.");
    expect(await cli.locator("#gal-enviada").isHidden()).toBe(true);
    expect(await cli.evaluate(async () => (await (await fetch("/api/v1/cliente/selecao")).json()).selecao.enviada)).toBe(false);
    await cli.getByLabel("Conferi as fotos e quero enviar esta escolha").check();
    await cli.getByRole("button", { name: "Enviar a seleção" }).click();
    await expect(cli.locator("#gal-enviada")).toBeVisible();
    await expect(cli.locator("#gal-enviada")).toContainText("Seleção enviada em");
    await expect(cli.locator("#gal-dica")).toHaveText("Seleção enviada. As escolhas estão travadas.");
    await expect(cli.locator("#gal-revisar-abrir")).toBeHidden();
    await expect(cli.locator(".gal-fav").first()).toBeDisabled();
    await expect(cli.locator("#gal-contador")).toHaveText("3 de 2 escolhidas (1 extra)");
    await cli.screenshot({ path: join(RELATORIOS, "galeria-g10-enviada-360px.jpg"), type: "jpeg", quality: 82 });
    // travados tambem depois de recarregar e para quem chamar a API direto
    await cli.reload();
    await expect(cli.locator("#gal-enviada")).toBeVisible();
    await expect(cli.locator(".gal-fav").nth(2)).toBeDisabled();
    const tentativa = await cli.evaluate(async (fotoId) => (await fetch("/api/v1/cliente/favoritos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ foto_id: fotoId, favorita: false }) })).status, await cli.evaluate(async () => (await (await fetch("/api/v1/cliente/favoritos")).json()).favoritos[0] as string));
    expect(tentativa).toBe(409);
    await cli.waitForFunction(() => [...document.querySelectorAll("#gal-grade img")].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0));

    // so previa e miniatura: nenhum arquivo servido como "alta" (a alta e sempre attachment)
    expect(arquivos.length).toBeGreaterThanOrEqual(6);
    for (const a of arquivos) { expect(a.tipo).toBe("image/jpeg"); expect(a.disposicao, a.url).toBe("inline"); }
    expect(errosPagina, `erros no navegador: ${errosPagina.join(" | ")}`).toEqual([]);

    // ---- a cliente no COMPUTADOR (outro aparelho) ----
    const desk = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 }, locale: "pt-BR" });
    try {
      const d = await abrirComoCliente(desk, link, codigo);
      await expect(d.locator("#gal-enviada")).toBeVisible();
      await d.waitForFunction(() => [...document.querySelectorAll("#gal-grade img")].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0));
      const md = await semRolagem(d);
      expect(md.sw).toBeLessThanOrEqual(md.iw);
      await d.screenshot({ path: join(RELATORIOS, "galeria-g09-grade-computador.jpg"), type: "jpeg", quality: 82 });
      await d.locator(".gal-abrir").first().click();
      await expect(d.locator("#gal-ver-contador")).toHaveText("Foto 1 de 3");
      await d.keyboard.press("ArrowRight");
      await expect(d.locator("#gal-ver-contador")).toHaveText("Foto 2 de 3");
      await d.keyboard.press("Escape");
    } finally { await desk.close(); }

    // ---- painel da fotografa: selecao, exportacao, acessos e protecao ----
    await page.goto(`${galeria}/selecao`);
    await expect(page.getByRole("heading", { name: "Seleção da cliente" })).toBeVisible();
    await expect(page.locator("#sel-lista li")).toHaveCount(3);
    await expect(page.locator("#sel-lista .chip-extra")).toHaveCount(1);
    await page.screenshot({ path: join(RELATORIOS, "galeria-g10-selecao-painel.jpg"), type: "jpeg", quality: 82, fullPage: true });
    const href = await page.getByRole("link", { name: /Exportar texto/ }).getAttribute("href");
    const texto = await (await page.request.get(href!)).text();
    expect(texto).toContain("DSC_0001.jpg");
    expect(texto).toContain("Extras, fora do pacote de 2 (1):");
    await page.goto(`${galeria}/acessos`);
    await expect(page.getByRole("heading", { name: "Linha do tempo" })).toBeVisible();
    await expect(page.locator("#linha-tempo li").first()).toContainText("Abriu o link e entrou na galeria");
    await expect(page.locator("#linha-tempo")).toContainText("Enviou a seleção");
    await page.goto(`${galeria}/protecao`);
    await expect(page.getByRole("heading", { name: "Proteção desta galeria" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "O que a proteção não faz" })).toBeVisible();
    await expect(page.locator("#protecao-texto")).toHaveValue(/o site não impede print nem foto da tela/);
    await page.getByRole("button", { name: "Copiar texto" }).waitFor({ state: "visible" });
    await page.screenshot({ path: join(RELATORIOS, "galeria-g11-protecao.jpg"), type: "jpeg", quality: 80, fullPage: true });

    // ---- mensagens humanas: despublicada e revogada, com a galeria aberta no celular ----
    await page.goto(galeria);
    await page.getByRole("button", { name: "Despublicar" }).click();
    await expect(page.getByRole("button", { name: "Publicar galeria" })).toBeVisible();
    await cli.reload();
    await expect(cli.getByRole("heading", { name: "Sua galeria" })).toBeVisible();
    await expect(cli.locator("#gal-estado")).toContainText("Esta galeria não está disponível agora");
    await expect(cli.locator("#gal-estado")).toContainText("Fale com ela");
    await expect(cli.locator("#gal-conteudo")).toBeHidden();
    await cli.screenshot({ path: join(RELATORIOS, "galeria-g09-despublicada-360px.jpg"), type: "jpeg", quality: 80 });
    // republica (o mesmo link volta a valer) e revoga: a tela aberta mostra a mensagem de link inativo na proxima acao
    await page.goto(galeria);
    await page.locator("#confirmar_nome").fill(nome);
    await page.getByRole("button", { name: "Publicar galeria" }).click();
    await cli.reload();
    await expect(cli.locator(".gal-item").first()).toBeVisible();
    await page.goto(galeria);
    await page.getByRole("button", { name: "Cancelar o link" }).click();
    await cli.locator(".gal-abrir").first().click();
    await expect(cli.locator("#gal-estado")).toContainText("Este link não está mais ativo", { timeout: 15_000 });
    await cli.reload();
    await expect(cli.getByRole("heading", { name: "Link indisponível" })).toBeVisible();
    void id;
  } finally { await mobile.close(); }
});
