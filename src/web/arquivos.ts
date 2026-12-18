// Rota /arquivos/<token>: UNICA porta de leitura de fotos (G02, TSK-0054). Excecao explicita no registro de rotas
// (grupo "arquivos"): aceita a sessao da CLIENTE ou da FOTOGRAFA, e qual delas vale vem do TOKEN ASSINADO (dados.tipo),
// nunca do que o navegador mandar. Nada e servido por caminho de pasta: o caminho do arquivo sai do objeto lido do BANCO.
//
// A cada leitura (sem confiar so no token): (1) HMAC valido e nao vencido; (2) vinculo do token confere com o cookie da
// sessao do pedido; (3) conferencia no banco - cliente: comGaleria + sessao_cliente_da_galeria (sessao DESTA galeria e link validos; a galeria vem da transacao, nao do chamador) +
// politica RLS do objeto (galeria publicada, previas no prazo, regra da alta); fotografa: sessao ativa do mesmo estudio +
// comEstudio. Qualquer falha devolve o MESMO 404 (sem dizer o motivo) e o armazenamento nem e consultado.
import type { Configuracao } from "../nucleo/config.ts";
import { resumoToken, TOKEN_VALIDO } from "../nucleo/autenticacao.ts";
import { limparJpegCompleto } from "../nucleo/limpeza-gps.ts";
import { MAX_VALIDADE_SEG, verificarLink, vinculoConfere, type DadosLink } from "../nucleo/links-assinados.ts";
import { casar } from "./registro-rotas.ts";
import { COOKIE, lerCookie } from "./rotas-auth.ts";

/** Cookie da sessao da cliente: nome DISTINTO do cookie da fotografa ("sessao"). */
export const COOKIE_CLIENTE = "galeria_sessao";

const NEGADO_CABECALHOS = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const negado = () => new Response("Nao encontrado.", { status: 404, headers: NEGADO_CABECALHOS });

/** Cabecalhos fixos de todo arquivo: tipo SEMPRE image/jpeg (nunca o que veio no envio), sem sniffing, sem script/frame. */
const CABECALHOS_ARQUIVO: Record<string, string> = {
  "content-type": "image/jpeg",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
  "x-frame-options": "DENY",
  "x-robots-tag": "noindex",
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "same-origin",
  "accept-ranges": "none",
  vary: "Cookie",
};

interface LinhaObjeto { id: string; variante: string; bytes: number | string | null; nome?: string | null }

/** Caracteres de controle, separadores de linha e de direcao de texto (RLO/LRO/isolados, marcas), espaco de largura zero e BOM: nunca entram em nome de arquivo. */
const PERIGOSOS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/** Parte do nome em Unicode seguro (NFC): so letras, marcas, numeros, espaco, ponto, traco e sublinhado; sem caminho; sem extensao jpg; ate 80 caracteres. */
function baseUnicode(nome: string | null | undefined): string {
  const limpo = String(nome ?? "").normalize("NFC").replace(PERIGOSOS, "").replace(/^.*[\\/]/, "").replace(/\.(jpe?g)$/i, "")
    .replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, "_").replace(/\s+/g, " ").trim().replace(/^[._ -]+/, "");
  return Array.from(limpo).slice(0, 80).join("").trim(); // por caractere: nunca corta um par substituto ao meio (encodeURIComponent falharia)
}

/** Nome ASCII de reserva (so letras, numeros, ponto, traco e sublinhado; sempre .jpg): acentos viram a letra sem acento. Nunca ecoa texto livre no cabecalho. */
export function nomeDeDownload(nome: string | null | undefined): string {
  const base = baseUnicode(nome).normalize("NFD").replace(/\p{M}+/gu, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "").slice(0, 80);
  return `${base === "" ? "foto" : base}.jpg`;
}

