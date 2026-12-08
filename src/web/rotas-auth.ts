// Rotas de login, sessao e saida (US-E1-01). Somente APIs Web.
import type { Configuracao } from "../nucleo/config.ts";
import { casar } from "./registro-rotas.ts";
import type { EstadoSessao } from "../nucleo/autenticacao.ts";
import { html } from "./html.ts";
import { paginaSimples, pagina, alerta, campoTexto } from "./pagina.ts";
import { CABECALHOS_HTML, origemConfere } from "./seguranca.ts";
import { MSG, campoObrigatorio } from "./mensagens.ts";

export const COOKIE = "sessao";
const LIMITE_CORPO = 8192;

/** Mensagem unica para qualquer falha (e-mail inexistente, senha errada, conta bloqueada): nada e revelado. */
export function mensagemFalha(maxTentativas: number, bloqueioMinutos: number): string {
  return ` E-mail ou senha incorretos. Confira os dados e tente de novo. Após ${maxTentativas} tentativas seguidas sem sucesso, o acesso fica bloqueado por ${bloqueioMinutos} minutos.`;
}

export function lerCookie(request: Request, nome: string): string | null {
  for (const parte of (request.headers.get("cookie") ?? "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === nome) return parte.slice(i + 1).trim();
  }
  return null;
}

function atributos(config: Configuracao): string {
  return `HttpOnly; SameSite=Strict; Path=/${config.cookieSeguro ? "; Secure" : ""}`;
}
const cookieNovo = (token: string, c: Configuracao) => `${COOKIE}=${token}; ${atributos(c)}`;
const cookieLimpo = (c: Configuracao) => `${COOKIE}=; Max-Age=0; ${atributos(c)}`;

export function htmlResp(corpo: string, status = 200, extras: Record<string, string> = {}): Response {
  return new Response(corpo, { status, headers: { ...CABECALHOS_HTML, ...extras } });
}
export function redirecionar(para: string, cookie?: string): Response {
  const h = new Headers({ location: para, "cache-control": "no-store" });
  if (cookie) h.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers: h });
}
export function textoSimples(status: number, texto: string): Response {
  return new Response(texto, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

function telaLogin(o: { aviso?: ReturnType<typeof alerta>; email?: string; erroEmail?: string; erroSenha?: string }): string {
  return paginaSimples("Entrar", html`<div class="card">
<h1>Entrar</h1>
${o.aviso ?? ""}
<form method="post" action="/entrar">
${campoTexto({ id: "email", nome: "email", rotulo: "E-mail", tipo: "email", valor: o.email ?? "", obrigatorio: true, erro: o.erroEmail, autocompletar: "username" })}
${campoTexto({ id: "senha", nome: "senha", rotulo: "Senha", tipo: "password", obrigatorio: true, erro: o.erroSenha, autocompletar: "current-password", dica: "Você pode colar a senha do seu gerenciador de senhas." })}
<button class="btn btn-block" type="submit">Entrar</button>
</form>
</div>`);
}

export async function lerFormulario(request: Request): Promise<URLSearchParams | null> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  const texto = await request.text();
  if (texto.length > LIMITE_CORPO) return null;
  return new URLSearchParams(texto);
}

export async function rotaAuth(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const auth = config.autenticacao;
  if (!auth) return null;
  const casou = casar("auth", url.pathname);
  if (!casou) return null;
  const caminho = casou[0];
  const metodo = request.method;
  const ehPost = metodo === "POST";
  if (metodo !== "GET" && metodo !== "HEAD" && !ehPost) return textoSimples(405, "Metodo nao permitido.");

  // toda requisicao POST: checagem de origem ANTES de qualquer outra coisa
  if (ehPost && !origemConfere(request, config.porta)) return textoSimples(403, "Origem nao permitida.");

  if (caminho === "/") return redirecionar("/inicio");

  if (caminho === "/entrar") {
    if (!ehPost) {
      const aviso = url.searchParams.get("expirou") === "1" ? alerta("info", "Sua sessão terminou por inatividade.", " Entre de novo para continuar. Nada do que você salvou foi perdido.") : undefined;
      return htmlResp(telaLogin({ aviso }));
    }
    const f = await lerFormulario(request);
    if (!f) return textoSimples(400, "Requisicao invalida.");
    const email = f.get("email") ?? "";
    const senha = f.get("senha") ?? "";
    if (email.trim() === "" || senha === "") {
      return htmlResp(telaLogin({
        email: email.slice(0, 254),
        erroEmail: email.trim() === "" ? campoObrigatorio("E-mail") : undefined,
        erroSenha: senha === "" ? campoObrigatorio("Senha") : undefined,
      }), 400);
    }
    const r = await auth.login(email, senha);
    if (!r.ok) {
      const { maxTentativas, bloqueioMinutos } = auth.opcoes;
      return htmlResp(telaLogin({
        email: email.slice(0, 254),
        aviso: alerta("error", "Não foi possível entrar.", mensagemFalha(maxTentativas, bloqueioMinutos)),
      }), 401);
    }
    return redirecionar("/inicio", cookieNovo(r.token, config));
  }

  if (caminho === "/sair") {
    if (!ehPost) {
      return htmlResp(paginaSimples("Sair", html`<div class="card"><h1>Sair</h1>
<p>Deseja encerrar a sessão neste computador?</p>
<form method="post" action="/sair"><button class="btn btn-block" type="submit">Sair</button></form>
<p><a href="/inicio">Voltar ao início</a></p></div>`));
    }
    await auth.sair(lerCookie(request, COOKIE));
    return redirecionar("/entrar", cookieLimpo(config));
  }

  return null; // /inicio fica em rotas-inicio.ts
}

export type SessaoAtiva = Extract<EstadoSessao, { estado: "ativa" }>;

/** Guarda das telas protegidas: sessao ativa ou redirecionamento ao login (expirada leva o aviso). */
export async function exigirSessao(request: Request, config: Configuracao): Promise<{ sessao: SessaoAtiva } | { resposta: Response }> {
  const cookie = lerCookie(request, COOKIE);
  const s = await config.autenticacao!.sessao(cookie);
  if (s.estado === "ativa") return { sessao: s };
  if (s.estado === "expirada") return { resposta: redirecionar("/entrar?expirou=1", cookieLimpo(config)) };
  return { resposta: redirecionar("/entrar", cookie ? cookieLimpo(config) : undefined) };
}
