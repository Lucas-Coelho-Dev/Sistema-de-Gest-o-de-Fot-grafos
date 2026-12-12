// Cabecalhos de seguranca. CSP restritiva: tudo so do proprio endereco, sem inline.
import { hostsPermitidos } from "../nucleo/config.ts";

export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const CABECALHOS_HTML: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": CSP,
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  // "same-origin": envia Referer so para o proprio site e nada para fora.
  // NAO usar "no-referrer": com ela o Chrome/Edge manda "Origin: null" no POST
  // de formulario e origemConfere recusa o login (bug achado no aceite da E1).
  "referrer-policy": "same-origin",
};

/**
 * Paginas da CLIENTE (/g/<token>, /galeria): nunca em cache, fora dos buscadores, sem moldura (frame-ancestors 'none' na CSP) e com
 * Referrer-Policy "origin": o navegador envia so a ORIGEM, nunca o caminho com o token (same-origin enviaria /g/<token> ate nos pedidos
 * de CSS e fonte do proprio site). Tambem NAO usa "no-referrer": ele faz o Chrome mandar "Origin: null" no POST do formulario (licao da E1).
 */
export const CABECALHOS_CLIENTE: Record<string, string> = {
  ...CABECALHOS_HTML,
  "referrer-policy": "origin",
  "x-robots-tag": "noindex, nofollow",
};

/** Esquemas permitidos em href (https://wa.me esta incluido em https). */
export const ESQUEMAS_HREF: readonly string[] = ["http:", "https:"];

/** Devolve o href se for caminho relativo ou http(s); senao lanca RangeError. */
export function hrefSeguro(href: string): string {
  if (typeof href !== "string") throw new RangeError("href invalido");
  // navegadores ignoram espacos/controles no inicio e dentro do esquema
  if (/[\u0000-\u001f\u007f-\u009f]/.test(href)) throw new RangeError("href invalido");
  const limpo = href.replace(/\s/g, "");
  if (limpo === "") throw new RangeError("href invalido");
  if (/^(\/(?![\/\\])|#|\?)/.test(limpo)) return href;
  const esquema = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(limpo);
  if (!esquema) {
    if (/^[\\\/]/.test(limpo)) throw new RangeError("href invalido");
    return href; // caminho relativo sem esquema
  }
  if (!ESQUEMAS_HREF.includes(esquema[1].toLowerCase() + ":")) throw new RangeError(`esquema nao permitido em href: ${esquema[1]}`);
  let u: URL;
  try { u = new URL(href); } catch { throw new RangeError("href invalido"); }
  if (!ESQUEMAS_HREF.includes(u.protocol)) throw new RangeError("href invalido");
  return href;
}

/** Exige que o valor esteja numa lista fechada. */
export function daLista<T extends string>(valor: unknown, permitidos: readonly T[], campo: string): T {
  if (typeof valor !== "string" || !permitidos.includes(valor as T)) throw new RangeError(`${campo} fora da lista permitida`);
  return valor as T;
}

export const ID_COMPONENTE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export const CABECALHOS_CSS: Record<string, string> = {
  "content-type": "text/css; charset=utf-8",
  "cache-control": "no-cache",
  "x-content-type-options": "nosniff",
};

/** Scripts da galeria (arquivos estaticos declarados). Sempre revalidados; nunca cacheados como imutaveis. */
export const CABECALHOS_JS: Record<string, string> = {
  "content-type": "text/javascript; charset=utf-8",
  "cache-control": "no-cache",
  "x-content-type-options": "nosniff",
};

/** Fontes e icones locais: conteudo fixo, cache de 1 dia (os nomes nao tem versao no endereco). */
export const CABECALHOS_FONTE: Record<string, string> = {
  "content-type": "font/woff2",
  "cache-control": "public, max-age=86400",
  "x-content-type-options": "nosniff",
};
export const CABECALHOS_ICONES: Record<string, string> = {
  "content-type": "image/svg+xml; charset=utf-8",
  "cache-control": "public, max-age=86400",
  "x-content-type-options": "nosniff",
};

/**
 * Checagem de origem de todo POST (defesa contra envio por outro site/CSRF): Origin deve ser exatamente
 * http://127.0.0.1:porta (ou localhost); se nao houver Origin, usa a origem do Referer; sem nenhum dos dois, recusa.
 */
export function origemConfere(request: Request, porta: number): boolean {
  const permitidas = hostsPermitidos(porta).map((h) => `http://${h}`);
  const origin = request.headers.get("origin");
  if (origin !== null) return permitidas.includes(origin.toLowerCase());
  const referer = request.headers.get("referer");
  if (referer) {
    try { return permitidas.includes(new URL(referer).origin.toLowerCase()); } catch { return false; }
  }
  return false;
}
