// Acessibilidade (G17): 360 px, zoom 200%, so teclado (foco visivel, ordem, armadilha) e contraste. Servidor proprio na porta 4353, dados do roteiro.
import { createRequire } from "node:module";
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import { env } from "node:process";
import { writeFileSync, mkdirSync } from "node:fs";

const APPDIR = "<app>";
const ESC = "<scratchpad>/g17";
const DADOS = process.argv[2] ?? `${ESC}/roteiro-dados-1`;
const PORTA = 4353; const BASE = `http://127.0.0.1:${PORTA}`;
const CAP = `${ESC}/a11y-capturas`; mkdirSync(CAP, { recursive: true });
const { chromium, devices } = createRequire(`${APPDIR}/package.json`)("playwright");
const chave = crypto.randomBytes(32).toString("base64");
const servidor: ChildProcess = spawn("node", ["src/adaptadores/local/servidor.ts"], { cwd: APPDIR, env: { ...env, PASTA_DADOS: DADOS, PORTA: String(PORTA), ARQUIVOS_CHAVE: chave }, stdio: ["ignore", "pipe", "pipe"] });
await new Promise<void>((ok, no) => { let s = ""; servidor.stdout!.on("data", (d) => { s += d; if (/Servidor em http/.test(s)) ok(); }); servidor.stderr!.on("data", (d) => { s += d; }); setTimeout(() => no(new Error("timeout " + s)), 60000); });
const browser = await chromium.launch();
const RES: any[] = [];

