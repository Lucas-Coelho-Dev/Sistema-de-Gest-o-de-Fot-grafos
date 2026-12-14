// Links assinados de arquivo (/arquivos/<token>). Somente APIs Web (crypto.subtle): proibido importar modulos do Node aqui.
//
// Token = <dados em base64url>.<HMAC-SHA256 em base64url>. Os dados levam: estudio, galeria, objeto (UUID), variante,
// expiracao (segundos, curta: minutos), tipo de sessao dona do link (cliente | fotografa) e VINCULO = HMAC(chave, tipo +
// id da sessao). O link copiado para outro aparelho/cookie nao abre, porque o vinculo nao confere com a sessao do pedido.
//
// A chave de assinatura NAO e o segredo bruto (ARQUIVOS_CHAVE): e DERIVADA por HKDF-SHA256 com um proposito proprio
// ("links"). A chave do codigo da cliente (G07) usara outro proposito ("codigo"): chaves independentes do mesmo segredo.
// O HMAC e conferido por crypto.subtle.verify (tempo constante), ANTES de qualquer leitura do conteudo.
import { CHAVE_OBJETO } from "./armazenamento.ts";

export const PROPOSITO_LINKS = "links";
export const PROPOSITO_CODIGO = "codigo"; // reservado para a G07 (codigo de 6 digitos); nunca usar a chave dos links para isso
/** Validade maxima de um link de arquivo (segundos). O padrao de quem assina e curto (minutos). */
export const MAX_VALIDADE_SEG = 3600;
export const VALIDADE_PADRAO_SEG = 300;
export const BYTES_MINIMOS_CHAVE = 32;

/** "previa" = a fotografa vendo a galeria COMO A CLIENTE (G06): vinculo com a sessao da FOTOGRAFA, mas so previa/miniatura de galeria publicada. */
export type TipoSessao = "cliente" | "fotografa" | "previa";
export type Variante = "alta" | "previa" | "miniatura";
const VARIANTES: readonly string[] = ["alta", "previa", "miniatura"];
const TIPO_PARA_CODIGO: Record<TipoSessao, string> = { cliente: "c", fotografa: "f", previa: "p" };
const CODIGO_PARA_TIPO: Record<string, TipoSessao> = { c: "cliente", f: "fotografa", p: "previa" };

export class ErroChave extends Error {
  constructor(mensagem: string) { super(mensagem); this.name = "ErroChave"; }
}

export interface DadosLink {
  estudioId: string;
  galeriaId: string;
  objetoId: string;
  variante: Variante;
  /** Epoch em segundos: o link vale ate este instante (exclusive). */
  expiraEm: number;
  tipo: TipoSessao;
  vinculo: string;
  /** Identificador unico do link (G12): so existe em links emitidos com `unico`, para que cada clique gere um token diferente. */
  nonce?: string;
}

export type ResultadoVerificacao =
  | { ok: true; dados: DadosLink }
  | { ok: false; motivo: "formato" | "assinatura" | "expirado" | "conteudo" };

const codificador = new TextEncoder();
const BASE64URL = /^[A-Za-z0-9_-]*$/;
const SEM_CONTROLE = /^[^\u0000-\u001f\u007f-\u009f]+$/;

export function paraBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Decodifica base64url SEM padrao e so na forma canonica (recodificar tem de devolver o mesmo texto): sem bits sobrando. */
function deBase64UrlCanonico(texto: string): Uint8Array | null {
  if (typeof texto !== "string" || !BASE64URL.test(texto) || texto.length % 4 === 1) return null;
  try {
    const b = atob(texto.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (texto.length % 4)) % 4));
    const bytes = Uint8Array.from(b, (c) => c.charCodeAt(0));
    return paraBase64Url(bytes) === texto ? bytes : null;
  } catch { return null; }
}

/** ARQUIVOS_CHAVE: texto base64/base64url que decodifica para pelo menos 32 bytes. Qualquer outra coisa: ErroChave. */
export function decodificarChave(texto: unknown): Uint8Array {
  if (typeof texto !== "string") throw new ErroChave("ARQUIVOS_CHAVE ausente.");
  const t = texto.trim();
  if (t === "") throw new ErroChave("ARQUIVOS_CHAVE vazia.");
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(t)) throw new ErroChave("ARQUIVOS_CHAVE deve estar em base64.");
  let bytes: Uint8Array;
  try {
    const sem = t.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
    bytes = Uint8Array.from(atob(sem + "=".repeat((4 - (sem.length % 4)) % 4)), (c) => c.charCodeAt(0));
  } catch { throw new ErroChave("ARQUIVOS_CHAVE em base64 invalido."); }
  if (bytes.length < BYTES_MINIMOS_CHAVE) {
    throw new ErroChave(`ARQUIVOS_CHAVE tem ${bytes.length} bytes; o minimo e ${BYTES_MINIMOS_CHAVE}.`);
  }
  return bytes;
}

