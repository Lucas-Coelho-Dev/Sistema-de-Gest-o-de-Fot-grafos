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
export async function descobrir(ctx: APIRequestContext): Promise<{ cliente: string; nomeCliente: string; ensaio: string }> {
  const lista = await (await ctx.get("/clientes")).text();
  const links = [...new Set([...lista.matchAll(reCliente)].map((m) => m[1]))];
  expect(links.length).toBeGreaterThan(0);
  const ancora = new RegExp(`<a[^>]*href="${links[0]}"[^>]*>([\\s\\S]*?)</a>`).exec(lista)?.[1] ?? "";
  const nomeCliente = ancora.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 2).join(" ");
  for (const c of links) {
    const ficha = await (await ctx.get(c)).text();
    const e = reEnsaio.exec(ficha)?.[1];
    if (e) return { cliente: c, nomeCliente, ensaio: e };
  }
  throw new Error("nenhum ensaio encontrado na semente");
}

/** As 15 telas do painel (login incluso) das TSK-0041, com os caminhos reais. */
export function telasPainel(d: { cliente: string; ensaio: string }): [string, string][] {
  return [
    ["inicio", "/inicio"], ["clientes", "/clientes"], ["clientes-novo", "/clientes/novo"], ["ficha", d.cliente],
    ["saude", `${d.cliente}/saude`], ["consentimentos", `${d.cliente}/consentimentos`],
    ["ensaio", d.ensaio], ["ensaio-novo", "/ensaios/novo"],
    ["agenda-dia", "/agenda?visao=dia"], ["agenda-semana", "/agenda?visao=semana"], ["agenda-mes", "/agenda?visao=mes"],
    ["mensagem", `${d.ensaio}/mensagem/confirmar`], ["historico", "/auditoria"], ["configuracoes", "/configuracoes"],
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