// ---------- funcoes executadas dentro da pagina
const FN_CONTRASTE = () => {
  const num = (c: string) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] }; };
  const lum = (c: any) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const mix = (top: any, bot: any) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const fundoDe = (el: Element) => {
    const camadas: any[] = []; let temImg = false;
    for (let e: Element | null = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== "none") temImg = true; const b = num(cs.backgroundColor); if (b && b.a > 0) { camadas.push(b); if (b.a >= 1) break; } }
    let base: any = { r: 255, g: 255, b: 255, a: 1 }; if (camadas.length === 0 || camadas[camadas.length - 1].a < 1) { const rb = num(getComputedStyle(document.documentElement).backgroundColor); if (rb && rb.a > 0) base = rb; }
    for (let i = camadas.length - 1; i >= 0; i--) base = mix(camadas[i], base);
    return { cor: base, temImg };
  };
  const ratio = (a: any, b: any) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
  const falhas: any[] = []; let verificados = 0; let semFundoCalculavel = 0;
  const visivel = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && parseFloat(cs.opacity) > 0 && !(el.closest("[hidden]")) && !(el.closest("dialog:not([open])")); };
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    if (["SCRIPT", "STYLE", "SVG", "PATH", "IMG", "PROGRESS", "OPTION"].includes(el.tagName.toUpperCase())) continue;
    const direto = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0);
    if (!direto || !visivel(el)) continue;
    if ((el as HTMLInputElement).disabled || el.closest("[disabled]") || el.closest(".sr-only")) continue;
    const cs = getComputedStyle(el); const fg = num(cs.color); if (!fg) continue;
    let op = 1; for (let e: Element | null = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
    const { cor: bg, temImg } = fundoDe(el); if (temImg) { semFundoCalculavel++; continue; }
    const fgEf = { ...fg, a: fg.a * op }; const fgMix = mix(fgEf, bg);
    const px = parseFloat(cs.fontSize); const negrito = parseInt(cs.fontWeight) >= 700; const grande = px >= 24 || (px >= 18.66 && negrito);
    const r = ratio(fgMix, bg); verificados++;
    if (r < (grande ? 3 : 4.5)) falhas.push({ amostra: (el.textContent ?? "").trim().slice(0, 50), ratio: Number(r.toFixed(2)), min: grande ? 3 : 4.5, el: el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : "") });
  }
  // bordas de campos (nao texto): contraste >= 3:1 contra o fundo
  const campos: any[] = [];
  for (const el of Array.from(document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea"))) {
    if (!visivel(el)) continue; const cs = getComputedStyle(el); const bc = num(cs.borderTopColor); const bw = parseFloat(cs.borderTopWidth); const { cor: bg } = fundoDe(el.parentElement ?? el);
    const bgCampo = num(cs.backgroundColor); const fundoCampo = bgCampo && bgCampo.a > 0 ? mix(bgCampo, bg) : bg;
    if (!bc || bw === 0) { campos.push({ el: el.tagName.toLowerCase() + (el.id ? "#" + el.id : ""), ratio: 0, nota: "sem borda" }); continue; }
    const r = Math.min(ratio(mix(bc, bg), bg), ratio(mix(bc, bg), fundoCampo)); if (r < 3) campos.push({ el: el.tagName.toLowerCase() + (el.id ? "#" + el.id : ""), ratio: Number(r.toFixed(2)) });
  }
  return { verificados, semFundoCalculavel, falhas: falhas.slice(0, 12), totalFalhas: falhas.length, camposBordaFraca: campos };
};
const FN_ALVOS = () => {
  const pequenos: any[] = []; const els = Array.from(document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex]:not([tabindex='-1'])"));
  for (const el of els) { const r = (el as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(el); if (r.width === 0 || r.height === 0 || cs.visibility === "hidden" || cs.display === "none" || el.closest("[hidden]") || el.closest("dialog:not([open])") || el.closest(".skip") || (el as HTMLElement).classList.contains("skip")) continue; if (el.tagName === "A" && !!el.closest("p, li") && getComputedStyle(el).display === "inline") continue; // link no meio de frase (WCAG 2.5.8: excecao em linha)
    const tipo = (el as HTMLInputElement).type; if (tipo === "checkbox" || tipo === "radio") { const lab = (el as HTMLInputElement).labels?.[0]; const rl = lab ? lab.getBoundingClientRect() : r; if (Math.max(r.height, rl.height) >= 44) continue; }
    if (Math.min(r.width, r.height) < 44) pequenos.push({ el: el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + ((el as HTMLElement).className ? "." + String((el as HTMLElement).className).split(" ")[0] : ""), w: Math.round(r.width), h: Math.round(r.height), texto: ((el.textContent ?? "") || el.getAttribute("aria-label") || "").trim().slice(0, 30) }); }
  return pequenos;
};
const FN_TRANSBORDO = () => { const d = document.documentElement; const largos: any[] = []; for (const el of Array.from(document.querySelectorAll("body *"))) { const r = (el as HTMLElement).getBoundingClientRect(); if (r.width > 0 && r.right > d.clientWidth + 1 && getComputedStyle(el).position !== "fixed" && !el.closest("[hidden]") && !el.closest("dialog:not([open])") && !el.closest(".sr-only") && !el.closest(".skip")) largos.push(el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + ":" + Math.round(r.right)); } return { rolagemHorizontal: d.scrollWidth > d.clientWidth + 1, scrollWidth: d.scrollWidth, clientWidth: d.clientWidth, foraDaTela: largos.slice(0, 5) }; };

async function tecladoPagina(page: any, maxTabs = 120) {
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur?.(); window.scrollTo(0, 0); });
  const focaveis: number = await page.evaluate(() => Array.from(document.querySelectorAll("a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex='-1'])")).filter((e) => { const r = (e as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !e.closest("[hidden]") && !e.closest("dialog:not([open])"); }).length);
  const paradas: any[] = []; const vistos = new Set<string>(); let voltouAoInicio = false; let semFoco = 0; let ordemReversa = 0; let ultimoY = -1;
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null; if (!a || a === document.body || a === document.documentElement) return null;
      const cs = getComputedStyle(a); const r = a.getBoundingClientRect();
      const outline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2; const sombra = cs.boxShadow !== "none" && /rgb/.test(cs.boxShadow);
      const nome = (a.getAttribute("aria-label") || (a as HTMLInputElement).labels?.[0]?.textContent || a.textContent || (a as HTMLInputElement).value || a.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 40);
      const cor = cs.outlineStyle !== "none" ? cs.outlineColor : (cs.boxShadow.match(/rgba?\([^)]+\)/)?.[0] ?? "");
      return { id: a.tagName.toLowerCase() + (a.id ? "#" + a.id : ""), nome, outline, sombra, outlineW: cs.outlineWidth, outlineOffset: cs.outlineOffset, cor, noViewport: r.top >= -2 && r.bottom <= innerHeight + 2 && r.left >= -2 && r.right <= innerWidth + 2, y: Math.round(r.top + scrollY), chave: a.tagName + "|" + (a.id || "") + "|" + Math.round(r.top + scrollY) + "|" + Math.round(r.left) };
    });
    if (!info) { semFoco++; if (paradas.length > 0) { voltouAoInicio = true; break; } continue; }
    if (vistos.has(info.chave)) { voltouAoInicio = true; break; }
    vistos.add(info.chave); paradas.push(info);
    if (ultimoY >= 0 && info.y < ultimoY - 40) ordemReversa++; ultimoY = info.y;
  }
  const naoVisitados: string[] = await page.evaluate((vistos: string[]) => Array.from(document.querySelectorAll("a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex='-1'])")).filter((e) => { const r = (e as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !e.closest("[hidden]") && !e.closest("dialog:not([open])"); }).map((e) => { const r = (e as HTMLElement).getBoundingClientRect(); return { k: e.tagName + "|" + (e.id || "") + "|" + Math.round(r.top + scrollY) + "|" + Math.round(r.left), d: e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + " \"" + ((e.getAttribute("aria-label") || e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30)) + "\"" }; }).filter((x) => !vistos.includes(x.k)).map((x) => x.d).slice(0, 8), [...vistos]);
  const semIndicador = paradas.filter((p) => !p.outline && !p.sombra).map((p) => `${p.id} "${p.nome}"`);
  return { focaveis, naoVisitados, paradas: paradas.length, saiuDoDocumentoOuCiclou: voltouAoInicio, semIndicadorDeFoco: semIndicador, foraDoViewport: paradas.filter((p) => !p.noViewport).length, saltosParaCima: ordemReversa, ordem: paradas.slice(0, 40).map((p) => `${p.id}${p.nome ? `("${p.nome}")` : ""}`) };
}

