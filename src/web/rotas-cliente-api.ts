// API v1 da CLIENTE (G08, TSK-0060): JSON estavel e versionado, usado pela galeria web e, no futuro, pelo app Android.
// Contrato documentado em docs/api-cliente-v1.md (conferido por test/api-cliente-contrato.test.ts).
//
// Autenticacao na Fase 1: SO o cookie proprio da cliente ("galeria_sessao", COOKIE_CLIENTE), conferido no banco a cada chamada por
// exigirSessaoCliente. Nunca aceita a sessao da fotografa. Bearer fica para a fase do app.
// Todo POST: origemConfere (L6) E Content-Type application/json (um formulario de outro site nao envia esse tipo) -> senao 403.
// Canal, aparelho e tipo de aparelho vem da SESSAO (nunca do corpo; campo desconhecido no corpo e recusado). Galeria = a da sessao.
import type { Configuracao } from "../nucleo/config.ts";
import { assinarLink, type Variante } from "../nucleo/links-assinados.ts";
import {
  CANAIS_ACEITOS_FASE1, TIPOS_EVENTO_SO_APP, TIPOS_EVENTO_WEB, VERSAO_API, alterarFavoritoApi, enviarSelecaoApi, lerGaleriaApi, lerSelecaoApi,
  listarFavoritosApi, listarFotosApi, lerEntregaApi, pedirDownloadApi, registrarEventoApi, type TipoEventoWeb,
} from "../nucleo/galeria-cliente-api.ts";
import { LimitePorSessao } from "../nucleo/limite-sessao.ts";
import type { SessaoCliente } from "../nucleo/galeria-cliente.ts";
import { casar } from "./registro-rotas.ts";
import { CABECALHOS_JSON, ehJson, jsonErro } from "./respostas.ts";
import { exigirSessaoCliente } from "./rotas-cliente.ts";
import { COOKIE_CLIENTE } from "./arquivos.ts";
import { origemConfere } from "./seguranca.ts";

export const VALIDADE_LINK_FOTO_SEG = 300;
/**
 * Validade do link de download da ALTA (G12): CURTA (60 s), um link novo a cada clique. Decisao sobre o contorno por /arquivos/<token>:
 * (1) o link vale so para a sessao que o pediu (vinculo) e (2) a rota reconfere no banco, a CADA leitura, a sessao, o link da cliente, a galeria
 * publicada, a liberacao, o prazo e a marcacao da foto (RLS do app_cliente). Revogar o link, o fim do prazo ou desmarcar a foto derrubam o link
 * de alta ja emitido NA HORA; a validade curta limita ainda o que sobra (so o tempo de um clique).
 */
export const VALIDADE_LINK_ALTA_SEG = 60;
const LIMITE_CORPO = 2048;
/** Limites por SESSAO (janela de 10 minutos). Eventos: leitura de telas e fotos; acoes: favoritar/desfavoritar e enviar selecao. */
export const LIMITE_EVENTOS = { maximo: 120, janelaMs: 600_000 } as const;
export const LIMITE_ACOES = { maximo: 100, janelaMs: 600_000 } as const;
const limiteEventos = new LimitePorSessao(LIMITE_EVENTOS.maximo, LIMITE_EVENTOS.janelaMs);
const limiteAcoes = new LimitePorSessao(LIMITE_ACOES.maximo, LIMITE_ACOES.janelaMs);
/**
 * Limites por LINK (todas as sessoes do link somadas, mesma janela): sem eles, abrir sessoes novas multiplicaria os limites por sessao
 * (G08b, TSK-0071). 400 eventos = pouco mais de 3 sessoes no limite individual; 300 acoes. Com o teto de 10 sessoes por link (banco, 0023),
 * o total por link nunca passa destes numeros em 10 minutos.
 */