/** HKDF-SHA256: uma chave HMAC por PROPOSITO, derivada do mesmo segredo; nao extraivel. */
export async function derivarChave(segredo: Uint8Array, proposito: string): Promise<CryptoKey> {
  if (!(segredo instanceof Uint8Array) || segredo.length < BYTES_MINIMOS_CHAVE) {
    throw new ErroChave(`O segredo deve ter pelo menos ${BYTES_MINIMOS_CHAVE} bytes.`);
  }
  if (typeof proposito !== "string" || proposito === "") throw new Error("proposito da chave obrigatorio");
  const base = await crypto.subtle.importKey("raw", segredo as BufferSource, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: codificador.encode("primeira-luz/salt/v1"), info: codificador.encode(`primeira-luz/chave/v1/${proposito}`) },
    base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"],
  );
}

/**
 * Chaves derivadas do mesmo segredo, uma por PROPOSITO: "links" (assinatura e vinculo dos links de arquivo) e "codigo"
 * (HMAC do codigo de 6 digitos da cliente, G07). Chaves independentes: quem obtiver uma nao deriva a outra.
 */
export class ChavesLinks {
  readonly links: CryptoKey;
  /** So existe quando criada por derivar(); o codigo da cliente exige esta chave (nunca a dos links). */
  readonly codigo: CryptoKey | undefined;
  constructor(links: CryptoKey, codigo?: CryptoKey) { this.links = links; this.codigo = codigo; }
  static async derivar(segredo: Uint8Array): Promise<ChavesLinks> {
    return new ChavesLinks(await derivarChave(segredo, PROPOSITO_LINKS), await derivarChave(segredo, PROPOSITO_CODIGO));
  }
}

const mensagemVinculo = (tipo: TipoSessao, sessaoId: string) => codificador.encode(`vinculo.v1|${tipo}|${sessaoId}`);

/** Vinculo = HMAC(chave dos links, tipo + id da sessao) em base64url. O id da sessao e o resumo (hash) do token do cookie. */
export async function vinculoDaSessao(chaves: ChavesLinks, tipo: TipoSessao, sessaoId: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", chaves.links, mensagemVinculo(tipo, sessaoId) as BufferSource);
  return paraBase64Url(new Uint8Array(mac));
}

/** O link foi emitido para ESTA sessao? Conferencia por crypto.subtle.verify (tempo constante). */
export async function vinculoConfere(chaves: ChavesLinks, dados: DadosLink, sessaoId: string): Promise<boolean> {
  if (typeof sessaoId !== "string" || sessaoId === "") return false;
  const esperado = deBase64UrlCanonico(dados.vinculo);
  if (!esperado || esperado.length !== 32) return false;
  return crypto.subtle.verify("HMAC", chaves.links, esperado as BufferSource, mensagemVinculo(dados.tipo, sessaoId) as BufferSource);
}

function idValido(v: unknown): v is string {
  return typeof v === "string" && v.length >= 1 && v.length <= 200 && SEM_CONTROLE.test(v);
}

export interface EntradaLink {
  estudioId: string;
  galeriaId: string;
  objetoId: string;
  variante: Variante;
  tipo: TipoSessao;
  /** Resumo do token da sessao (cookie) a que o link fica vinculado. */
  sessaoId: string;
  validadeSeg?: number;
  /** G12: inclui um valor aleatorio no link. Dois pedidos iguais no mesmo segundo geram tokens DIFERENTES ("link novo a cada clique"). */
  unico?: boolean;
}

