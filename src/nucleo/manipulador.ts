// Manipulador no formato fetch dos Workers. Somente APIs Web (Request/Response/URL).
import { hostsPermitidos, type Configuracao } from "./config.ts";
import { CSS_APP } from "../web/estilos.ts";
import { CABECALHOS_CSS, CABECALHOS_HTML, CABECALHOS_FONTE, CABECALHOS_ICONES, CABECALHOS_JS } from "../web/seguranca.ts";
import { FONTES_BASE64, SPRITE_ICONES } from "../web/assets-embutidos.ts";
import { paginaExemplo } from "../web/exemplo.ts";
import { paginaLanding } from "../web/landing.ts";
import { CSS_LANDING } from "../web/landing-estilos.ts";
import { IMAGENS_LANDING } from "../web/assets-landing.ts";
import { rotaProvas } from "../web/provas.ts";
import { rotaArquivos } from "../web/arquivos.ts";
import { rotaAuth } from "../web/rotas-auth.ts";
import { rotaConfiguracao } from "../web/rotas-configuracao.ts";
import { rotaClientes } from "../web/rotas-clientes.ts";
import { rotaSensivel } from "../web/rotas-sensivel.ts";
import { rotaEnsaios } from "../web/rotas-ensaios.ts";
import { rotaMensagens } from "../web/rotas-mensagens.ts";
import { rotaAuditoria } from "../web/rotas-auditoria.ts";
import { rotaInicio } from "../web/rotas-inicio.ts";
import { rotaAgenda } from "../web/rotas-agenda.ts";
import { rotaGalerias } from "../web/rotas-galerias.ts";
import { rotaFotos } from "../web/rotas-fotos.ts";
import { rotaClienteEntrega, rotaClienteGaleria, rotaClienteLink } from "../web/rotas-cliente.ts";
import { rotaClienteApi } from "../web/rotas-cliente-api.ts";
import { JS_ENVIO, JS_ENVIO_PROC, JS_ENVIO_WORKER, JS_VER } from "../web/envio-js.ts";
import { JS_GALERIA_CLIENTE } from "../web/galeria-cliente-js.ts";
import { JS_COPIAR } from "../web/copiar-js.ts";
import { JS_ENTREGA_CLIENTE } from "../web/entrega-cliente-js.ts";
import { JS_ENTREGA_PAINEL } from "../web/entrega-painel-js.ts";
import { resolverRota } from "../web/registro-rotas.ts";
import { aplicarTema, rotaTema } from "../web/tema.ts";

