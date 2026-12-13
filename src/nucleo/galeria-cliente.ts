// Link temporario, codigo e sessao da cliente (G07, TSK-0059; plano galeria.md secoes 2, 4.1 e 11 itens 1-3). Somente APIs Web.
//
// Fluxo: a fotografa gera o link (token de 256 bits; o banco guarda so o SHA-256) e, se a galeria exigir, um codigo de 6 digitos
// (o banco guarda so um HMAC, com chave derivada propria e ligado ao link). A cliente abre /g/<token> (so uma pagina: nada e criado),
// e o POST troca token + codigo por uma SESSAO (cookie proprio; o banco guarda so o SHA-256 do token da sessao).
//
// Contagem de tentativas do codigo: feita DENTRO de sessao_cliente_criar (migracao 0022), com a linha do link travada, ANTES de
// comparar; limites fixos no banco. Estas funcoes NUNCA lancam excecao para "codigo errado": o resultado volta como valor e a
// transacao DA FUNCAO e confirmada (COMMIT). Lancar aqui desfaria a contagem e anularia o limite de forca bruta.
import type { Banco, ExecutorSql } from "./banco.ts";
import { gerarToken, resumoToken, TOKEN_VALIDO } from "./autenticacao.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { idValido } from "./clientes.ts";
import type { ChavesLinks } from "./links-assinados.ts";
import { linkWhatsapp } from "./whatsapp.ts";

export const LINK_DIAS_PADRAO = 30; // DEC-0025 D2
export const SESSAO_DIAS_PADRAO = 7; // DEC-0025 D2: vence apos 7 dias SEM USO
export const BLOQUEIO_SEG_PADRAO = 900;
export const MINIMO_BLOQUEIO_SEG = 60; // o banco tambem recusa menos que isso
/** Teto de sessoes ativas por link, FIXO no banco (migracao 0023, sessao_cliente_criar). Esta copia serve so para documentacao e testes. */
export const TETO_SESSOES_POR_LINK = 10;
/** Alerta de aparelhos da fotografa: avisa quando os aparelhos distintos passam deste numero (padrao 5). Deve ser MENOR que o teto de sessoes, para o alerta vir antes da recusa. */
export const ALERTA_APARELHOS_PADRAO = 5;

export interface ParametrosCliente { linkDias: number; sessaoDias: number; bloqueioSeg: number; alertaAparelhos: number }

function inteiro(v: unknown, min: number, max: number, padrao: number, nome: string): number {
  if (v === undefined) return padrao;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new RangeError(`${nome}: use um inteiro de ${min} a ${max}`);
  return v;
}
/** Validades configuraveis (padroes da DEC-0025). Valor fora da faixa lanca erro na montagem (nunca em silencio). */
export function parametrosCliente(c: Partial<ParametrosCliente> = {}): ParametrosCliente {
  return {
    linkDias: inteiro(c.linkDias, 1, 365, LINK_DIAS_PADRAO, "linkDias"),
    sessaoDias: inteiro(c.sessaoDias, 1, 90, SESSAO_DIAS_PADRAO, "sessaoDias"),
    bloqueioSeg: inteiro(c.bloqueioSeg, MINIMO_BLOQUEIO_SEG, 86400, BLOQUEIO_SEG_PADRAO, "bloqueioSeg"),
    // o alerta tem de aparecer ANTES do teto de sessoes (a recusa): limiar maximo = teto - 1
    alertaAparelhos: inteiro(c.alertaAparelhos, 1, TETO_SESSOES_POR_LINK - 1, ALERTA_APARELHOS_PADRAO, "alertaAparelhos"),
  };
}

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const codificador = new TextEncoder();

/** Codigo de 6 digitos sem vies (descarta o que sobra acima do ultimo multiplo de 1.000.000). */
export function gerarCodigo(): string {
  const limite = 4_294_000_000;
  const b = new Uint32Array(1);
  do { crypto.getRandomValues(b); } while (b[0] >= limite);
  return String(b[0] % 1_000_000).padStart(6, "0");
}

/** HMAC-SHA256(chave DERIVADA "codigo", token_hash do link + codigo): o resumo e ligado a ESTE link e nao serve em outro. */
export async function hashCodigo(chaves: ChavesLinks, tokenHash: string, codigo: string): Promise<string> {
  if (!chaves.codigo) throw new Error("chave do codigo ausente");
  const mac = await crypto.subtle.sign("HMAC", chaves.codigo, codificador.encode(`codigo.v1|${tokenHash}|${codigo}`) as BufferSource);
  return hex(new Uint8Array(mac));
}

