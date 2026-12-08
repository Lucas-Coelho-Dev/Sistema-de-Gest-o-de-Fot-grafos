// Tema claro/escuro/automatico. Preferencia em cookie "tema" (lista fechada, sem dado pessoal), lida no servidor.
// Sem JavaScript e sem estilo inline: o seletor e um formulario POST /preferencias/tema. Somente APIs Web.
import { hostsPermitidos, type Configuracao } from "../nucleo/config.ts";
import { html, type HtmlSeguro } from "./html.ts";
import { origemConfere } from "./seguranca.ts";

export const TEMAS = ["automatico", "claro", "escuro"] as const;
export type Tema = (typeof TEMAS)[number];
export const TEMA_PADRAO: Tema = "automatico";
export const ROTULO_TEMA: Record<Tema, string> = { automatico: "Automático", claro: "Claro", escuro: "Escuro" };
export const COOKIE_TEMA = "tema";
const UM_ANO = 31_536_000;

/** Marcador que as paginas escrevem no <html>; o servidor troca pelo tema escolhido (aplicarTema). */
export const MARCADOR_TEMA = 'data-tema="automatico"';

export const ehTema = (v: unknown): v is Tema => typeof v === "string" && (TEMAS as readonly string[]).includes(v);

/** Tema do cookie; qualquer valor fora da lista (ou sem cookie) vira o padrao. */
export function temaDoPedido(request: Request): Tema {
  for (const parte of (request.headers.get("cookie") ?? "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === COOKIE_TEMA) {
      const v = parte.slice(i + 1).trim();
      return ehTema(v) ? v : TEMA_PADRAO;
    }
  }
  return TEMA_PADRAO;
}

/**
 * Caminho interno seguro para redirecionar: comeca com "/", nao com "//" nem "/\", sem barra invertida, sem
 * controles/espacos, e nao aponta para a propria rota do seletor. Qualquer outra coisa: null.
 */
export function caminhoInterno(valor: unknown): string | null {
  if (typeof valor !== "string" || valor.length === 0 || valor.length > 300) return null;
  if (!/^\/(?![\/\\])/.test(valor)) return null;
  // so ASCII imprimivel: Headers lanca erro com caractere acima de U+00FF (daria 400); controles, espacos e barra invertida tambem recusados
  if (/[^\u0021-\u007e]|\\/.test(valor)) return null;
  if (/^\/preferencias\/tema(?:[?#]|$)/.test(valor)) return null;
  return valor;
}

/** Corpo do formulario (urlencoded, ate 2 KB). */
async function lerCorpo(request: Request): Promise<URLSearchParams | null> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  const texto = await request.text();
  return texto.length > 2048 ? null : new URLSearchParams(texto);
}

function destino(request: Request, campo: string | null, porta: number): string {
  const direto = caminhoInterno(campo);
  if (direto) return direto;
  // tela atual: pelo Referer (so se for o proprio site)
  try {
    const ref = request.headers.get("referer");
    if (ref) { const u = new URL(ref);
      if (hostsPermitidos(porta).map((h) => `http://${h}`).includes(u.origin.toLowerCase())) { const c = caminhoInterno(u.pathname + u.search); if (c) return c; } }
  } catch { /* sem Referer valido */ }
  return "/";
}

/** POST /preferencias/tema (publica: vale no login e na landing). Nao toca em banco nem em sessao. */
export async function rotaTema(request: Request, _url: URL, config: Configuracao): Promise<Response> {
  const base = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
  if (request.method !== "POST") return new Response("Metodo nao permitido.", { status: 405, headers: { ...base, allow: "POST" } });
  if (!origemConfere(request, config.porta)) return new Response("Origem nao permitida.", { status: 403, headers: base });
  const f = await lerCorpo(request);
  if (!f) return new Response("Requisicao invalida.", { status: 400, headers: base });
  const h = new Headers({ location: destino(request, f.get("voltar"), config.porta), "cache-control": "no-store" });
  const escolhido = f.get("tema");
  if (ehTema(escolhido)) h.append("set-cookie", `${COOKIE_TEMA}=${escolhido}; Path=/; Max-Age=${UM_ANO}; SameSite=Lax; HttpOnly${config.cookieSeguro ? "; Secure" : ""}`);
  // valor fora da lista: ignorado (nenhum cookie e gravado), mas o redirecionamento acontece
  return new Response(null, { status: 303, headers: h });
}

/** Troca o marcador do <html> pelo tema do cookie em respostas HTML. Outras respostas passam intactas. */
export async function aplicarTema(request: Request, resposta: Response): Promise<Response> {
  if (!(resposta.headers.get("content-type") ?? "").startsWith("text/html") || resposta.body === null) return resposta;
  const tema = temaDoPedido(request);
  if (tema === TEMA_PADRAO) return resposta;
  const corpo = (await resposta.text()).replace(MARCADOR_TEMA, `data-tema="${tema}"`);
  return new Response(corpo, { status: resposta.status, headers: resposta.headers });
}

/** Seletor de tema: tres botoes num formulario. O atual e destacado por CSS (data-tema do <html>). */
export function seletorTema(): HtmlSeguro {
  return html`<form class="tema-form" method="post" action="/preferencias/tema"><fieldset><legend>Tema</legend><div class="tema-opcoes">${TEMAS.map((t) => html`<button class="tema-op" type="submit" name="tema" value="${t}">${ROTULO_TEMA[t]}</button>`)}</div></fieldset></form>`;
}
