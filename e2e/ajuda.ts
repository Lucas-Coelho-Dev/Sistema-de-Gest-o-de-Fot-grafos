// Ajudantes comuns da suite e2e. Usuarios FICTICIOS da semente (relatorios/e1.md).
import { expect, request as pwRequest, type Page, type APIRequestContext } from "@playwright/test";

export const BASE = "http://127.0.0.1:4331";
export const ANA = { email: "ana.ficticia@exemplo.test", senha: "Senha-Ficticia-A-123" };
export const BIA = { email: "bia.ficticia@exemplo.test", senha: "Senha-Ficticia-B-456" };
export const UUID_INEXISTENTE = "00000000-0000-4000-8000-000000000000";

export async function entrarPelaTela(page: Page, u = ANA) {
  await page.goto("/entrar");
  await page.fill("#email", u.email);
  await page.fill("#senha", u.senha);
  await Promise.all([page.waitForURL(/\/inicio/), page.click("button[type=submit]")]);
}

/** Entra por requisicao (sem tela) com o mesmo user agent do perfil e devolve o contexto autenticado. */
export async function entrarPorApi(userAgent: string | undefined, u: { email: string; senha: string }): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: BASE, userAgent });
  const r = await ctx.post("/entrar", { form: { email: u.email, senha: u.senha }, headers: { origin: BASE }, maxRedirects: 0 });
  expect(r.status()).toBe(303);
  return ctx;
}

const reEnsaio = /href="(\/ensaios\/[0-9a-f-]{36})"/;
const reCliente = /href="(\/clientes\/[0-9a-f-]{36})"/g;

/** Primeiro cliente e primeiro ensaio (achado pela ficha de algum cliente) do usuario logado em `ctx`. */
export async function descobrir(ctx: APIRequestContext): Promise<{ cliente: string; nomeCliente: string; ensaio: string; galeria: string }> {
  const lista = await (await ctx.get("/clientes")).text();
  const links = [...new Set([...lista.matchAll(reCliente)].map((m) => m[1]))];
  expect(links.length).toBeGreaterThan(0);
  const ancora = new RegExp(`<a[^>]*href="${links[0]}"[^>]*>([\\s\\S]*?)</a>`).exec(lista)?.[1] ?? "";
  const nomeCliente = ancora.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 2).join(" ");
  for (const c of links) {
    const ficha = await (await ctx.get(c)).text();
    const e = reEnsaio.exec(ficha)?.[1];
    if (e) return { cliente: c, nomeCliente, ensaio: e, galeria: await galeriaDoEnsaio(ctx, e) };
  }
  throw new Error("nenhum ensaio encontrado na semente");
}

const reGaleria = /href="(\/galerias\/[0-9a-f-]{36})"/;

/** Galeria do ensaio (G03): a que ja existe ou, se nao houver, cria pela tela (POST real). Varios perfis podem chamar ao mesmo tempo. */
export async function galeriaDoEnsaio(ctx: APIRequestContext, ensaio: string): Promise<string> {
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const existente = reGaleria.exec(await (await ctx.get(ensaio)).text())?.[1];
    if (existente) return existente;
    const id = ensaio.split("/").pop()!;
    const r = await ctx.post("/galerias/nova", {
      form: { ensaio: id, titulo: "Galeria do ensaio (e2e)", texto_marca: `Cliente Ficticia · #${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`, intensidade: "40", limite_previas: "60", limite_finais: "40", previas_dias: "90", exige_codigo: "1" },
      headers: { origin: BASE }, maxRedirects: 0,
    });
    const criada = /\/galerias\/([0-9a-f-]{36})/.exec(r.headers().location ?? "")?.[0];
    if (r.status() === 303 && criada) return criada;
  }
  throw new Error("nao foi possivel obter a galeria do ensaio");
}

/** As telas do painel (login incluso) das TSK-0041, com os caminhos reais. */
export function telasPainel(d: { cliente: string; ensaio: string; galeria: string }): [string, string][] {
  return [
    ["inicio", "/inicio"], ["clientes", "/clientes"], ["clientes-novo", "/clientes/novo"], ["ficha", d.cliente],
    ["saude", `${d.cliente}/saude`], ["consentimentos", `${d.cliente}/consentimentos`],
    ["ensaio", d.ensaio], ["ensaio-novo", "/ensaios/novo"],
    ["agenda-dia", "/agenda?visao=dia"], ["agenda-semana", "/agenda?visao=semana"], ["agenda-mes", "/agenda?visao=mes"],
    ["mensagem", `${d.ensaio}/mensagem/confirmar`], ["historico", "/auditoria"], ["configuracoes", "/configuracoes"],
    ["galerias", "/galerias"], ["galeria-nova", "/galerias/nova"], ["galeria-ficha", d.galeria], ["galeria-editar", `${d.galeria}/editar`], ["galeria-ver", `${d.galeria}/ver`],
  ];
}