// ------------------------------------------------------------------------------------------------
// Lado da FOTOGRAFA (comEstudio; estudio sempre o da sessao)
// ------------------------------------------------------------------------------------------------
export type ResultadoGerarLink =
  | { tipo: "ok"; token: string; codigo: string | null; expiraEm: Date | string; linkId: string; substituidos: number }
  | { tipo: "nao_encontrada" } | { tipo: "nao_publicada" };

/**
 * Gera um link NOVO e revoga os anteriores da galeria (um so link ativo por vez). O token e o codigo so existem no retorno desta
 * funcao: o banco guarda apenas os resumos. O link vale ate o fim das previas, no maximo linkDias.
 */
export async function gerarLinkGaleria(banco: Banco, chaves: ChavesLinks, estudioId: string, usuarioId: string, galeriaId: string, p: ParametrosCliente): Promise<ResultadoGerarLink> {
  if (!idValido(galeriaId)) return { tipo: "nao_encontrada" };
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoGerarLink> => {
    const [g] = await tx.consultar<{ estado: string; exige_codigo: boolean; no_prazo: boolean }>(
      "select estado, exige_codigo, (previas_expira_em is not null and previas_expira_em > now()) as no_prazo from galeria where id = $1", [galeriaId]);
    if (!g) return { tipo: "nao_encontrada" };
    if (g.estado !== "publicada" || !g.no_prazo) return { tipo: "nao_publicada" };
    const antigos = await tx.consultar<{ id: string }>(
      "update galeria_link set revogado_em = now(), revogado_por = $2 where galeria_id = $1 and revogado_em is null returning id", [galeriaId, usuarioId]);
    const token = gerarToken();
    const tokenHash = await resumoToken(token);
    const codigo = g.exige_codigo ? gerarCodigo() : null;
    const codigoHash = codigo === null ? null : await hashCodigo(chaves, tokenHash, codigo);
    const [l] = await tx.consultar<{ id: string; expira_em: Date | string }>(
      `insert into galeria_link(galeria_id, token_hash, codigo_hash, expira_em, criado_por)
       select $1, $2, $3, least(now() + make_interval(days => $4::int), g.previas_expira_em), $5 from galeria g where g.id = $1
       returning id, expira_em`, [galeriaId, tokenHash, codigoHash, p.linkDias, usuarioId]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "galeria_link_gerado", entidade: "galeria", entidadeId: galeriaId,
      detalhes: { com_codigo: codigo !== null, substituiu: antigos.length } });
    return { tipo: "ok", token, codigo, expiraEm: l.expira_em, linkId: l.id, substituidos: antigos.length };
  });
}

export type ResultadoRevogar = { tipo: "ok"; revogados: number } | { tipo: "nao_encontrada" } | { tipo: "sem_link" };

/** Revoga o link ativo: a proxima requisicao de qualquer sessao dele e recusada (a sessao e conferida junto com o link). */
export async function revogarLinkGaleria(banco: Banco, estudioId: string, usuarioId: string, galeriaId: string): Promise<ResultadoRevogar> {
  if (!idValido(galeriaId)) return { tipo: "nao_encontrada" };
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoRevogar> => {
    const [g] = await tx.consultar<{ id: string }>("select id from galeria where id = $1", [galeriaId]);
    if (!g) return { tipo: "nao_encontrada" };
    const r = await tx.consultar<{ id: string }>(
      "update galeria_link set revogado_em = now(), revogado_por = $2 where galeria_id = $1 and revogado_em is null returning id", [galeriaId, usuarioId]);
    if (r.length === 0) return { tipo: "sem_link" };
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "galeria_link_revogado", entidade: "galeria", entidadeId: galeriaId, detalhes: { links: r.length } });
    return { tipo: "ok", revogados: r.length };
  });
}

export interface LinkResumo {
  id: string; criado_em: Date | string; expira_em: Date | string; revogado_em: Date | string | null; bloqueado_ate: Date | string | null;
  bloqueios_total: number; sessoes: number; ativo: boolean;
}

