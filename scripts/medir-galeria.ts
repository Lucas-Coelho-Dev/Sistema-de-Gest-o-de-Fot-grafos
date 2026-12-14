// Medicao de desempenho da galeria (G16, TSK-0068): metas das secoes 6.1 e 6.2 do plano 09. SO medicao: nao altera o produto.
// Banco e fotos em PASTA TEMPORARIA (nunca .dados/), servidor so em 127.0.0.1, imagens SINTETICAS, nenhum dado real.
// Uso (da pasta app/):
//   node scripts/medir-galeria.ts --pasta <pasta-temporaria> --imagens <pasta-com-40-jpegs> --saida <arquivo.json> [--porta 4341] [--fases 62,61] [--execucoes 5] [--canal msedge|chromium]
// Fase 62 = geracao de previas no navegador (secao 6.2); fase 61 = abertura da galeria pela cliente (secao 6.1).
import { spawn, type ChildProcess } from "node:child_process";
import { cpus, totalmem, release, platform, arch } from "node:os";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page, type APIRequestContext } from "@playwright/test";
import { BancoPGlite } from "../src/adaptadores/local/banco-pglite.ts";
import { lerMigracoes } from "../src/adaptadores/local/migracoes-arquivos.ts";
import { iniciarServidor } from "../src/adaptadores/local/servidor.ts";
import { semear } from "../src/nucleo/semente.ts";
import { partesSaoPaulo } from "../src/nucleo/fuso.ts";

const arg = (n: string, p?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : p; };
const PASTA = resolve(arg("pasta")!);
const IMAGENS = resolve(arg("imagens")!);
const SAIDA = resolve(arg("saida")!);
const PORTA = Number(arg("porta", "4341"));
const FASES = (arg("fases", "62,61")!).split(",");
const N = Number(arg("execucoes", "5"));
const CANAL = arg("canal", "msedge")!;
const BASE = `http://127.0.0.1:${PORTA}`;
const BIA = { email: "bia.ficticia@exemplo.test", senha: "Senha-Ficticia-B-456" };
if (!PASTA.includes("scratchpad") && !PASTA.toLowerCase().includes("temp")) throw new Error("a pasta de medicao precisa ser temporaria (nunca .dados)");
if (PASTA.replace(/\\/g, "/").includes("/.dados")) throw new Error("recusado: .dados e o banco do fundador");
if (PORTA === 4320 || PORTA < 4341) throw new Error("porta fora da faixa de medicao (4341 em diante)");

const mediana = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------- ambiente: servidor + banco temporarios ----------
rmSync(PASTA, { recursive: true, force: true, maxRetries: 3 });
mkdirSync(PASTA, { recursive: true });
const pastaObjetos = join(PASTA, "objetos");
const banco = await BancoPGlite.abrir(join(PASTA, "banco"));
await banco.migrar(lerMigracoes());
const sem = await semear(banco, partesSaoPaulo(new Date()).data);
if (sem.tipo === "recusada") throw new Error(`semente recusada: ${sem.motivo}`);
const servidor = await iniciarServidor(PORTA, { banco, whatsappContato: "551100000000", arquivosChave: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))), pastaObjetos });