async function auditar(ctxBase: any, nome: string, caminho: string, o: { cookies?: any[]; prep?: (p: any) => Promise<void>; tema?: string; capturar?: boolean; teclado?: boolean }) {
  const vps: [string, any][] = [["360x740", { width: 360, height: 740 }], ["zoom200-640x400", { width: 640, height: 400 }], ["zoom200-no-celular-180x370", { width: 180, height: 370 }]];
  const linha: any = { tela: nome, tema: o.tema ?? "claro" };
  for (const [vn, vp] of vps) {
    const ctx = await browser.newContext({ viewport: vp, locale: "pt-BR", hasTouch: vn === "360x740", isMobile: vn === "360x740", colorScheme: o.tema === "escuro" ? "dark" : "light" });
    await ctx.addCookies([{ name: "tema", value: o.tema ?? "claro", url: BASE }, ...(o.cookies ?? [])]);
    const p = await ctx.newPage();
    await p.goto(BASE + caminho, { waitUntil: "load" }); if (o.prep) await o.prep(p); await p.waitForTimeout(600);
    const r: any = { transbordo: await p.evaluate(FN_TRANSBORDO), alvosPequenos: await p.evaluate(FN_ALVOS) };
    if (vn === "360x740") { r.contraste = await p.evaluate(FN_CONTRASTE); if (o.teclado !== false) r.teclado = await tecladoPagina(p); if (o.capturar) await p.screenshot({ path: `${CAP}/${nome.replace(/[^a-z0-9]+/gi, "-")}-${o.tema ?? "claro"}-360.png`, fullPage: true }); }
    if (vn === "zoom200-640x400" && o.capturar) await p.screenshot({ path: `${CAP}/${nome.replace(/[^a-z0-9]+/gi, "-")}-${o.tema ?? "claro"}-zoom200.png`, fullPage: true });
    linha[vn] = r; await ctx.close();
  }
  RES.push(linha);
  const t = linha["360x740"];
  console.log(`${nome} [${linha.tema}] 360: rolagemH=${t.transbordo.rolagemHorizontal} alvos<44=${t.alvosPequenos.length} contrasteFalhas=${t.contraste.totalFalhas}/${t.contraste.verificados} teclado: focaveis=${t.teclado?.focaveis} paradas=${t.teclado?.paradas} semIndicador=${t.teclado?.semIndicadorDeFoco.length} | zoom200: rolagemH=${linha["zoom200-640x400"].transbordo.rolagemHorizontal} alvos<44=${linha["zoom200-640x400"].alvosPequenos.length} | 180px: rolagemH=${linha["zoom200-no-celular-180x370"].transbordo.rolagemHorizontal}`);
}