/** Ultimos links da galeria (sem token, sem resumos): so datas, estado e quantas sessoes (aparelhos) estao vigentes. */
export async function listarLinksTx(tx: ExecutorSql, galeriaId: string): Promise<LinkResumo[]> {
  const linhas = await tx.consultar<Omit<LinkResumo, "ativo"> & { ativo: boolean; sessoes: number | string }>(
    `select l.id, l.criado_em, l.expira_em, l.revogado_em, l.bloqueado_ate, l.bloqueios_total,
            (select count(*) from sessao_cliente s where s.link_id = l.id and s.expira_em > now())::int as sessoes,
            (l.revogado_em is null and l.expira_em > now()) as ativo
       from galeria_link l where l.galeria_id = $1 order by l.criado_em desc, l.id limit 5`, [galeriaId]);
  return linhas.map((x) => ({ ...x, sessoes: Number(x.sessoes) }));
}

export interface DadosMensagem { cliente_nome: string; cliente_whatsapp: string }
export async function dadosParaMensagemTx(tx: ExecutorSql, galeriaId: string): Promise<DadosMensagem | null> {
  const [r] = await tx.consultar<DadosMensagem>(
    "select c.nome as cliente_nome, c.whatsapp as cliente_whatsapp from galeria g join cliente c on c.estudio_id = g.estudio_id and c.id = g.cliente_id where g.id = $1", [galeriaId]);
  return r ?? null;
}

/**
 * Duas mensagens SEPARADAS (decisao D1): o link numa, o codigo na outra. O sistema nao envia nada: so monta enderecos wa.me
 * para a fotografa revisar e tocar em enviar no proprio WhatsApp.
 */
export function mensagensDoLink(o: { nomeCliente: string; whatsapp: string; link: string; codigo: string | null; nomeEstudio: string }):
  { link: { texto: string; wa: string | null }; codigo: { texto: string; wa: string | null } | null } {
  const primeiro = o.nomeCliente.trim().split(/\s+/)[0] ?? "";
  const textoLink = `Olá, ${primeiro}! As fotos do seu ensaio já estão disponíveis para você ver.${o.codigo ? " O código de acesso vai em outra mensagem." : ""}\nAbra por este link: ${o.link}\n— ${o.nomeEstudio}`;
  const textoCodigo = o.codigo ? `Código para abrir a sua galeria: ${o.codigo}\nEle só funciona com o link que enviei. Não compartilhe.\n— ${o.nomeEstudio}` : null;
  return {
    link: { texto: textoLink, wa: linkWhatsapp(o.whatsapp, textoLink) },
    codigo: textoCodigo === null ? null : { texto: textoCodigo, wa: linkWhatsapp(o.whatsapp, textoCodigo) },
  };
}

// ------------------------------------------------------------------------------------------------
// Lado da CLIENTE (sem login). Tudo por funcoes SECURITY DEFINER (semEstudio) e por comGaleria.
// ------------------------------------------------------------------------------------------------
export interface LinkEncontrado { linkId: string; estudioId: string; galeriaId: string; exigeCodigo: boolean; bloqueadoAte: Date | string | null }

/** Token inexistente, vencido, revogado ou de galeria nao publicada: sempre null (a rota da a MESMA resposta). */
export async function localizarLink(banco: Banco, token: string): Promise<LinkEncontrado | null> {
  if (typeof token !== "string" || !TOKEN_VALIDO.test(token)) return null;
  const h = await resumoToken(token);
  const [l] = await banco.semEstudio((tx) => tx.consultar<{ link_id: string; estudio_id: string; galeria_id: string; exige_codigo: boolean; bloqueado_ate: Date | string | null }>(
    "select link_id, estudio_id, galeria_id, exige_codigo, bloqueado_ate from galeria_link_localizar($1)", [h]));
  return l ? { linkId: l.link_id, estudioId: l.estudio_id, galeriaId: l.galeria_id, exigeCodigo: l.exige_codigo, bloqueadoAte: l.bloqueado_ate } : null;
}

export type TipoAcesso = "abriu_link" | "codigo_errado";