// ---------- amostrador de memoria (Windows, por processo do navegador) ----------
interface Amostra { t: number; pid: number; tipo: string; wsMB: number; privMB: number }
let amostras: Amostra[] = [];
let sampler: ChildProcess | null = null;
function iniciarAmostrador() {
  amostras = [];
  sampler = spawn("powershell", ["-NoProfile", "-File", join(import.meta.dirname, "amostrar-memoria.ps1"), "-IntervaloMs", "1000"], { stdio: ["ignore", "pipe", "ignore"] });
  let resto = "";
  sampler.stdout!.on("data", (d: Buffer) => {
    resto += d.toString();
    const linhas = resto.split(/\r?\n/); resto = linhas.pop() ?? "";
    for (const l of linhas) { try { amostras.push(JSON.parse(l)); } catch { /* ignora */ } }
  });
}
function pararAmostrador() { sampler?.kill(); sampler = null; }
/** Pico entre dois instantes: maior processo renderer (conjunto de trabalho e privada) e soma maxima de todos os processos do navegador. */
function resumoMemoria(de: number, ate: number) {
  const a = amostras.filter((x) => x.t >= de && x.t <= ate);
  const porT = new Map<number, Amostra[]>();
  for (const x of a) porT.set(x.t, [...(porT.get(x.t) ?? []), x]);
  let somaWs = 0, somaPriv = 0;
  for (const g of porT.values()) { somaWs = Math.max(somaWs, g.reduce((s, x) => s + x.wsMB, 0)); somaPriv = Math.max(somaPriv, g.reduce((s, x) => s + x.privMB, 0)); }
  const rend = a.filter((x) => x.tipo === "renderer");
  const porPid = new Map<number, { ws: number; priv: number }>();
  for (const x of rend) { const c = porPid.get(x.pid) ?? { ws: 0, priv: 0 }; porPid.set(x.pid, { ws: Math.max(c.ws, x.wsMB), priv: Math.max(c.priv, x.privMB) }); }
  const maior = [...porPid.values()].sort((p, q) => q.priv - p.priv)[0];
  return { amostras: a.length, maiorRendererPrivMB: maior ? maior.priv : null, maiorRendererWsMB: maior ? Math.max(...[...porPid.values()].map((v) => v.ws)) : null, somaNavegadorWsMB: a.length ? somaWs : null, somaNavegadorPrivMB: a.length ? somaPriv : null };
}

// ---------- navegador ----------
async function abrirNavegador(): Promise<{ browser: Browser; canalUsado: string }> {
  if (CANAL === "msedge") {
    try { return { browser: await chromium.launch({ channel: "msedge", headless: true }), canalUsado: "msedge" }; } catch (e) { console.error(`msedge indisponivel (${(e as Error).message.split("\n")[0]}); usando o Chromium do Playwright`); }
  }
  return { browser: await chromium.launch({ headless: true }), canalUsado: "chromium-playwright" };
}