// ---------- dados
const reqMod = (await import(`file:///${APPDIR}/node_modules/playwright/index.mjs`)).request;
const api = await reqMod.newContext({ baseURL: BASE });
const login = await api.post("/entrar", { form: { email: "ana.ficticia@exemplo.test", senha: "Senha-Ficticia-A-123" }, headers: { origin: BASE }, maxRedirects: 0 });
const cookieF = (await api.storageState()).cookies.find((c: any) => c.name === "sessao")!;
const F = [{ name: "sessao", value: cookieF.value, url: BASE }];
const post = (rota: string, form: Record<string, string>) => api.post(rota, { form, headers: { origin: BASE }, maxRedirects: 0 });
const lista = await (await api.get("/galerias")).text();
const galeriaA = /href="\/galerias\/([0-9a-f-]{36})"[^>]*>[\s\S]{0,400}?Vanessa/.exec(lista)![1];
const pgJpegs = await (await browser.newContext()).newPage(); await pgJpegs.goto("about:blank");
const trio = (i: number) => pgJpegs.evaluate(async (i: number) => {
  const d = (w: number, h: number, q: number, marca: boolean) => new Promise<string>((ok) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!; const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${(i * 67) % 360},35%,72%)`); g.addColorStop(1, `hsl(${(i * 67 + 50) % 360},45%,32%)`); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = "rgba(255,255,255,.5)"; x.beginPath(); x.arc(w * 0.4, h * 0.45, h * 0.22, 0, 7); x.fill(); if (marca) { x.save(); x.translate(w / 2, h / 2); x.rotate(-0.4); x.font = `${Math.round(w / 18)}px sans-serif`; x.fillStyle = "rgba(255,255,255,.45)"; x.textAlign = "center"; x.fillText("CLIENTE TESTE", 0, 0); x.restore(); } c.toBlob((b) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(",")[1]); f.readAsDataURL(b!); }, "image/jpeg", q); });
  return { alta: await d(1800, 1200, 0.85, false), previa: await d(1536, 1024, 0.7, true), miniatura: await d(400, 267, 0.6, true) };
}, i);
async function novaPublicada(nome: string, data: string, n: number, titulo: string) {
  const c = await post("/clientes/novo", { nome, whatsapp: "(11) 98877-6655", tipo: "familia" }); const cli = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers().location ?? "")![1];
  const e = await post("/ensaios/novo", { cliente: cli, tipo: "familia", data, hora: "10:00", duracao: "60", local: "estudio", confirmar: "1" }); const ens = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers().location ?? "")![1];
  const g = await post("/galerias/nova", { ensaio: ens, titulo, texto_marca: `${nome} · #A11Y01`, intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1" });
  const id = /\/galerias\/([0-9a-f-]{36})/.exec(g.headers().location ?? "")![1];
  for (let i = 1; i <= n; i++) { const t = await trio(i); const b = { alta: Buffer.from(t.alta, "base64"), previa: Buffer.from(t.previa, "base64"), miniatura: Buffer.from(t.miniatura, "base64") };
    const r = await api.post(`/galerias/${id}/fotos`, { data: { nome: `IMG_${String(i).padStart(4, "0")}.jpg`, largura: 1536, altura: 1024, semente: i, bytes: { alta: b.alta.length, previa: b.previa.length, miniatura: b.miniatura.length } }, headers: { origin: BASE } });
    const fid = (await r.json()).foto.id; for (const v of ["alta", "previa", "miniatura"] as const) await api.put(`/galerias/${id}/fotos/${fid}/${v}`, { data: b[v], headers: { origin: BASE, "content-type": "image/jpeg" } });
    await api.post(`/galerias/${id}/fotos/${fid}/concluir`, { data: {}, headers: { origin: BASE } }); }
  const pub = await post(`/galerias/${id}/publicar`, { confirmar_nome: nome }); if (pub.status() !== 303) throw new Error("publicar " + pub.status());
  return { id, nome, ensaio: ens };
}
async function linkDe(id: string) { const r = await post(`/galerias/${id}/link`, {}); const t = await r.text(); if (!/id="link-url"/.test(t)) throw new Error(`linkDe ${id}: status ${r.status} ${t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 300)}`); const url = /id="link-url"[^>]*value="([^"]+)"/.exec(t)![1]; const cod = /id="link-codigo">(\d{6})</.exec(t)![1]; return { caminho: new URL(url).pathname, codigo: cod }; }
async function sessaoCliente(l: { caminho: string; codigo: string }) { const api = await reqMod.newContext({ baseURL: BASE }); const r = await api.post(l.caminho, { form: { codigo: l.codigo }, headers: { origin: BASE }, maxRedirects: 0 }); const sc = r.headersArray().filter((h: any) => h.name.toLowerCase() === "set-cookie").map((h: any) => h.value).join("\n"); return [{ name: "galeria_sessao", value: /galeria_sessao=([^;]+)/.exec(sc)![1], url: BASE }, { name: "galeria_aparelho", value: /galeria_aparelho=([^;]+)/.exec(sc)![1], url: BASE }].map((c) => (api.dispose(), c)); }
const B = await novaPublicada("Beatriz Acessibilidade", "2027-11-01", 8, "Ensaio de acessibilidade");
const C = await novaPublicada("Carla Bloqueio", "2027-11-02", 1, "Ensaio de bloqueio");
const lA = await linkDe(galeriaA), lB = await linkDe(B.id), lC = await linkDe(C.id);
const cookA = await sessaoCliente(lA); const cookB = await sessaoCliente(lB);
for (let i = 0; i < 5; i++) await api.post(lC.caminho, { form: { codigo: "000000" }, headers: { origin: BASE }, maxRedirects: 0 }); // bloqueia o link C
console.log("dados prontos: galeria A", galeriaA, "B", B.id, "C", C.id);