/** Registro de acesso da cliente (so insercao; sem IP). Falha de registro nunca derruba a requisicao. */
export async function registrarAcesso(banco: Banco, estudioId: string, galeriaId: string, tipo: TipoAcesso, aparelhoId: string, tipoAparelho: TipoAparelho = "desconhecido"): Promise<void> {
  try {
    await banco.comGaleria(estudioId, galeriaId, (tx) => tx.executar(
      "insert into acesso_galeria(estudio_id, galeria_id, tipo, canal, aparelho_id, tipo_aparelho) values ($1, $2, $3, 'web', $4, $5)", [estudioId, galeriaId, tipo, aparelhoId, tipoAparelho]));
  } catch { /* o registro e auxiliar; a decisao de acesso ja foi tomada pelo banco */ }
}

export type TipoAparelho = "celular" | "tablet" | "computador" | "desconhecido";

/**
 * Classe do aparelho a partir do texto do navegador (User-Agent). So a CLASSE e guardada (celular, tablet, computador ou desconhecido):
 * o texto do navegador nunca vai para o banco nem para registro nenhum. Limite conhecido: iPad com iPadOS recente se apresenta como Mac
 * ("computador"); e uma estimativa para a fotografa, nao uma prova.
 */
export function classificarAparelho(userAgent: string | null | undefined): TipoAparelho {
  if (typeof userAgent !== "string" || userAgent === "") return "desconhecido";
  const u = userAgent.slice(0, 400).toLowerCase();
  if (/ipad|tablet|kindle|silk\/|playbook/.test(u) || (/android/.test(u) && !/mobile/.test(u))) return "tablet";
  if (/iphone|ipod|mobile|android|windows phone/.test(u)) return "celular";
  if (/windows nt|macintosh|x11|cros|linux/.test(u)) return "computador";
  return "desconhecido";
}

/** Cookie PROPRIO do aparelho: identificador aleatorio (128 bits), sem dado pessoal. HttpOnly. O banco NAO guarda este valor: guarda so um resumo ligado ao link. */
export const APARELHO_COOKIE_VALIDO = /^[0-9a-f]{32}$/;
export function novoSegredoAparelho(): string { return hex(crypto.getRandomValues(new Uint8Array(16))); }

/** Identificador do aparelho gravado nos registros: resumo (SHA-256) de [link + segredo do cookie]. Muda quando o link muda; nao revela o cookie. */
export async function aparelhoDoLink(tokenHash: string, segredo: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", codificador.encode(`aparelho.v1|${tokenHash}|${segredo}`) as BufferSource);
  return hex(new Uint8Array(buf)).slice(0, 32);
}

export interface OpcoesTroca {
  /** Valor do cookie do aparelho (ja validado) ou null: nasce um novo. */
  segredoAparelho?: string | null;
  tipoAparelho?: TipoAparelho;
  /** Cookie da sessao anterior deste aparelho: ela e substituida (nao consome vaga do teto de sessoes do link). */
  cookieAnterior?: string | null;
}

export type ResultadoTroca =
  | { tipo: "ok"; sessaoToken: string; expiraEm: Date | string; segredoAparelho: string }
  | { tipo: "invalido" } | { tipo: "codigo_errado" } | { tipo: "bloqueado"; ate: Date | string | null } | { tipo: "teto_sessoes" };

/**
 * Troca token (+ codigo) por uma sessao NOVA. O token da sessao nasce aqui, no servidor (nunca aceita valor vindo do navegador).
 * "bloqueado" vale ate para o codigo certo. Nenhum caminho lanca excecao por erro de codigo.
 */