// ---------- ajudantes de dados ficticios ----------
async function entrar(page: Page) {
  await page.goto(`${BASE}/entrar`);
  await page.fill("#email", BIA.email); await page.fill("#senha", BIA.senha);
  await Promise.all([page.waitForURL(/\/inicio/), page.click("button[type=submit]")]);
}
async function novaGaleria(page: Page, nome: string, data: string, exigeCodigo = true): Promise<{ galeria: string; nome: string }> {
  const post = (rota: string, campos: Record<string, string>) => page.request.post(`${BASE}${rota}`, { form: campos, headers: { origin: BASE }, maxRedirects: 0 });
  const c = await post("/clientes/novo", { nome, whatsapp: "(11) 98877-6655", tipo: "familia" });
  const cliente = /\/clientes\/([0-9a-f-]{36})/.exec(c.headers().location ?? "")![1];
  const e = await post("/ensaios/novo", { cliente, tipo: "familia", data, hora: "10:00", duracao: "60", local: "estudio", confirmar: "1" });
  const ensaio = /\/ensaios\/([0-9a-f-]{36})/.exec(e.headers().location ?? "")![1];
  const campos: Record<string, string> = { ensaio, titulo: `Medicao ${nome}`, texto_marca: `${nome} · #${ensaio.replace(/-/g, "").slice(0, 6).toUpperCase()}`, intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90" };
  if (exigeCodigo) campos.exige_codigo = "1";
  const g = await post("/galerias/nova", campos);
  if (g.status() !== 303) throw new Error(`galeria nao criada (${g.status()})`);
  return { galeria: /\/galerias\/[0-9a-f-]{36}/.exec(g.headers().location ?? "")![0], nome };
}
const arquivos40 = () => Array.from({ length: 40 }, (_, i) => join(IMAGENS, `sintetica-${String(i + 1).padStart(3, "0")}.jpg`));

// ---------- FASE 62 ----------
async function fase62(browser: Browser, canalUsado: string) {
  const arqs = arquivos40();
  if (!arqs.every(existsSync)) throw new Error("faltam as 40 imagens sinteticas");
  const tamanhosEntrada = arqs.map((a) => statSync(a).size);
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const page = await ctx.newPage(); // MESMA aba nas 5 execucoes: estabilidade de lotes seguidos
  const erros: string[] = [];
  page.on("pageerror", (e) => erros.push(e.message));
  page.on("crash", () => erros.push("A ABA TRAVOU (crash)"));
  page.on("close", () => erros.push("a aba foi fechada"));
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, number | number[]>;
    let ultimo = performance.now(); w.__maiorAtraso = 0;
    setInterval(() => { const a = performance.now(); const at = a - ultimo - 100; if (at > (w.__maiorAtraso as number)) w.__maiorAtraso = at; ultimo = a; }, 100);
    // resposta a cliques: atraso entre a criacao do evento e o tratamento na pagina (Playwright dispara cliques reais a cada ~2 s)
    w.__atrasosClique = [];
    document.addEventListener("click", (e) => { (w.__atrasosClique as number[]).push(performance.now() - e.timeStamp); }, true);
  });
  await entrar(page);
  iniciarAmostrador();
  await new Promise((r) => setTimeout(r, 2500));
  const execucoes: Array<Record<string, unknown>> = [];
  let galeriaPrevias = "";
  for (let n = 1; n <= N; n++) {
    const { galeria, nome } = await novaGaleria(page, `Lote Medicao ${n}`, `2027-0${(n % 9) + 1}-15`);
    await page.goto(`${BASE}${galeria}`);
    await page.evaluate(() => { const w = window as unknown as Record<string, number | number[]>; w.__maiorAtraso = 0; w.__atrasosClique = []; });
    const marcos: number[] = []; // fim de cada "concluir"
    const inicioReserva: number[] = [];
    page.on("request", (r) => { if (r.method() === "POST" && /\/fotos$/.test(r.url())) inicioReserva.push(Date.now()); });
    page.on("response", (r) => { if (r.request().method() === "POST" && /\/concluir$/.test(r.url())) marcos.push(Date.now()); });
    const t0 = Date.now();
    await page.setInputFiles("#envio-arquivos", arqs);
    // sonda de cliques durante o processo
    let ocupado = true;
    const sonda = (async () => { while (ocupado) { await new Promise((r) => setTimeout(r, 2000)); if (!ocupado) break; try { await page.mouse.click(5, 5); } catch { /* aba fechada */ } } })();
    await page.locator("#envio").waitFor({ state: "attached" });
    await page.waitForFunction(() => { const e = document.querySelector("#envio"); return !!e && e.getAttribute("data-enviadas") === "40" && e.getAttribute("data-ocupado") === "0"; }, null, { timeout: 1_500_000, polling: 500 });
    const tFim = Date.now();
    ocupado = false; await sonda;
    page.removeAllListeners("request"); page.removeAllListeners("response");
    // processamento por foto = intervalo entre o fim da foto anterior (ou o inicio do envio) e o pedido de reserva (a reserva so e pedida DEPOIS de ler e processar a foto)
    const proc = inicioReserva.map((t, i) => t - (i === 0 ? t0 : marcos[i - 1]));
    const atraso = await page.evaluate(() => (window as unknown as { __maiorAtraso: number }).__maiorAtraso);
    const cliques = await page.evaluate(() => (window as unknown as { __atrasosClique: number[] }).__atrasosClique);
    const heap = await page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null);
    const mem = resumoMemoria(t0, tFim);
    const resumo = await page.locator("#envio-resumo").innerText();
    execucoes.push({
      execucao: n, totalMs: tFim - t0, soProcessamentoMs: proc.reduce((s, v) => s + v, 0), mediaProcessamentoPorFotoMs: proc.reduce((s, v) => s + v, 0) / proc.length, maiorProcessamentoFotoMs: Math.max(...proc),
      porFotoMs: proc, maiorAtrasoTelaMs: atraso, atrasosCliqueMs: cliques, maiorAtrasoCliqueMs: cliques.length ? Math.max(...cliques) : null, qtdCliquesSonda: cliques.length, heapJsMB: heap === null ? null : r1(heap / 1e6), memoria: mem, resumoTela: resumo, errosPagina: [...erros],
    });
    console.log(`[6.2] execucao ${n}/${N}: total ${(tFim - t0) / 1000}s; so processamento ${(proc.reduce((s, v) => s + v, 0) / 1000).toFixed(1)}s; atraso tela ${atraso.toFixed(0)}ms; pico renderer privada ${mem.maiorRendererPrivMB} MB`);
    if (n === 1) {
      // publica e baixa as 40 previas/miniaturas REAIS do navegador (salvas para a fase 6.1 e para conferir tamanhos)
      const pub = await page.request.post(`${BASE}${galeria}/publicar`, { form: { confirmar_nome: nome }, headers: { origin: BASE }, maxRedirects: 0 });
      if (pub.status() !== 303) throw new Error(`publicar falhou ${pub.status()}`);
      galeriaPrevias = join(PASTA, "previas-reais"); mkdirSync(galeriaPrevias, { recursive: true });
      const api = await (await page.request.get(`${BASE}${galeria}/ver/fotos`)).json() as { fotos: Array<{ previa: string; miniatura: string }> };
      const pb: number[] = [], mb: number[] = [];
      for (let i = 0; i < api.fotos.length; i++) {
        const p = Buffer.from(await (await page.request.get(api.fotos[i].previa)).body()); const m = Buffer.from(await (await page.request.get(api.fotos[i].miniatura)).body());
        writeFileSync(join(galeriaPrevias, `previa-${i}.jpg`), p); writeFileSync(join(galeriaPrevias, `mini-${i}.jpg`), m); pb.push(p.length); mb.push(m.length);
      }
      (execucoes[0] as Record<string, unknown>).tamanhosGerados = { fotos: pb.length, previaMaxBytes: Math.max(...pb), previaMediaBytes: Math.round(pb.reduce((s, v) => s + v, 0) / pb.length), miniaturaMaxBytes: Math.max(...mb), miniaturaMediaBytes: Math.round(mb.reduce((s, v) => s + v, 0) / mb.length) };
    }
  }
  // lote extra: falha forcada em 1 arquivo (a conexao do envio da alta da 17a foto cai uma vez); deve terminar com 40
  const { galeria: gF } = await novaGaleria(page, "Lote Falha Forcada", "2027-07-15");
  await page.goto(`${BASE}${gF}`);
  let altas = 0, forcada = false;
  await page.route(/\/galerias\/[0-9a-f-]{36}\/fotos\/[0-9a-f-]{36}\/alta$/, (route) => { altas++; if (altas === 17 && !forcada) { forcada = true; return route.abort("connectionreset"); } return route.continue(); });
  const tF0 = Date.now();
  await page.setInputFiles("#envio-arquivos", arqs);
  await page.waitForFunction(() => { const e = document.querySelector("#envio"); return !!e && e.getAttribute("data-falhas") === "1" && e.getAttribute("data-ocupado") === "0"; }, null, { timeout: 1_500_000, polling: 500 });
  const enviadasAntes = Number(await page.locator("#envio").getAttribute("data-enviadas"));
  await page.locator("#envio-repetir").click();
  await page.waitForFunction(() => { const e = document.querySelector("#envio"); return !!e && e.getAttribute("data-enviadas") === "40" && e.getAttribute("data-ocupado") === "0"; }, null, { timeout: 600_000, polling: 500 });
  const falhaForcada = { enviadasAposPrimeiraRodada: enviadasAntes, enviadasNoFim: 40, falhaProvocada: forcada, totalMs: Date.now() - tF0 };
  console.log(`[6.2] falha forcada: ${JSON.stringify(falhaForcada)}`);
  await page.unroute(/.*/).catch(() => {});
  pararAmostrador();
  const versao = browser.version();
  const ua = await page.evaluate(() => navigator.userAgent);
  const nav = await page.evaluate(() => ({ hardwareConcurrency: navigator.hardwareConcurrency, deviceMemory: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null }));
  await ctx.close();
  return { canalUsado, versaoNavegador: versao, userAgent: ua, nav, tamanhosEntradaMB: { min: r1(Math.min(...tamanhosEntrada) / 1048576), max: r1(Math.max(...tamanhosEntrada) / 1048576), totalMB: r1(tamanhosEntrada.reduce((s, v) => s + v, 0) / 1048576) }, execucoes, falhaForcada, errosAba: erros };
}