/** Nome completo em Unicode (sempre .jpg) para filename* (RFC 5987/8187): ja saneado por baseUnicode. */
export function nomeDeDownloadUnicode(nome: string | null | undefined): string {
  const base = baseUnicode(nome);
  return `${base === "" ? "foto" : base}.jpg`;
}

/** Content-Disposition de download: filename ASCII (reserva) + filename* UTF-8 em percent-encoding estrito (attr-char da RFC 5987). Nada de texto livre cru. */
export function dispositionDeDownload(nome: string | null | undefined): string {
  const ascii = nomeDeDownload(nome);
  const utf8 = encodeURIComponent(nomeDeDownloadUnicode(nome)).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

async function linhaDoCliente(request: Request, config: Configuracao, dados: DadosLink): Promise<LinhaObjeto | null> {
  const cookie = lerCookie(request, COOKIE_CLIENTE);
  if (!cookie || !TOKEN_VALIDO.test(cookie)) return null;
  const sessaoId = await resumoToken(cookie);
  if (!(await vinculoConfere(config.arquivos!.chaves, dados, sessaoId))) return null;
  return config.banco!.comGaleria(dados.estudioId, dados.galeriaId, async (tx) => {
    // sessao nao vencida E link nao revogado/vencido, da MESMA galeria do token
    const [sessao] = await tx.consultar<{ estudio_id: string; galeria_id: string }>("select estudio_id, galeria_id from sessao_cliente_da_galeria($1)", [sessaoId]);
    if (!sessao || sessao.estudio_id !== dados.estudioId || sessao.galeria_id !== dados.galeriaId) return null;
    // RLS do app_cliente (camada 2): galeria publicada, previas no prazo, alta so liberada, no prazo e de foto entregue.
    // A cada leitura: um link de alta emitido antes deixa de abrir na hora se o link da cliente for revogado, o prazo acabar ou a foto for desmarcada.
    const [linha] = await tx.consultar<LinhaObjeto>(
      "select o.id, o.variante, o.bytes, f.nome_exibicao as nome from objeto o left join foto f on f.id = o.foto_id and f.galeria_id = o.galeria_id where o.id = $1 and o.galeria_id = $2", [dados.objetoId, dados.galeriaId]);
    return linha ?? null;
  });
}

async function linhaDaFotografa(request: Request, config: Configuracao, dados: DadosLink): Promise<LinhaObjeto | null> {
  const cookie = lerCookie(request, COOKIE);
  if (!cookie || !TOKEN_VALIDO.test(cookie) || !config.autenticacao) return null;
  const sessaoId = await resumoToken(cookie);
  if (!(await vinculoConfere(config.arquivos!.chaves, dados, sessaoId))) return null;
  const sessao = await config.autenticacao.sessao(cookie);
  if (sessao.estado !== "ativa" || sessao.estudioId !== dados.estudioId) return null;
  return config.banco!.comEstudio(dados.estudioId, async (tx) => {
    const [linha] = await tx.consultar<LinhaObjeto>("select id, variante, bytes from objeto where id = $1 and galeria_id = $2 and estado = 'gravado'", [dados.objetoId, dados.galeriaId]);
    return linha ?? null;
  });
}

/**
 * "Ver como a cliente" (G06): a FOTOGRAFA, com a propria sessao (nenhum link nem sessao de cliente e criado), ve so o que a cliente veria:
 * galeria PUBLICADA, previas no prazo, foto pronta, e NUNCA a alta. Despublicou: o proximo pedido ja e recusado (reconferido a cada leitura).
 */
async function linhaDaPrevia(request: Request, config: Configuracao, dados: DadosLink): Promise<LinhaObjeto | null> {
  if (dados.variante === "alta") return null;
  const cookie = lerCookie(request, COOKIE);
  if (!cookie || !TOKEN_VALIDO.test(cookie) || !config.autenticacao) return null;
  const sessaoId = await resumoToken(cookie);
  if (!(await vinculoConfere(config.arquivos!.chaves, dados, sessaoId))) return null;
  const sessao = await config.autenticacao.sessao(cookie);
  if (sessao.estado !== "ativa" || sessao.estudioId !== dados.estudioId) return null;
  return config.banco!.comEstudio(dados.estudioId, async (tx) => {
    const [linha] = await tx.consultar<LinhaObjeto>(
      `select o.id, o.variante, o.bytes from objeto o
         join galeria g on g.estudio_id = o.estudio_id and g.id = o.galeria_id
         join foto f on f.estudio_id = o.estudio_id and f.galeria_id = o.galeria_id and f.id = o.foto_id
        where o.id = $1 and o.galeria_id = $2 and o.estado = 'gravado' and o.variante <> 'alta' and f.estado = 'pronta'
          and g.estado = 'publicada' and g.previas_expira_em > now()`, [dados.objetoId, dados.galeriaId]);
    return linha ?? null;
  });
}

export async function rotaArquivos(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const cfg = config.arquivos;
  if (!cfg || !config.banco) return null;
  const m = casar("arquivos", url.pathname);
  if (!m) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Metodo nao permitido.", { status: 405, headers: { ...NEGADO_CABECALHOS, allow: "GET, HEAD" } });
  }
  const agora = (cfg.agora ?? (() => new Date()))();
  const verificado = await verificarLink(cfg.chaves, m[1], agora);
  if (!verificado.ok) return negado();
  const dados = verificado.dados;
  let linha: LinhaObjeto | null = null;
  try {
    linha = dados.tipo === "cliente" ? await linhaDoCliente(request, config, dados)
      : dados.tipo === "previa" ? await linhaDaPrevia(request, config, dados) : await linhaDaFotografa(request, config, dados);
  } catch {
    return negado(); // erro de banco/isolamento: mesma resposta, nada servido
  }
  if (!linha || linha.variante !== dados.variante) return negado();
  let objeto;
  try { objeto = await cfg.armazenamento.ler(linha.id); } catch { return negado(); } // caminho vem do banco (linha.id), nao do token
  if (!objeto) return negado();
  const cabecalhos: Record<string, string> = { ...CABECALHOS_ARQUIVO, "content-length": String(objeto.bytes) };
  let corpo: BodyInit = objeto.fluxo;
  if (dados.variante === "alta") {
    // G17-08 (DEC-0027): a alta NUNCA sai com localizacao. A foto e limpa INTEIRA antes de a resposta comecar (sem recomprimir; vale tambem para o que
    // ja estava gravado). Qualquer falha, em qualquer ponto do arquivo, e o MESMO 404 de sempre e nenhum byte e entregue (nunca uma foto cortada).
    // O servidor local ja junta a resposta inteira na memoria; aqui o teto e o tamanho do proprio arquivo (a saida nunca e maior que a entrada).
    let limpa: Uint8Array;
    try { limpa = await limparJpegCompleto(objeto.fluxo, Number(objeto.bytes)); } catch { return negado(); }
    corpo = limpa as unknown as BodyInit;
    cabecalhos["content-length"] = String(limpa.length);
    cabecalhos["cache-control"] = "no-store";
    cabecalhos["content-disposition"] = dispositionDeDownload(linha.nome);
  } else {
    // previa/miniatura: cache so do navegador de quem pediu, nunca alem da validade que resta do link
    const restante = Math.max(0, Math.min(dados.expiraEm - Math.floor(agora.getTime() / 1000), MAX_VALIDADE_SEG));
    cabecalhos["cache-control"] = `private, max-age=${restante}`;
    cabecalhos["content-disposition"] = "inline";
  }
  if (request.method === "HEAD") {
    if (corpo instanceof ReadableStream) await corpo.cancel().catch(() => {});
    return new Response(null, { status: 200, headers: cabecalhos });
  }
  return new Response(corpo, { status: 200, headers: cabecalhos });
}