export async function trocarPorSessao(banco: Banco, chaves: ChavesLinks, token: string, codigoDigitado: string, p: ParametrosCliente, o: OpcoesTroca = {}): Promise<ResultadoTroca> {
  if (typeof token !== "string" || !TOKEN_VALIDO.test(token)) return { tipo: "invalido" };
  const tokenHash = await resumoToken(token);
  const codigo = typeof codigoDigitado === "string" ? codigoDigitado.replace(/\s/g, "") : "";
  // formato errado nunca confere, mas AINDA ASSIM chega ao banco (hash nulo) para ser contado como tentativa
  const codigoHash = /^\d{6}$/.test(codigo) ? await hashCodigo(chaves, tokenHash, codigo) : null;
  const sessaoToken = gerarToken();
  const sessaoId = await resumoToken(sessaoToken);
  // identificador do aparelho: cookie proprio aleatorio (HttpOnly) + resumo ligado ao link; sem IP e sem texto do navegador
  const segredo = o.segredoAparelho && APARELHO_COOKIE_VALIDO.test(o.segredoAparelho) ? o.segredoAparelho : novoSegredoAparelho();
  const aparelho = await aparelhoDoLink(tokenHash, segredo);
  const tipoAparelho: TipoAparelho = o.tipoAparelho ?? "desconhecido";
  const substitui = o.cookieAnterior && TOKEN_VALIDO.test(o.cookieAnterior) ? await resumoToken(o.cookieAnterior) : null;
  const [r] = await banco.semEstudio((tx) => tx.consultar<{ resultado: string; estudio_id: string | null; galeria_id: string | null; expira_em: Date | string | null; bloqueio_fim: Date | string | null }>(
    "select resultado, estudio_id, galeria_id, expira_em, bloqueio_fim from sessao_cliente_criar($1, $2, $3, $4, 'web', $5, $6, $7, $8)",
    [tokenHash, codigoHash, sessaoId, aparelho, p.sessaoDias * 86400, p.bloqueioSeg, tipoAparelho, substitui]));
  if (!r || r.resultado === "invalido") return { tipo: "invalido" };
  if (r.resultado === "ok") {
    await registrarAcesso(banco, r.estudio_id!, r.galeria_id!, "abriu_link", aparelho, tipoAparelho);
    return { tipo: "ok", sessaoToken, expiraEm: r.expira_em!, segredoAparelho: segredo };
  }
  if (r.resultado === "teto_sessoes") return { tipo: "teto_sessoes" }; // nada foi criado; a rota explica com uma mensagem clara
  if (r.resultado === "codigo_errado" || r.resultado === "bloqueou") {
    await registrarAcesso(banco, r.estudio_id!, r.galeria_id!, "codigo_errado", aparelho, tipoAparelho);
    return r.resultado === "bloqueou" ? { tipo: "bloqueado", ate: r.bloqueio_fim } : { tipo: "codigo_errado" };
  }
  return { tipo: "bloqueado", ate: r.bloqueio_fim }; // 'bloqueado': ja estava bloqueado (nao registra: evita encher o historico)
}

export interface SessaoCliente { estudioId: string; galeriaId: string; linkId: string; aparelhoId: string; canal: string; tipoAparelho: TipoAparelho; expiraEm: Date | string; resumo: string }

/** Encerra uma sessao pelo token do cookie (troca de sessao no mesmo aparelho). Token invalido: nada acontece. */
export async function encerrarSessaoCliente(banco: Banco, cookie: string | null): Promise<void> {
  if (!cookie || !TOKEN_VALIDO.test(cookie)) return;
  const id = await resumoToken(cookie);
  await banco.semEstudio((tx) => tx.consultar("select sessao_cliente_encerrar($1) as ok", [id]));
}

/**
 * Sessao da cliente a partir do cookie, reconferida NO BANCO a cada chamada: sessao nao vencida E link nao revogado/vencido.
 * Renova o uso (vence apos sessaoDias sem uso, nunca depois do link). null = recusada (a rota da a mesma resposta em todos os casos).
 */
export async function sessaoDaCliente(banco: Banco, cookie: string | null | undefined, p: ParametrosCliente): Promise<SessaoCliente | null> {
  if (!cookie || !TOKEN_VALIDO.test(cookie)) return null;
  const id = await resumoToken(cookie);
  const [achada] = await banco.semEstudio((tx) => tx.consultar<{ estudio_id: string; galeria_id: string }>(
    "select estudio_id, galeria_id from sessao_cliente_localizar($1)", [id]));
  if (!achada) return null;
  return banco.comGaleria(achada.estudio_id, achada.galeria_id, async (tx) => {
    const [renovou] = await tx.consultar<{ ok: boolean }>("select sessao_cliente_renovar($1, $2) as ok", [id, p.sessaoDias * 86400]);
    if (!renovou?.ok) return null;
    const [s] = await tx.consultar<{ estudio_id: string; galeria_id: string; link_id: string; aparelho_id: string; canal: string; tipo_aparelho: TipoAparelho; expira_em: Date | string }>(
      "select estudio_id, galeria_id, link_id, aparelho_id, canal, tipo_aparelho, expira_em from sessao_cliente_da_galeria($1)", [id]);
    return s ? { estudioId: s.estudio_id, galeriaId: s.galeria_id, linkId: s.link_id, aparelhoId: s.aparelho_id, canal: s.canal, tipoAparelho: s.tipo_aparelho, expiraEm: s.expira_em, resumo: id } : null;
  });
}