const esperaGrade = async (p: any) => { try { await p.waitForSelector("#gal-conteudo:not([hidden]) #gal-grade li", { timeout: 15000, state: "attached" }); } catch { console.log("!! grade nao apareceu em", p.url(), p.viewportSize()?.width, "|", (await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 250)); } await p.waitForTimeout(500); };
for (const tema of ["claro", "escuro"]) {
  const cli = (n: string, c: string, ck: any[] | undefined, prep?: any, extra: any = {}) => auditar(null, `cliente: ${n}`, c, { cookies: ck, tema, prep, capturar: true, ...extra });
  await cli("link pede o codigo", lB.caminho, undefined);
  await cli("link indisponivel", "/g/" + "A".repeat(43), undefined);
  await cli("link bloqueado por tentativas", lC.caminho, undefined);
  await cli("galeria (grade, 8 fotos)", "/galeria", cookB, esperaGrade);
  await cli("galeria A (40 fotos, entrega liberada)", "/galeria", cookA, esperaGrade);
  await cli("tela cheia (dialogo)", "/galeria", cookB, async (p: any) => { await esperaGrade(p); await p.locator("#gal-grade li button, #gal-grade li a, #gal-grade li img").first().click(); await p.waitForSelector("dialog[open]"); });
  await cli("revisar e enviar (dialogo)", "/galeria", cookB, async (p: any) => { await esperaGrade(p); const fav = p.locator("#gal-grade .gal-fav"); for (let k = 0; k < 2; k++) { if ((await fav.nth(k).getAttribute("aria-pressed")) === "false") { await fav.nth(k).click(); await p.waitForTimeout(400); } } await p.waitForFunction(() => !document.querySelector<HTMLButtonElement>("#gal-revisar-abrir")!.disabled, null, { timeout: 8000 }); await p.locator("#gal-revisar-abrir").click(); await p.waitForSelector("#gal-revisar[open]"); });
  await cli("entrega ainda nao liberada (B)", "/galeria/entrega", cookB, async (p: any) => { await p.waitForTimeout(1200); }, { teclado: true });
  await cli("entrega liberada (A)", "/galeria/entrega", cookA, async (p: any) => { await p.waitForTimeout(1500); });
  const pn = (n: string, c: string, prep?: any) => auditar(null, `painel: ${n}`, c, { cookies: F, tema, prep, capturar: true });
  await pn("lista de galerias", "/galerias"); await pn("nova galeria (escolher ensaio)", "/galerias/nova"); await pn("ficha da galeria publicada (A)", `/galerias/${galeriaA}`); await pn("ficha (B)", `/galerias/${B.id}`);
  await pn("editar configuracao", `/galerias/${B.id}/editar`); await pn("protecao desta galeria", `/galerias/${B.id}/protecao`); await pn("acessos", `/galerias/${B.id}/acessos`); await pn("entrega (painel)", `/galerias/${galeriaA}/entrega`);
  await pn("selecao", `/galerias/${galeriaA}/selecao`); await pn("ver como a cliente", `/galerias/${galeriaA}/ver`, async (p: any) => { await p.waitForTimeout(1500); });
}
for (const tema of ["claro", "escuro"]) {
  await auditar(null, "painel: link e codigo", `/galerias/${C.id}`, { cookies: F, tema, capturar: true, prep: async (p: any) => { await p.getByRole("button", { name: /Gerar novo link|Gerar link/ }).first().click(); await p.waitForLoadState(); } });
}
// teclado nos dialogos (armadilha de foco e retorno do foco)
const dlg: any = {};
for (const [nome, abrir, sel] of [["tela cheia", async (p: any) => { await p.locator("#gal-grade li button, #gal-grade li a, #gal-grade li img").first().focus(); await p.keyboard.press("Enter"); }, "#gal-ver"], ["revisar e enviar", async (p: any) => { await p.locator("#gal-revisar-abrir").focus(); await p.keyboard.press("Enter"); }, "#gal-revisar"]] as const) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: "pt-BR" }); await ctx.addCookies(cookB); const p = await ctx.newPage(); await p.goto(BASE + "/galeria"); await esperaGrade(p);
  const fav = p.locator("#gal-grade .gal-fav"); if (nome === "revisar e enviar") { if ((await fav.nth(0).getAttribute("aria-pressed")) === "false") { await fav.nth(0).click(); await p.waitForTimeout(400); } await p.waitForFunction(() => !document.querySelector<HTMLButtonElement>("#gal-revisar-abrir")!.disabled, null, { timeout: 8000 }); }
  await abrir(p); await p.waitForSelector(`${sel}[open]`); const dentro0 = await p.evaluate((s: string) => document.querySelector(s)!.contains(document.activeElement), sel);
  const ciclo: string[] = []; let todosDentro = true; for (let i = 0; i < 14; i++) { await p.keyboard.press("Tab"); const r = await p.evaluate((s: string) => { const a = document.activeElement as HTMLElement; return { dentro: document.querySelector(s)!.contains(a), id: a.tagName.toLowerCase() + (a.id ? "#" + a.id : "") }; }, sel); ciclo.push(r.id); if (!r.dentro) todosDentro = false; }
  await p.keyboard.press("Escape"); await p.waitForTimeout(300); const fechou = await p.evaluate((s: string) => !document.querySelector(s)!.hasAttribute("open"), sel);
  const foco = await p.evaluate(() => { const a = document.activeElement as HTMLElement; return a.tagName.toLowerCase() + (a.id ? "#" + a.id : "") + " " + (a.getAttribute("aria-label") ?? a.textContent ?? "").trim().slice(0, 30); });
  dlg[nome] = { focoEntraNoDialogo: dentro0, tabPermaneceDentroPor14: todosDentro, cicloDeFoco: [...new Set(ciclo)], escapeFecha: fechou, focoVoltaPara: foco };
  console.log("dialogo", nome, JSON.stringify(dlg[nome])); await ctx.close();
}
// setas na tela cheia
{ const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } }); await ctx.addCookies(cookB); const p = await ctx.newPage(); await p.goto(BASE + "/galeria"); await esperaGrade(p); await p.locator("#gal-grade li button, #gal-grade li a, #gal-grade li img").first().click(); await p.waitForSelector("#gal-ver[open]"); const a = await p.locator("#gal-ver-contador").innerText(); await p.keyboard.press("ArrowRight"); await p.waitForTimeout(300); const b = await p.locator("#gal-ver-contador").innerText(); await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(300); const c = await p.locator("#gal-ver-contador").innerText(); dlg.setas = { inicio: a, direita: b, esquerda: c }; console.log("setas", JSON.stringify(dlg.setas)); await ctx.close(); }
writeFileSync(`${ESC}/a11y-resultado.json`, JSON.stringify({ telas: RES, dialogos: dlg }, null, 1));
await browser.close(); await api.dispose(); servidor.kill();
console.log("a11y: fim");
process.exit(0);
