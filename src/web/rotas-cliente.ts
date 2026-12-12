// Rotas da CLIENTE da galeria (G07, TSK-0059): grupo "cliente" do registro. A cliente nao tem login: entra por link + codigo e fica
// com uma sessao em cookie PROPRIO ("galeria_sessao"). Este arquivo NAO usa nada da sessao da fotografa (nem o guarda das telas do painel, nem o cookie dela):
// nenhuma rota aceita as duas sessoes (meta-teste em test/isolamento-estudios.test.ts confere o codigo-fonte).
//
//  GET  /g/<token>  -> so uma PAGINA (botao e campo do codigo). Nao cria sessao, nao registra acesso, nao conta tentativa: o
//                      pre-visualizador do WhatsApp e o antivirus abrem o link sozinhos (plano, secao 11 item 1).
//  POST /g/<token>  -> troca token (+ codigo) por sessao NOVA e responde 303 para /galeria (endereco SEM token).
//  GET  /galeria    -> pagina minima de "galeria aberta" (a galeria completa e a G09).
//
// Token inexistente, vencido, revogado ou de galeria nao publicada: UMA resposta (mesmo status e mesmo corpo). O token nunca e escrito
// em corpo de resposta, log, auditoria nem registro de acesso: o formulario envia para o proprio endereco (action vazia).
import type { Configuracao } from "../nucleo/config.ts";
import {
  encerrarSessaoCliente, lerGaleriaDaCliente, localizarLink, parametrosCliente, sessaoDaCliente, trocarPorSessao,
  type LinkEncontrado, type SessaoCliente,
} from "../nucleo/galeria-cliente.ts";
import { casar } from "./registro-rotas.ts";
import { html, bruto, type HtmlSeguro } from "./html.ts";
import { CABECA, alerta } from "./pagina.ts";
import { COOKIE_CLIENTE } from "./arquivos.ts";
import { lerCookie, lerFormulario, textoSimples } from "./rotas-auth.ts";
import { jsonErro } from "./respostas.ts";
import { CABECALHOS_CLIENTE, origemConfere } from "./seguranca.ts";
import { MARCADOR_TEMA } from "./tema.ts";

/** Atributos do cookie da cliente. Path=/ e necessario: ele precisa chegar a /galeria, /api/v1/cliente e /arquivos (um unico Path nao cobre os tres prefixos). */
function atributos(config: Configuracao, maxAgeSeg?: number): string {
  return `HttpOnly; SameSite=Lax; Path=/${maxAgeSeg !== undefined ? `; Max-Age=${maxAgeSeg}` : ""}${config.cookieSeguro ? "; Secure" : ""}`;
}
export const cookieSessaoCliente = (token: string, expiraEm: Date | string, config: Configuracao): string =>
  `${COOKIE_CLIENTE}=${token}; ${atributos(config, Math.max(0, Math.floor((new Date(expiraEm).getTime() - Date.now()) / 1000)))}`;
export const cookieClienteLimpo = (config: Configuracao): string => `${COOKIE_CLIENTE}=; ${atributos(config, 0)}`;

function paginaCliente(titulo: string, conteudo: HtmlSeguro): string {
  return html`<!doctype html>
<html lang="pt-BR" ${bruto(MARCADOR_TEMA)}>
<head>
${bruto(CABECA)}
<meta name="robots" content="noindex, nofollow">
<title>${titulo}</title>
</head>
<body>
<main class="auth" id="main"><div class="auth-caixa"><p class="auth-marca">Primeira Luz</p>${conteudo}</div></main>
</body>
</html>
`.valor;
}

function htmlCliente(corpo: string, status: number, extras: Record<string, string> = {}): Response {
  return new Response(corpo, { status, headers: { ...CABECALHOS_CLIENTE, ...extras } });
}
function redirecionarCliente(para: string, cookie: string): Response {
  const h = new Headers({ location: para, "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "origin" });
  h.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers: h });
}

/** A resposta UNICA de link/sessao indisponivel (L1): igual para token errado, vencido, revogado e galeria nao publicada. */
const TEXTO_INDISPONIVEL = "Este link não está disponível. Ele pode ter vencido ou ter sido substituído. Peça um novo link à sua fotógrafa.";
function paginaIndisponivel(status: number, extras: Record<string, string> = {}): Response {
  return htmlCliente(paginaCliente("Link indisponível", html`<div class="card"><h1>Link indisponível</h1><p>${TEXTO_INDISPONIVEL}</p></div>`), status, extras);
}