// ---------- FASE 61 ----------
async function fase61(browser: Browser) {
  const dirPrev = join(PASTA, "previas-reais");
  if (!existsSync(dirPrev)) throw new Error("rode a fase 62 antes (as previas reais ficam em previas-reais/)");
  const nPrev = readdirSync(dirPrev).filter((f) => f.startsWith("previa-")).length;
  // dono: contexto sem throttling, so para montar a galeria de 60 previas e gerar o link
  const dono = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 }, locale: "pt-BR" });
  const pd = await dono.newPage();
  await entrar(pd);
  const { galeria, nome } = await novaGaleria(pd, "Galeria Sessenta", "2027-08-15");
  for (let i = 0; i < 60; i++) {
    const previa = readFileSync(join(dirPrev, `previa-${i % nPrev}.jpg`)); const mini = readFileSync(join(dirPrev, `mini-${i % nPrev}.jpg`));
    const r = await pd.request.post(`${BASE}${galeria}/fotos`, { data: { nome: `DSC_${String(i + 1).padStart(4, "0")}.jpg`, largura: 2048, altura: 1365, semente: i + 1, bytes: { alta: previa.length, previa: previa.length, miniatura: mini.length } }, headers: { origin: BASE } });
    if (r.status() !== 201) throw new Error(`reserva ${i}: ${r.status()} ${await r.text()}`);
    const id = ((await r.json()) as { foto: { id: string } }).foto.id;
    for (const [v, b] of [["alta", previa], ["previa", previa], ["miniatura", mini]] as const) {
      const p = await pd.request.put(`${BASE}${galeria}/fotos/${id}/${v}`, { data: b, headers: { origin: BASE, "content-type": "image/jpeg" } });
      if (p.status() !== 200) throw new Error(`PUT ${v} ${i}: ${p.status()} ${await p.text()}`);
    }
    if ((await pd.request.post(`${BASE}${galeria}/fotos/${id}/concluir`, { data: {}, headers: { origin: BASE } })).status() !== 200) throw new Error("concluir");
  }
  if ((await pd.request.post(`${BASE}${galeria}/publicar`, { form: { confirmar_nome: nome }, headers: { origin: BASE }, maxRedirects: 0 })).status() !== 303) throw new Error("publicar");
  await pd.goto(`${BASE}${galeria}`);
  await pd.getByRole("button", { name: "Gerar link para a cliente" }).click();
  const link = await pd.locator("#link-url").inputValue();
  const codigo = (await pd.locator("#link-codigo").innerText()).trim();

  const execucoes: Array<Record<string, unknown>> = [];
  let cookieSessao: { name: string; value: string } | null = null;
  for (let n = 1; n <= N; n++) {
    // cada execucao: contexto NOVO (cache vazio), celular 360 x 800
    const ctx: BrowserContext = await browser.newContext({ baseURL: BASE, viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "pt-BR" });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, number | null>;
      w.__tela = null; w.__t4 = null;
      const lido = () => {
        const c = document.getElementById("gal-conteudo"); const aviso = document.getElementById("gal-protecao");
        if (!c || c.hidden || !aviso) return;
        const imgs = [...document.querySelectorAll<HTMLImageElement>("#gal-grade img")].slice(0, 12);
        if (imgs.length >= 1 && w.__t4 === null && imgs.slice(0, 4).every((i) => i.complete && i.naturalWidth > 0)) w.__t4 = performance.now();
        if (imgs.length === 12 && imgs.every((i) => i.complete && i.naturalWidth > 0)) { w.__tela = performance.now(); return; }
      };
      const laco = () => { lido(); if (w.__tela === null) requestAnimationFrame(laco); };
      requestAnimationFrame(laco);
    });
    await page.goto(link);
    await page.fill("#codigo", codigo);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (10 * 1e6) / 8, uploadThroughput: (2 * 1e6) / 8 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const reqs = new Map<string, { url: string; fim: number | null; bytes: number }>();
    let ref: { wall: number; mono: number } | null = null; // relogio do CDP: epoch = wallTime + (timestamp - timestamp de referencia)
    const t0 = Date.now();
    cdp.on("Network.requestWillBeSent", (e: { requestId: string; timestamp: number; wallTime: number; request: { url: string } }) => { if (!ref) ref = { wall: e.wallTime * 1000, mono: e.timestamp }; reqs.set(e.requestId, { url: e.request.url, fim: null, bytes: 0 }); });
    cdp.on("Network.loadingFinished", (e: { requestId: string; timestamp: number; encodedDataLength: number }) => { const r = reqs.get(e.requestId); if (r && ref) { r.fim = ref.wall + (e.timestamp - ref.mono) * 1000; r.bytes = e.encodedDataLength; } });
    // o "toque" em "Abrir a galeria" (a pagina nao tem o botao "Entendi, ver minhas fotos": ver relatorio)
    await Promise.all([page.waitForURL(`${BASE}/galeria`), page.getByRole("button", { name: "Abrir a galeria" }).click()]);
    await page.waitForFunction(() => (window as unknown as { __tela: number | null }).__tela !== null, null, { timeout: 120_000, polling: 100 });
    const tClique = Date.now();
    const tela = await page.evaluate(() => ({ tela: (window as unknown as { __tela: number }).__tela, t4: (window as unknown as { __t4: number | null }).__t4, origem: performance.timeOrigin }));
    // bytes ate a primeira tela = tudo que terminou antes do instante da tela (t0 + tela; aprox. o relogio do navegador)
    const tTelaAbs = tela.origem + tela.tela; // epoch do navegador
    const proximo = (Date.now() - tClique);
    void proximo;
    const ate = (r: { fim: number | null }) => r.fim !== null && r.fim <= tTelaAbs + 5;
    const bytesPrimeira = [...reqs.values()].filter(ate).reduce((s, r) => s + r.bytes, 0);
    const porTipo = (re: RegExp) => [...reqs.values()].filter((r) => ate(r) && re.test(r.url)).reduce((s, r) => s + r.bytes, 0);
    const miniaturas = [...reqs.values()].filter((r) => /\/arquivos\//.test(r.url) && ate(r));
    // tela cheia: toque na 1a miniatura
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>; w.__tVer = null;
      const img = document.getElementById("gal-ver-img") as HTMLImageElement;
      const ini = performance.now();
      document.getElementById("gal-grade")!.addEventListener("click", () => { const t = performance.now(); const laco = () => { if (img.src && img.complete && img.naturalWidth > 0 && (document.getElementById("gal-ver") as HTMLDialogElement).open) w.__tVer = performance.now() - t; else requestAnimationFrame(laco); }; laco(); }, { once: true, capture: true });
      void ini;
    });
    await page.locator("#gal-grade .gal-abrir").first().tap();
    await page.waitForFunction(() => (window as unknown as { __tVer: number | null }).__tVer !== null, null, { timeout: 60_000, polling: 50 });
    const tVer = await page.evaluate(() => (window as unknown as { __tVer: number }).__tVer);
    // espera a vizinha ser pre-carregada (a propria pagina a pede) e entao mede o "proxima foto"
    await new Promise((r) => setTimeout(r, 4000));
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>; w.__tProx = null;
      const img = document.getElementById("gal-ver-img") as HTMLImageElement; const antes = img.src;
      document.getElementById("gal-ver-prox")!.addEventListener("click", () => { const t = performance.now(); const laco = () => { if (img.src !== antes && img.complete && img.naturalWidth > 0) w.__tProx = performance.now() - t; else requestAnimationFrame(laco); }; requestAnimationFrame(laco); }, { once: true, capture: true });
    });
    await page.locator("#gal-ver-prox").tap();
    await page.waitForFunction(() => (window as unknown as { __tProx: number | null }).__tProx !== null, null, { timeout: 60_000, polling: 50 });
    const tProx = await page.evaluate(() => (window as unknown as { __tProx: number }).__tProx);
    const ck = (await ctx.cookies()).find((c) => c.name === "galeria_sessao"); if (ck) cookieSessao = { name: ck.name, value: ck.value };
    const nMiniNaTela = await page.evaluate(() => document.querySelectorAll("#gal-grade img").length);
    execucoes.push({ execucao: n, primeiraTelaMs: r1(tela.tela), quatroPrimeirasMiniaturasMs: tela.t4 === null ? null : r1(tela.t4), bytesTotaisAteMedirTelaCheia: 0, bytesPrimeiraTela: bytesPrimeira, bytesDocumentosEAssets: porTipo(/\/(galeria|assets|api)/), bytesMiniaturas: miniaturas.reduce((s, r) => s + r.bytes, 0), requisicoesArquivos: miniaturas.length, telaCheiaMs: r1(tVer), proximaFotoMs: r1(tProx), miniaturasNaGrade: nMiniNaTela });
    void tTelaAbs; void t0;
    console.log(`[6.1] execucao ${n}/${N}: tela ${tela.tela.toFixed(0)} ms; 12 miniaturas; bytes ${bytesPrimeira}; tela cheia ${tVer.toFixed(0)} ms; proxima ${tProx.toFixed(0)} ms`);
    await ctx.close();
  }

  // tamanhos dos arquivos da galeria de 60 (pela API da propria cliente, em contexto sem limitacao)
  const ctxL = await browser.newContext({ baseURL: BASE });
  const pl = await ctxL.newPage();
  await pl.goto(link); await pl.fill("#codigo", codigo);
  await Promise.all([pl.waitForURL(`${BASE}/galeria`), pl.getByRole("button", { name: "Abrir a galeria" }).click()]);
  const lista = await (await ctxL.request.get(`${BASE}/api/v1/cliente/fotos`)).json() as { fotos: Array<{ previa: string; miniatura: string }> };
  const tamP: number[] = [], tamM: number[] = [];
  for (const f of lista.fotos) { tamP.push((await (await ctxL.request.get(`${BASE}${f.previa}`)).body()).length); tamM.push((await (await ctxL.request.get(`${BASE}${f.miniatura}`)).body()).length); }
  const tamanhos = { fotos: lista.fotos.length, previaMaxBytes: Math.max(...tamP), miniaturaMaxBytes: Math.max(...tamM), previaMediaBytes: Math.round(tamP.reduce((s, v) => s + v, 0) / tamP.length), miniaturaMediaBytes: Math.round(tamM.reduce((s, v) => s + v, 0) / tamM.length) };
  // resposta do servidor local (sem rede): 300 requisicoes sequenciais da pagina e da API, com o cookie da cliente
  const cookies = await ctxL.cookies(); const cookieH = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const medir = async (rota: string, vezes: number) => {
    const ms: number[] = [];
    for (let i = 0; i < vezes + 10; i++) { const a = performance.now(); const r = await fetch(`${BASE}${rota}`, { headers: { cookie: cookieH, host: `127.0.0.1:${PORTA}` } }); await r.arrayBuffer(); if (i >= 10) ms.push(performance.now() - a); if (r.status !== 200) throw new Error(`${rota}: ${r.status}`); }
    return { vezes, p50: r1(pct(ms, 50)), p95: r1(pct(ms, 95)), p99: r1(pct(ms, 99)), max: r1(Math.max(...ms)) };
  };
  const servidorLocal = { paginaGaleria: await medir("/galeria", 300), apiGaleria: await medir("/api/v1/cliente/galeria", 300), apiFotos: await medir("/api/v1/cliente/fotos", 300) };
  await ctxL.close(); await dono.close();
  void cookieSessao;
  return { execucoes, tamanhos, servidorLocal };
}

// ---------- principal ----------
const { browser, canalUsado } = await abrirNavegador();
const saida: Record<string, unknown> = {
  quando: new Date().toISOString(),
  ambiente: { so: `${platform()} ${release()} ${arch()}`, processador: cpus()[0]?.model ?? "sem registro", nucleosLogicos: cpus().length, ramGB: r1(totalmem() / 1024 ** 3), node: process.version, navegadorCanal: canalUsado, navegadorVersao: browser.version() },
  execucoes: N,
};
try {
  if (FASES.includes("62")) saida.fase62 = await fase62(browser, canalUsado);
  if (FASES.includes("61")) saida.fase61 = await fase61(browser);
} catch (e) {
  saida.erro = (e as Error).stack ?? String(e);
  console.error(e);
} finally {
  pararAmostrador();
  writeFileSync(SAIDA, JSON.stringify(saida, null, 2));
  await browser.close().catch(() => {});
  servidor.close();
  await banco.fechar().catch(() => {});
  console.log(`resultado em ${SAIDA}`);
  process.exit(saida.erro ? 1 : 0);
}
void mediana;