export async function assinarLink(chaves: ChavesLinks, entrada: EntradaLink, agora: Date): Promise<string> {
  if (!idValido(entrada.estudioId)) throw new Error("estudioId invalido");
  if (!idValido(entrada.galeriaId)) throw new Error("galeriaId invalido");
  if (typeof entrada.objetoId !== "string" || !CHAVE_OBJETO.test(entrada.objetoId)) throw new Error("objetoId invalido (UUID minusculo)");
  if (!VARIANTES.includes(entrada.variante)) throw new Error("variante invalida");
  if (entrada.tipo !== "cliente" && entrada.tipo !== "fotografa" && entrada.tipo !== "previa") throw new Error("tipo de sessao invalido");
  if (!idValido(entrada.sessaoId)) throw new Error("sessaoId invalido");
  const validade = entrada.validadeSeg ?? VALIDADE_PADRAO_SEG;
  if (!Number.isInteger(validade) || validade < 1 || validade > MAX_VALIDADE_SEG) throw new Error(`validade invalida (1 a ${MAX_VALIDADE_SEG} segundos)`);
  const expiraEm = Math.floor(agora.getTime() / 1000) + validade;
  const vinculo = await vinculoDaSessao(chaves, entrada.tipo, entrada.sessaoId);
  // ordem fixa dos campos: o mesmo pedido gera o mesmo token
  const nonce = entrada.unico ? paraBase64Url(crypto.getRandomValues(new Uint8Array(12))) : undefined;
  const dados = paraBase64Url(codificador.encode(JSON.stringify({
    v: 1, e: entrada.estudioId, g: entrada.galeriaId, o: entrada.objetoId, r: entrada.variante, x: expiraEm, t: TIPO_PARA_CODIGO[entrada.tipo], s: vinculo,
    ...(nonce === undefined ? {} : { n: nonce }),
  })));
  const mac = await crypto.subtle.sign("HMAC", chaves.links, codificador.encode(`arquivo.v1.${dados}`) as BufferSource);
  return `${dados}.${paraBase64Url(new Uint8Array(mac))}`;
}

const CAMPOS = ["e", "g", "o", "r", "s", "t", "v", "x"];
const CAMPOS_COM_NONCE = [...CAMPOS, "n"].sort();

/** Confere o HMAC (crypto.subtle.verify) ANTES de interpretar os dados; depois valida cada campo e a expiracao. */
export async function verificarLink(chaves: ChavesLinks, token: unknown, agora: Date): Promise<ResultadoVerificacao> {
  if (typeof token !== "string" || token.length < 10 || token.length > 2500) return { ok: false, motivo: "formato" };
  const partes = token.split(".");
  if (partes.length !== 2) return { ok: false, motivo: "formato" };
  const [dadosB64, macB64] = partes;
  const mac = deBase64UrlCanonico(macB64);
  if (!mac || mac.length !== 32 || dadosB64 === "" || !BASE64URL.test(dadosB64)) return { ok: false, motivo: "formato" };
  const autentico = await crypto.subtle.verify("HMAC", chaves.links, mac as BufferSource, codificador.encode(`arquivo.v1.${dadosB64}`) as BufferSource);
  if (!autentico) return { ok: false, motivo: "assinatura" };
  const bytes = deBase64UrlCanonico(dadosB64);
  if (!bytes) return { ok: false, motivo: "formato" };
  let p: unknown;
  try { p = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { return { ok: false, motivo: "conteudo" }; }
  if (typeof p !== "object" || p === null || Array.isArray(p)) return { ok: false, motivo: "conteudo" };
  const o = p as Record<string, unknown>;
  const chavesLink = Object.keys(o).sort().join(",");
  if (chavesLink !== CAMPOS.join(",") && chavesLink !== CAMPOS_COM_NONCE.join(",")) return { ok: false, motivo: "conteudo" };
  if ("n" in o && (typeof o.n !== "string" || o.n.length < 8 || o.n.length > 64 || !BASE64URL.test(o.n))) return { ok: false, motivo: "conteudo" };
  if (o.v !== 1 || !idValido(o.e) || !idValido(o.g)) return { ok: false, motivo: "conteudo" };
  if (typeof o.o !== "string" || !CHAVE_OBJETO.test(o.o)) return { ok: false, motivo: "conteudo" };
  if (typeof o.r !== "string" || !VARIANTES.includes(o.r)) return { ok: false, motivo: "conteudo" };
  if (typeof o.t !== "string" || !(o.t in CODIGO_PARA_TIPO)) return { ok: false, motivo: "conteudo" };
  if (typeof o.s !== "string" || o.s.length < 1 || o.s.length > 100 || !BASE64URL.test(o.s)) return { ok: false, motivo: "conteudo" };
  if (typeof o.x !== "number" || !Number.isSafeInteger(o.x)) return { ok: false, motivo: "conteudo" };
  const agoraS = Math.floor(agora.getTime() / 1000);
  if (agoraS >= o.x) return { ok: false, motivo: "expirado" };
  if (o.x - agoraS > MAX_VALIDADE_SEG) return { ok: false, motivo: "conteudo" }; // validade absurda (relogio ou assinatura estranha)
  return { ok: true, dados: { estudioId: o.e, galeriaId: o.g, objetoId: o.o, variante: o.r as Variante, expiraEm: o.x, tipo: CODIGO_PARA_TIPO[o.t], vinculo: o.s, ...("n" in o ? { nonce: o.n as string } : {}) } };
}