const CABECALHOS_SEGUROS = {
  "content-type": "text/plain; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

type Tratador = (request: Request, url: URL, config: Configuracao) => Promise<Response | null>;
/** id do registro -> funcao. O teste exige uma entrada para cada id "app" do registro (e nenhuma a mais). */
export const TRATADORES_APP: Record<string, Tratador> = {
  auth: rotaAuth, inicio: rotaInicio, auditoria: rotaAuditoria, mensagens: rotaMensagens, configuracao: rotaConfiguracao,
  clientes: rotaClientes, sensivel: rotaSensivel, ensaios: rotaEnsaios, agenda: rotaAgenda, galerias: rotaGalerias, fotos: rotaFotos,
};
/** Rotas da cliente (grupo "cliente", G07): nao dependem de login da fotografa. O teste exige uma entrada para cada id "cliente" do registro. */
export const TRATADORES_CLIENTE: Record<string, Tratador> = { "cliente-link": rotaClienteLink, "cliente-galeria": rotaClienteGaleria, "cliente-entrega": rotaClienteEntrega, "cliente-api": rotaClienteApi };
const bytesFonte = (nome: string): Uint8Array => Uint8Array.from(atob(FONTES_BASE64[nome]), (c) => c.charCodeAt(0));
const respFonte = (nome: string) => () => new Response(bytesFonte(nome), { status: 200, headers: CABECALHOS_FONTE });
const CABECALHOS_IMAGEM = { "content-type": "image/jpeg", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" };
const imagemLanding = (nome: string) => (): Response => {
  const img = IMAGENS_LANDING[nome];
  return new Response(Uint8Array.from(atob(img.base64), (c) => c.charCodeAt(0)), { status: 200, headers: CABECALHOS_IMAGEM });
};
export const TRATADORES_ESTATICOS: Record<string, (url: URL, config: Configuracao) => Response> = {
  saude: () => new Response("ok", { status: 200, headers: CABECALHOS_SEGUROS }),
  css: () => new Response(CSS_APP, { status: 200, headers: CABECALHOS_CSS }),
  "fonte-sans": respFonte("InstrumentSans-Variable"),
  "fonte-serif": respFonte("InstrumentSerif-Regular"),
  icones: () => new Response(SPRITE_ICONES, { status: 200, headers: CABECALHOS_ICONES }),
  "js-envio-proc": () => new Response(JS_ENVIO_PROC, { status: 200, headers: CABECALHOS_JS }),
  "js-envio-worker": () => new Response(JS_ENVIO_WORKER, { status: 200, headers: CABECALHOS_JS }),
  "js-envio": () => new Response(JS_ENVIO, { status: 200, headers: CABECALHOS_JS }),
  "js-ver": () => new Response(JS_VER, { status: 200, headers: CABECALHOS_JS }),
  "js-galeria": () => new Response(JS_GALERIA_CLIENTE, { status: 200, headers: CABECALHOS_JS }),
  "js-copiar": () => new Response(JS_COPIAR, { status: 200, headers: CABECALHOS_JS }),
  "js-entrega": () => new Response(JS_ENTREGA_CLIENTE, { status: 200, headers: CABECALHOS_JS }),
  "js-entrega-painel": () => new Response(JS_ENTREGA_PAINEL, { status: 200, headers: CABECALHOS_JS }),
  exemplo: () => new Response(paginaExemplo(), { status: 200, headers: CABECALHOS_HTML }),
  apresentacao: (_url, config) => new Response(paginaLanding(config.whatsappContato), { status: 200, headers: CABECALHOS_HTML }),
  "css-landing": () => new Response(CSS_LANDING, { status: 200, headers: CABECALHOS_CSS }),
  "img-landing-inicio": imagemLanding("inicio"),
  "img-landing-ficha": imagemLanding("ficha"),
  "img-landing-agenda": imagemLanding("agenda"),
  "img-landing-mensagem": imagemLanding("mensagem"),
};

export function criarManipulador(config: Configuracao) {
  const permitidos = new Set(hostsPermitidos(config.porta));
  return async function fetchManipulador(request: Request): Promise<Response> {
    return aplicarTema(request, await despachar(request));
  };
  async function despachar(request: Request): Promise<Response> {
    const host = (request.headers.get("host") ?? "").toLowerCase();
    if (!permitidos.has(host)) {
      return new Response("Host nao permitido.", { status: 421, headers: CABECALHOS_SEGUROS });
    }
    const url = new URL(request.url);
    // Despacho SOMENTE por rota declarada em web/registro-rotas.ts (TSK-0039): caminho nao declarado = 404.
    const entrada = resolverRota(url.pathname);
    if (entrada) {
      if (entrada.grupo === "estatica") {
        const t = TRATADORES_ESTATICOS[entrada.id];
        if (t) {
          // Rotas estaticas: so leitura. Outros metodos recebem 405 com Allow.
          if (request.method !== "GET" && request.method !== "HEAD") {
            return new Response("Metodo nao permitido.", { status: 405, headers: { ...CABECALHOS_SEGUROS, allow: "GET, HEAD" } });
          }
          return t(url, config);
        }
      } else if (entrada.grupo === "publica") {
        if (entrada.id === "tema") return rotaTema(request, url, config);
      } else if (entrada.grupo === "app") {
        const tratar = TRATADORES_APP[entrada.id];
        if (config.autenticacao && tratar) {
          const r = await tratar(request, url, config);
          if (r) return r;
        }
      } else if (entrada.grupo === "cliente") {
        const tratar = TRATADORES_CLIENTE[entrada.id];
        if (config.banco && config.arquivos && tratar) {
          const r = await tratar(request, url, config);
          if (r) return r;
        }
      } else if (entrada.grupo === "arquivos") {
        const r = await rotaArquivos(request, url, config);
        if (r) return r;
      } else if (entrada.grupo === "provas") {
        if (config.provas) {
          const r = await rotaProvas(url.pathname, request.method, config.provas);
          if (r) return r;
        }
      }
    }
    return new Response("Nao encontrado.", { status: 404, headers: CABECALHOS_SEGUROS });
  }
}