export const LIMITE_EVENTOS_LINK = { maximo: 400, janelaMs: 600_000 } as const;
export const LIMITE_ACOES_LINK = { maximo: 300, janelaMs: 600_000 } as const;
const limiteEventosLink = new LimitePorSessao(LIMITE_EVENTOS_LINK.maximo, LIMITE_EVENTOS_LINK.janelaMs);
const limiteAcoesLink = new LimitePorSessao(LIMITE_ACOES_LINK.maximo, LIMITE_ACOES_LINK.janelaMs);

/** Downloads da alta: limite proprio (um "Baixar todas" de 40 fotos nao pode esgotar o limite de favoritos), por sessao e por link. */
export const LIMITE_DOWNLOADS = { maximo: 120, janelaMs: 600_000 } as const;
export const LIMITE_DOWNLOADS_LINK = { maximo: 240, janelaMs: 600_000 } as const;
const limiteDownloads = new LimitePorSessao(LIMITE_DOWNLOADS.maximo, LIMITE_DOWNLOADS.janelaMs);
const limiteDownloadsLink = new LimitePorSessao(LIMITE_DOWNLOADS_LINK.maximo, LIMITE_DOWNLOADS_LINK.janelaMs);

const iso = (d: Date | string | null): string | null => (d === null ? null : new Date(d).toISOString());

/** Resposta JSON da API: sempre no-store, noindex, nosniff, versao no cabecalho e o cookie renovado da sessao (quando houver). */
function resp(status: number, corpo: unknown, cookie?: string, extras: Record<string, string> = {}): Response {
  const h = new Headers({ ...CABECALHOS_JSON, "x-robots-tag": "noindex, nofollow", "x-api-versao": String(VERSAO_API), vary: "Cookie", ...extras });
  if (cookie) h.append("set-cookie", cookie);
  return new Response(JSON.stringify(corpo), { status, headers: h });
}
const ok = (corpo: Record<string, unknown>, cookie: string, status = 200): Response => resp(status, { versao: VERSAO_API, ...corpo }, cookie);
const erro = (status: number, codigo: string, mensagem: string, cookie?: string, extras?: Record<string, string>): Response =>
  resp(status, { erro: codigo, mensagem }, cookie, extras);
const indisponivel = (cookie: string) => erro(404, "galeria_indisponivel", "Esta galeria não está disponível no momento.", cookie);
/** A MESMA resposta para foto inexistente, de outra galeria, ainda nao pronta ou com id malformado (F13). */
const fotoNaoEncontrada = (cookie: string) => erro(404, "foto_nao_encontrada", "Foto não encontrada.", cookie);

/** Map (nao objeto): "__proto__", "constructor" e "toString" nao existem aqui e recebem o mesmo 404 de qualquer recurso desconhecido (G08b). */
const METODOS: ReadonlyMap<string, readonly string[]> = new Map([
  ["galeria", ["GET", "HEAD"]], ["fotos", ["GET", "HEAD"]], ["favoritos", ["GET", "HEAD", "POST"]], ["selecao", ["GET", "HEAD", "POST"]], ["eventos", ["POST"]], ["entrega", ["GET", "HEAD", "POST"]],
]);

type Corpo = { ok: true; valor: Record<string, unknown> } | { ok: false; resposta: Response };

/** Le o corpo CONTANDO OS BYTES PELO FLUXO (nao pelo Content-Length) e para ao passar do limite. null = grande demais. */
async function lerTextoLimitado(request: Request, limite: number): Promise<string | null> {
  if (!request.body) return "";
  const leitor = request.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.length;
    if (total > limite) { await leitor.cancel().catch(() => {}); return null; }
    partes.push(value);
  }
  const todo = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) { todo.set(p, pos); pos += p.length; }
  return new TextDecoder().decode(todo);
}