export interface Acoes { links: string[]; botoes: string[]; formularios: string[]; soon: string[] }

/** Links, botoes e formularios ALCANCAVEIS: visiveis; o menu "Mais" (details) e aberto antes de contar. */
export async function acoesAlcancaveis(page: Page): Promise<Acoes> {
  await page.evaluate(() => document.querySelectorAll(".nav details").forEach((d) => ((d as HTMLDetailsElement).open = true)));
  const r = await page.evaluate(() => {
    const vis = (el: Element) => { const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return b.width > 0 && b.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
    const links = [...document.querySelectorAll("a[href]")].filter(vis).map((a) => a.getAttribute("href") ?? "");
    const botoes = [...document.querySelectorAll("button, input[type=submit]")].filter(vis).map((b) => ((b.textContent || (b as HTMLInputElement).value || "").trim()));
    const formularios = [...document.querySelectorAll("form")].map((f) => `${(f.getAttribute("method") || "get").toUpperCase()} ${f.getAttribute("action") ?? ""}`);
    const soon = [...document.querySelectorAll(".nav .soon")].filter(vis).map((x) => (x.textContent ?? "").trim());
    const u = (a: string[]) => [...new Set(a)].sort();
    return { links: u(links), botoes: u(botoes), formularios: u(formularios), soon: u(soon) };
  });
  await page.evaluate(() => document.querySelectorAll(".nav details").forEach((d) => ((d as HTMLDetailsElement).open = false)));
  return r;
}

/** Larguras para o teste de rolagem horizontal. */
export async function medirRolagem(page: Page) {
  return page.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), iw: window.innerWidth }));
}

/** Coleta erros de console, de pagina, requisicoes falhas e requisicoes externas. */
export function vigiarErros(page: Page): string[] {
  const erros: string[] = [];
  page.on("pageerror", (e) => erros.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // webkit: folha injetada pelo proprio screenshot do Playwright (nao e do app)
    if (m.type() === "error" && !/Refused to apply a stylesheet/.test(m.text())) erros.push(`console: ${m.text().slice(0, 80)}`);
  });
  page.on("requestfailed", (r) => erros.push(`requisicao falhou: ${r.url()}`));
  page.on("request", (r) => { if (!/^(http:\/\/127\.0\.0\.1:4331|data:|blob:|about:)/.test(r.url())) erros.push(`requisicao externa: ${r.url()}`); });
  return erros;
}

export interface AlvoPequeno { seletor: string; texto: string; w: number; h: number }

/**
 * Alvos interativos visiveis com largura ou altura < 44 px (TSK-0048).
 * Excecoes justificadas (WCAG 2.5.8): link dentro de texto corrido (p, .prosa, li.texto, small);
 * caixa de marcar/opcao (22 px) cujo rotulo associado (que tambem marca a opcao ao tocar) tem >= 44 px; elementos fora da tela (skip-link).
 * Os <details> sao abertos antes para medir os itens do menu "Mais".
 */
export async function alvosPequenos(page: Page, minimo = 44): Promise<AlvoPequeno[]> {
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => ((d as HTMLDetailsElement).open = true)));
  return page.evaluate((min) => {
    const sel = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button]";
    const descrever = (e: Element) => {
      const cls = (e.getAttribute("class") || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => "." + c).join("");
      const id = e.id ? "#" + e.id : "";
      const pai = e.parentElement ? e.parentElement.tagName.toLowerCase() + (e.parentElement.getAttribute("class") || "").trim().split(/\s+/).filter(Boolean).slice(0, 1).map((c) => "." + c).join("") : "";
      return `${pai} > ${e.tagName.toLowerCase()}${id}${cls}`;
    };
    const lista: { seletor: string; texto: string; w: number; h: number }[] = [];
    for (const e of document.querySelectorAll(sel)) {
      const b = e.getBoundingClientRect(); const cs = getComputedStyle(e);
      if (b.width <= 0 || b.height <= 0 || cs.visibility === "hidden" || cs.display === "none") continue;
      if (b.right <= 0 || b.left < -1000) continue; // skip-link fora da tela
      if (e.matches("a") && e.closest("p, .prosa, li.texto, small")) continue; // excecao: link em texto corrido
      if (e.matches("input[type=checkbox], input[type=radio]")) { // controle equivalente: o rotulo associado (clicavel) e o alvo
        const rot = (e as HTMLInputElement).labels?.[0];
        if (rot) { const l = rot.getBoundingClientRect(); if (l.width >= min && l.height >= min) continue; }
      }
      if (b.width < min - 0.5 || b.height < min - 0.5) {
        lista.push({ seletor: descrever(e), texto: (e.textContent || (e as HTMLInputElement).value || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 30), w: Math.round(b.width), h: Math.round(b.height) });
      }
    }
    return lista;
  }, minimo);
}