function formularioLink(o: { exigeCodigo: boolean; aviso?: HtmlSeguro }): string {
  return paginaCliente("Abrir galeria", html`<div class="card">
<h1>Sua galeria de fotos</h1>
${o.aviso ?? ""}
<p>${o.exigeCodigo ? "Digite o código de 6 números que a sua fotógrafa enviou em outra mensagem e toque em abrir." : "Toque em abrir para ver as suas fotos."}</p>
<form method="post" action="" novalidate>
${o.exigeCodigo ? html`<div class="field"><label for="codigo">Código de 6 números</label>
<input type="text" id="codigo" name="codigo" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" required></div>` : ""}
<button class="btn btn-block" type="submit">Abrir a galeria</button>
</form></div>`);
}

export async function rotaClienteLink(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const m = casar("cliente-link", url.pathname);
  if (!m) return null;
  const banco = config.banco;
  const chaves = config.arquivos?.chaves;
  if (!banco || !chaves) return null;
  const p = parametrosCliente(config.galeriaCliente);
  const token = m[1];
  const post = request.method === "POST";
  if (request.method !== "GET" && request.method !== "HEAD" && !post) return textoSimples(405, "Metodo nao permitido.");

  if (!post) {
    // GET: so mostra a pagina. NADA e criado, gravado ou contado aqui.
    const l = await localizarLink(banco, token);
    if (!l) return paginaIndisponivel(404);
    return paginaDoLink(l, p.bloqueioSeg);
  }

  if (!origemConfere(request, config.porta)) return textoSimples(403, "Origem nao permitida.");
  const f = await lerFormulario(request);
  if (!f) return textoSimples(400, "Requisicao invalida.");
  const r = await trocarPorSessao(banco, chaves, token, (f.get("codigo") ?? "").slice(0, 40), p);
  if (r.tipo === "invalido") return paginaIndisponivel(404);
  if (r.tipo === "codigo_errado") {
    return htmlCliente(formularioLink({ exigeCodigo: true, aviso: alerta("error", "Código incorreto.", " Confira o código e tente de novo. Depois de 5 erros seguidos o link fica bloqueado por um tempo.") }), 401);
  }
  if (r.tipo === "bloqueado") return htmlCliente(paginaBloqueado(r.ate), 429, { "retry-after": String(Math.max(1, Math.ceil((r.ate ? new Date(r.ate).getTime() - Date.now() : p.bloqueioSeg * 1000) / 1000))) });
  // sessao nova SEMPRE; se o aparelho ja trazia uma sessao, ela e encerrada (cookie antigo deixa de valer)
  await encerrarSessaoCliente(banco, lerCookie(request, COOKIE_CLIENTE));
  return redirecionarCliente("/galeria", cookieSessaoCliente(r.sessaoToken, r.expiraEm, config));
}

function paginaDoLink(l: LinkEncontrado, bloqueioSeg: number): Response {
  const bloqueado = l.bloqueadoAte !== null && new Date(l.bloqueadoAte).getTime() > Date.now();
  if (bloqueado) return htmlCliente(paginaBloqueado(l.bloqueadoAte), 429, { "retry-after": String(Math.max(1, Math.ceil((new Date(l.bloqueadoAte!).getTime() - Date.now()) / 1000) || bloqueioSeg)) });
  return htmlCliente(formularioLink({ exigeCodigo: l.exigeCodigo }), 200);
}

function paginaBloqueado(ate: Date | string | null): string {
  const min = ate ? Math.max(1, Math.ceil((new Date(ate).getTime() - Date.now()) / 60000)) : null;
  return paginaCliente("Link bloqueado por um tempo", html`<div class="card"><h1>Link bloqueado por um tempo</h1>
${alerta("warn", "Muitas tentativas com código incorreto.", html` Por segurança, este link está bloqueado${min ? html` por cerca de ${min} ${min === 1 ? "minuto" : "minutos"}` : ""}. Tente de novo mais tarde ou peça um novo link à sua fotógrafa.`)}</div>`);
}

/** Resultado do guarda da sessao da cliente: a sessao (e o cookie renovado) ou a resposta de recusa. */
export async function exigirSessaoCliente(request: Request, config: Configuracao, formato: "html" | "json" = "html"): Promise<{ sessao: SessaoCliente; cookie: string } | { resposta: Response }> {
  const banco = config.banco!;
  const cookie = lerCookie(request, COOKIE_CLIENTE);
  const s = await sessaoDaCliente(banco, cookie, parametrosCliente(config.galeriaCliente));
  if (!s) {
    // API (G08): 401 em JSON, sem HTML. A mesma resposta para cookie ausente, falso, de outra pessoa, vencido ou de link revogado.
    if (formato === "json") {
      const r = jsonErro(401, "nao_autenticada", "Sessão inexistente ou vencida. Abra o link da galeria de novo.");
      if (cookie) r.headers.append("set-cookie", cookieClienteLimpo(config));
      return { resposta: r };
    }
    return { resposta: paginaIndisponivel(401, cookie ? { "set-cookie": cookieClienteLimpo(config) } : {}) };
  }
  return { sessao: s, cookie: cookieSessaoCliente(cookie!, s.expiraEm, config) };
}

export async function rotaClienteGaleria(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const m = casar("cliente-galeria", url.pathname);
  if (!m) return null;
  if (!config.banco || !config.arquivos) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return textoSimples(405, "Metodo nao permitido.");
  const g = await exigirSessaoCliente(request, config);
  if ("resposta" in g) return g.resposta;
  const dados = await lerGaleriaDaCliente(config.banco, g.sessao);
  if (!dados) {
    // galeria despublicada (ou previas vencidas): a sessao continua, mas nao ha nada para mostrar. Mensagem humana.
    return htmlCliente(paginaCliente("Galeria indisponível", html`<div class="card"><h1>Galeria indisponível no momento</h1>
<p>A sua fotógrafa tirou esta galeria do ar por enquanto. Fale com ela para saber quando as fotos voltam a ficar disponíveis.</p></div>`), 404, { "set-cookie": g.cookie });
  }
  return htmlCliente(paginaCliente(`Galeria: ${dados.titulo}`, html`<div class="card"><h1>${dados.titulo}</h1>
<p>Galeria aberta. ${dados.fotos === 1 ? "Há 1 foto" : `Há ${dados.fotos} fotos`} para você ver.</p>
<p class="muted">A visualização das fotos chega na próxima atualização.</p></div>`), 200, { "set-cookie": g.cookie });
}