/** Corpo JSON objeto, ate 2 KB, so com as chaves permitidas (qualquer outra, como canal ou aparelho_id, e recusada: nada de identidade vem do corpo). */
async function lerCorpo(request: Request, permitidas: readonly string[], cookie: string): Promise<Corpo> {
  const texto = await lerTextoLimitado(request, LIMITE_CORPO);
  if (texto === null) return { ok: false, resposta: erro(413, "corpo_grande_demais", "Pedido grande demais.", cookie) };
  let v: unknown;
  try { v = JSON.parse(texto === "" ? "{}" : texto); } catch { return { ok: false, resposta: erro(400, "pedido_invalido", "Envie um JSON válido.", cookie) }; }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return { ok: false, resposta: erro(400, "pedido_invalido", "Envie um objeto JSON.", cookie) };
  const extras = Object.keys(v).filter((k) => !permitidas.includes(k));
  if (extras.length > 0) return { ok: false, resposta: erro(422, "campo_nao_permitido", "O pedido tem campo que não é aceito.", cookie) };
  return { ok: true, valor: v as Record<string, unknown> };
}

export async function rotaClienteApi(request: Request, url: URL, config: Configuracao): Promise<Response | null> {
  const m = casar("cliente-api", url.pathname);
  if (!m) return null;
  if (!config.banco || !config.arquivos) return null;
  const banco = config.banco;
  const recurso = m[1] ?? "";
  const metodo = request.method;
  const escrita = metodo !== "GET" && metodo !== "HEAD";

  // L6: antes de qualquer outra coisa, todo metodo que escreve exige origem confiavel E corpo JSON declarado.
  if (escrita) {
    if (metodo !== "POST") return erro(405, "metodo_nao_permitido", "Método não permitido.", undefined, { allow: "GET, HEAD, POST" });
    if (!origemConfere(request, config.porta)) return erro(403, "origem_nao_permitida", "Origem não permitida.");
    if (!ehJson(request)) return erro(403, "tipo_de_conteudo_invalido", "Envie o corpo como application/json.");
  }

  const g = await exigirSessaoCliente(request, config, "json"); // sem sessao da cliente: 401 JSON (a sessao da fotografa nao vale aqui)
  if ("resposta" in g) {
    g.resposta.headers.set("x-api-versao", String(VERSAO_API)); // mesmos cabecalhos das demais respostas da API
    g.resposta.headers.set("x-robots-tag", "noindex, nofollow");
    g.resposta.headers.set("vary", "Cookie");
    return g.resposta;
  }
  const { sessao, cookie } = g;

  const permitidos = METODOS.get(recurso);
  if (!permitidos) return erro(404, "nao_encontrada", "Recurso não encontrado.", cookie);
  if (!permitidos.includes(metodo)) return erro(405, "metodo_nao_permitido", "Método não permitido.", cookie, { allow: permitidos.join(", ") });

  if (recurso === "galeria") {
    const d = await lerGaleriaApi(banco, sessao);
    if (!d) return indisponivel(cookie);
    return ok({
      galeria: {
        titulo: d.titulo, texto_marca: d.texto_marca, intensidade_marca: d.intensidade_marca, total_fotos: d.total_fotos,
        limite_favoritos: d.limite_favoritos, total_favoritos: d.total_favoritos, previas_expira_em: iso(d.previas_expira_em),
        selecao_enviada: d.selecao_enviada, selecao_enviada_em: iso(d.selecao_enviada_em), alta_liberada: d.alta_liberada,
      },
      sessao: { canal: sessao.canal, expira_em: iso(sessao.expiraEm) },
    }, cookie);
  }

  if (recurso === "fotos") {
    const lista = await listarFotosApi(banco, sessao);
    if (!lista) return indisponivel(cookie);
    const cfg = config.arquivos;
    const agora = (cfg.agora ?? (() => new Date()))();
    const assinar = async (objetoId: string, variante: Variante): Promise<string> =>
      `/arquivos/${await assinarLink(cfg.chaves, { estudioId: sessao.estudioId, galeriaId: sessao.galeriaId, objetoId, variante, tipo: "cliente", sessaoId: sessao.resumo, validadeSeg: VALIDADE_LINK_FOTO_SEG }, agora)}`;
    const fotos = [];
    for (const f of lista) {
      if (!f.previa_id || !f.miniatura_id) continue; // sem os dois arquivos prontos, a foto nao aparece
      fotos.push({
        id: f.id, ordem: f.ordem, nome_exibicao: f.nome_exibicao, largura: f.largura, altura: f.altura, favorita: f.favorita,
        miniatura: await assinar(f.miniatura_id, "miniatura"), previa: await assinar(f.previa_id, "previa"),
      });
    }
    return ok({ total: fotos.length, links_validade_seg: VALIDADE_LINK_FOTO_SEG, fotos }, cookie);
  }

  if (recurso === "favoritos") {
    if (!escrita) {
      const d = await listarFavoritosApi(banco, sessao);
      return d ? ok({ favoritos: d.fotos, extras: d.extras, total: d.total, limite: d.limite, selecao_enviada: d.selecao_enviada }, cookie) : indisponivel(cookie);
    }
    const c = await lerCorpo(request, ["foto_id", "favorita"], cookie);
    if (!c.ok) return c.resposta;
    const { foto_id: fotoId, favorita } = c.valor;
    if (typeof fotoId !== "string" || typeof favorita !== "boolean") return erro(400, "pedido_invalido", "Informe foto_id (texto) e favorita (verdadeiro ou falso).", cookie);
    const lim = excedeu(limiteAcoes, limiteAcoesLink, sessao, cookie);
    if (lim) return lim;
    const r = await alterarFavoritoApi(banco, sessao, fotoId, favorita);
    if (r.tipo === "indisponivel") return indisponivel(cookie);
    if (r.tipo === "nao_encontrada") return fotoNaoEncontrada(cookie);
    if (r.tipo === "selecao_enviada") return erro(409, "selecao_ja_enviada", "A seleção já foi enviada; os favoritos não podem mais mudar.", cookie);
    if (r.tipo === "limite") return erro(409, "limite_de_favoritos", `Você já escolheu o máximo de ${r.limite} fotos.`, cookie);
    return ok({ foto_id: fotoId, favorita: r.favorita, total: r.total, limite: r.limite, extras: r.extras }, cookie);
  }

  if (recurso === "selecao") {
    if (!escrita) {
      const d = await lerSelecaoApi(banco, sessao);
      return d ? ok({ selecao: { enviada: d.enviada, enviada_em: iso(d.enviada_em), total: d.total } }, cookie) : indisponivel(cookie);
    }
    const c = await lerCorpo(request, [], cookie);
    if (!c.ok) return c.resposta;
    const lim = excedeu(limiteAcoes, limiteAcoesLink, sessao, cookie);
    if (lim) return lim;
    const r = await enviarSelecaoApi(banco, sessao);
    if (r.tipo === "indisponivel") return indisponivel(cookie);
    if (r.tipo === "ja_enviada") return erro(409, "selecao_ja_enviada", "A seleção já foi enviada.", cookie);
    if (r.tipo === "sem_favoritos") return erro(409, "sem_favoritos", "Escolha pelo menos uma foto antes de enviar a seleção.", cookie);
    return ok({ selecao: { enviada: true, enviada_em: iso(r.enviada_em), total: r.total } }, cookie, 201);
  }

  if (recurso === "entrega") {
    const cfg = config.arquivos;
    if (!escrita) {
      const d = await lerEntregaApi(banco, sessao);
      if (!d) return indisponivel(cookie);
      const agora = (cfg.agora ?? (() => new Date()))();
      const assinarMiniatura = async (objetoId: string): Promise<string> =>
        `/arquivos/${await assinarLink(cfg.chaves, { estudioId: sessao.estudioId, galeriaId: sessao.galeriaId, objetoId, variante: "miniatura", tipo: "cliente", sessaoId: sessao.resumo, validadeSeg: VALIDADE_LINK_FOTO_SEG }, agora)}`;
      const fotos = [];
      for (const f of d.fotos) {
        if (!f.miniatura_id) continue;
        fotos.push({ id: f.id, ordem: f.ordem, nome_exibicao: f.nome_exibicao, largura: f.largura, altura: f.altura, miniatura: await assinarMiniatura(f.miniatura_id) });
      }
      return ok({ entrega: { liberada: d.liberada, expira_em: iso(d.expira_em) }, total: fotos.length, links_validade_seg: VALIDADE_LINK_FOTO_SEG, fotos }, cookie);
    }
    const c = await lerCorpo(request, ["foto_id"], cookie);
    if (!c.ok) return c.resposta;
    if (typeof c.valor.foto_id !== "string") return erro(400, "pedido_invalido", "Informe foto_id (texto).", cookie);
    const lim = excedeu(limiteDownloads, limiteDownloadsLink, sessao, cookie);
    if (lim) return lim;
    const r = await pedirDownloadApi(banco, sessao, c.valor.foto_id);
    if (r.tipo === "indisponivel") return indisponivel(cookie);
    if (r.tipo === "entrega_indisponivel") return erro(403, "entrega_indisponivel", "As fotos finais ainda não foram liberadas ou o prazo para baixar terminou. Fale com o seu estúdio.", cookie);
    if (r.tipo === "nao_encontrada") return fotoNaoEncontrada(cookie);
    const agora = (cfg.agora ?? (() => new Date()))();
    const link = `/arquivos/${await assinarLink(cfg.chaves, { estudioId: sessao.estudioId, galeriaId: sessao.galeriaId, objetoId: r.objetoId, variante: "alta", tipo: "cliente", sessaoId: sessao.resumo, validadeSeg: VALIDADE_LINK_ALTA_SEG, unico: true }, agora)}`;
    return ok({ foto_id: c.valor.foto_id, download: { link, validade_seg: VALIDADE_LINK_ALTA_SEG } }, cookie, 201);
  }

  // eventos (so POST; o 405 dos outros metodos ja saiu acima)
  if (!CANAIS_ACEITOS_FASE1.includes(sessao.canal)) return erro(403, "canal_nao_aceito", "Este canal de acesso não é aceito nesta versão.", cookie);
  const c = await lerCorpo(request, ["tipo", "foto_id"], cookie);
  if (!c.ok) return c.resposta;
  const { tipo, foto_id: fotoId } = c.valor;
  if (typeof tipo !== "string" || (fotoId !== undefined && typeof fotoId !== "string")) return erro(400, "pedido_invalido", "Informe tipo (texto) e, se for o caso, foto_id (texto).", cookie);
  if ((TIPOS_EVENTO_SO_APP as readonly string[]).includes(tipo)) return erro(403, "evento_so_do_app", "Este tipo de evento só é aceito pelo aplicativo.", cookie);
  if (!(TIPOS_EVENTO_WEB as readonly string[]).includes(tipo)) return erro(422, "tipo_invalido", "Tipo de evento inválido.", cookie);
  if ((tipo === "abriu_foto") !== (fotoId !== undefined)) return erro(400, "pedido_invalido", "abriu_foto exige foto_id; viu_galeria não aceita foto_id.", cookie);
  const lim = excedeu(limiteEventos, limiteEventosLink, sessao, cookie);
  if (lim) return lim;
  const r = await registrarEventoApi(banco, sessao, tipo as TipoEventoWeb, fotoId ?? null);
  if (r.tipo === "indisponivel") return indisponivel(cookie);
  if (r.tipo === "nao_encontrada") return fotoNaoEncontrada(cookie);
  return ok({ registrado: true }, cookie, 201);
}

/** Limite da sessao E do link (o mais restritivo vale). O pedido recusado pelo link nao conta na sessao e vice-versa. */
function excedeu(porSessao: LimitePorSessao, porLink: LimitePorSessao, sessao: SessaoCliente, cookie: string): Response | null {
  const l = porLink.tentar(sessao.linkId);
  if (!l.ok) return erro(429, "muitos_pedidos", "Muitos pedidos em pouco tempo neste link. Tente de novo daqui a pouco.", cookie, { "retry-after": String(l.esperarSeg) });
  const r = porSessao.tentar(sessao.resumo);
  return r.ok ? null : erro(429, "muitos_pedidos", "Muitos pedidos em pouco tempo. Tente de novo daqui a pouco.", cookie, { "retry-after": String(r.esperarSeg) });
}
