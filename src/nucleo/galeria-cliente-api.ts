// Dados da API v1 da cliente (G08, TSK-0060; plano galeria.md secoes 2, 8 e 11 item 7). Somente APIs Web.
//
// TUDO passa por Banco.comGaleria (papel app_cliente, com a galeria da SESSAO fixada nos GUCs): a galeria nunca vem do chamador nem do corpo
// da requisicao. Canal, tipo de aparelho e aparelho_id dos registros de acesso vem da SESSAO (SessaoCliente), nunca do corpo.
// Nada aqui le a alta: a API v1 so lista previa e miniatura (a entrega da alta e outra tarefa, com a regra de liberacao).
// "Nao existe" e "e de outra galeria" sao o MESMO resultado (nao_encontrada): a RLS do app_cliente so enxerga a galeria da sessao (F13).
import type { Banco, ExecutorSql } from "./banco.ts";
import type { SessaoCliente } from "./galeria-cliente.ts";

export const VERSAO_API = 1;
export const FOTO_ID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Tipos que a cliente pode informar em /eventos na Fase 1 (web). print_detectado e gravacao_detectada so existem no app (fase futura). */
export const TIPOS_EVENTO_WEB = ["viu_galeria", "abriu_foto"] as const;
export type TipoEventoWeb = (typeof TIPOS_EVENTO_WEB)[number];
/** Tipos que o banco aceita mas que NENHUMA rota web grava: recusados com resposta propria. */
export const TIPOS_EVENTO_SO_APP = ["print_detectado", "gravacao_detectada"] as const;
/** Canais de sessao aceitos na Fase 1 (o canal vem da SESSAO). app_android/app_ios entram junto com o Bearer, na fase do app. */
export const CANAIS_ACEITOS_FASE1: readonly string[] = ["web"];
/** O tipo de aparelho (celular, tablet, computador, desconhecido) e classificado no servidor ao abrir a sessao e guardado nela (migracao 0023): nunca vem do corpo. */

type TipoAcessoApi = TipoEventoWeb | "favoritou" | "desfavoritou" | "enviou_selecao";

async function registrarNaTransacao(tx: ExecutorSql, s: SessaoCliente, tipo: TipoAcessoApi, fotoId: string | null): Promise<void> {
  await tx.executar(
    "insert into acesso_galeria(estudio_id, galeria_id, tipo, canal, aparelho_id, tipo_aparelho, foto_id) values ($1, $2, $3, $4, $5, $6, $7)",
    [s.estudioId, s.galeriaId, tipo, s.canal, s.aparelhoId, s.tipoAparelho, fotoId]);
}

export interface GaleriaApi {
  titulo: string; texto_marca: string; intensidade_marca: number; total_fotos: number; limite_favoritos: number; total_favoritos: number;
  previas_expira_em: Date | string; selecao_enviada: boolean; selecao_enviada_em: Date | string | null; alta_liberada: boolean;
}

/** Galeria da sessao. null = indisponivel (despublicada ou previas vencidas: a RLS esconde a linha). Sem nenhum dado da cliente. */
export async function lerGaleriaApi(banco: Banco, s: SessaoCliente): Promise<GaleriaApi | null> {
  return banco.comGaleria(s.estudioId, s.galeriaId, async (tx) => {
    const [g] = await tx.consultar<{ titulo: string; texto_marca: string; intensidade_marca: number; limite_finais: number; previas_expira_em: Date | string; alta_liberada: boolean }>(
      `select g.titulo, g.texto_marca, g.intensidade_marca, g.limite_finais, g.previas_expira_em,
              coalesce(g.entrega_liberada_em <= now() and g.entrega_expira_em > now(), false) as alta_liberada
         from galeria g where g.id = $1 and g.previas_expira_em > now()`, [s.galeriaId]);
    if (!g) return null;
    const [n] = await tx.consultar<{ fotos: number | string; favoritos: number | string }>(
      "select (select count(*) from foto where galeria_id = $1)::int as fotos, (select count(*) from favorito where galeria_id = $1)::int as favoritos", [s.galeriaId]);
    const [e] = await tx.consultar<{ enviada_em: Date | string }>("select enviada_em from selecao_envio where galeria_id = $1", [s.galeriaId]);
    return {
      titulo: g.titulo, texto_marca: g.texto_marca, intensidade_marca: g.intensidade_marca, total_fotos: Number(n?.fotos ?? 0),
      limite_favoritos: g.limite_finais, total_favoritos: Number(n?.favoritos ?? 0), previas_expira_em: g.previas_expira_em,
      selecao_enviada: !!e, selecao_enviada_em: e?.enviada_em ?? null, alta_liberada: g.alta_liberada,
    };
  });
}

export interface FotoApi { id: string; ordem: number; nome_exibicao: string; largura: number; altura: number; favorita: boolean; miniatura_id: string | null; previa_id: string | null }

/** Fotos prontas da galeria da sessao, com o id do objeto de previa e de miniatura (a ROTA assina os links). Nunca a alta. null = indisponivel. */
export async function listarFotosApi(banco: Banco, s: SessaoCliente): Promise<FotoApi[] | null> {
  return banco.comGaleria(s.estudioId, s.galeriaId, async (tx) => {
    const [g] = await tx.consultar<{ id: string }>("select id from galeria where id = $1 and previas_expira_em > now()", [s.galeriaId]);
    if (!g) return null;
    return tx.consultar<FotoApi>(
      `select f.id, f.ordem, f.nome_exibicao, f.largura, f.altura,
              exists (select 1 from favorito v where v.galeria_id = f.galeria_id and v.foto_id = f.id) as favorita,
              (select o.id from objeto o where o.foto_id = f.id and o.variante = 'miniatura') as miniatura_id,
              (select o.id from objeto o where o.foto_id = f.id and o.variante = 'previa') as previa_id
         from foto f where f.galeria_id = $1 order by f.ordem, f.id limit 1000`, [s.galeriaId]);
  });
}

export interface FavoritosApi { fotos: string[]; extras: string[]; total: number; limite: number; selecao_enviada: boolean }

interface FavoritoLinha { foto_id: string; nome: string; ordem: number }

/**
 * Favoritos na ORDEM EM QUE FORAM ESCOLHIDOS (desempate: ordem da foto). As primeiras `limite` fazem parte do pacote; as demais sao EXTRAS
 * (so uma marca: nada e cobrado aqui, o financeiro fica para o Lote 6). Escolher uma foto a mais nao derruba nenhuma: ela entra como extra.
 */
async function favoritosEmOrdemDeEscolha(tx: ExecutorSql, galeriaId: string): Promise<FavoritoLinha[]> {
  return tx.consultar<FavoritoLinha>(
    `select v.foto_id, f.nome_exibicao as nome, f.ordem from favorito v join foto f on f.galeria_id = v.galeria_id and f.id = v.foto_id
      where v.galeria_id = $1 order by v.criado_em, f.ordem, f.id`, [galeriaId]);
}
const idsDosExtras = (lista: FavoritoLinha[], limite: number): string[] => lista.slice(Math.max(0, limite)).map((x) => x.foto_id);

/** Trava a linha da galeria (SELECT ... FOR UPDATE, por funcao SECURITY DEFINER da 0023): favoritar e enviar a selecao contam e gravam sem corrida. false = galeria indisponivel. */
async function travarGaleria(tx: ExecutorSql): Promise<boolean> {
  const [t] = await tx.consultar<{ ok: boolean }>("select galeria_travar_cliente() as ok");
  return t?.ok === true;
}

export async function listarFavoritosApi(banco: Banco, s: SessaoCliente): Promise<FavoritosApi | null> {
  return banco.comGaleria(s.estudioId, s.galeriaId, async (tx) => {
    const [g] = await tx.consultar<{ limite_finais: number }>("select limite_finais from galeria where id = $1 and previas_expira_em > now()", [s.galeriaId]);
    if (!g) return null;
    const escolha = await favoritosEmOrdemDeEscolha(tx, s.galeriaId);
    const [e] = await tx.consultar<{ enviada_em: Date | string }>("select enviada_em from selecao_envio where galeria_id = $1", [s.galeriaId]);
    const ordenados = [...escolha].sort((x, y) => x.ordem - y.ordem);
    return { fotos: ordenados.map((x) => x.foto_id), extras: idsDosExtras(escolha, g.limite_finais), total: escolha.length, limite: g.limite_finais, selecao_enviada: !!e };
  });
}

export type ResultadoFavorito =
  | { tipo: "ok"; favorita: boolean; total: number; limite: number; extras: string[] }
  | { tipo: "indisponivel" } | { tipo: "nao_encontrada" } | { tipo: "selecao_enviada" } | { tipo: "limite"; limite: number };

/**
 * Favorita ou desfavorita UMA foto da galeria da sessao. Inexistente, de outra galeria e id malformado: o mesmo "nao_encontrada" (F13).
 * Idempotente: repetir nao duplica nem registra de novo. `limite` = fotos do pacote (limite_finais); acima dele a foto continua escolhida e
 * aparece como EXTRA. Teto de seguranca: nunca mais favoritos que o limite de previas da galeria. Depois do envio da selecao, nada muda.
 * Tudo sob a trava da galeria (0023): dois favoritos ao mesmo tempo nao furam o teto nem a regra de "selecao ja enviada".
 */
export async function alterarFavoritoApi(banco: Banco, s: SessaoCliente, fotoId: string, favoritar: boolean): Promise<ResultadoFavorito> {
  if (typeof fotoId !== "string" || !FOTO_ID_VALIDO.test(fotoId)) return { tipo: "nao_encontrada" };
  return banco.comGaleria(s.estudioId, s.galeriaId, async (tx): Promise<ResultadoFavorito> => {
    if (!(await travarGaleria(tx))) return { tipo: "indisponivel" };
    const [g] = await tx.consultar<{ limite_finais: number; limite_previas: number }>("select limite_finais, limite_previas from galeria where id = $1 and previas_expira_em > now()", [s.galeriaId]);
    if (!g) return { tipo: "indisponivel" };
    const [f] = await tx.consultar<{ id: string }>("select id from foto where id = $1 and galeria_id = $2", [fotoId, s.galeriaId]);
    if (!f) return { tipo: "nao_encontrada" };
    const [e] = await tx.consultar<{ enviada_em: Date | string }>("select enviada_em from selecao_envio where galeria_id = $1", [s.galeriaId]);
    if (e) return { tipo: "selecao_enviada" };
    const [{ n }] = await tx.consultar<{ n: number | string }>("select count(*)::int as n from favorito where galeria_id = $1", [s.galeriaId]);
    const teto = Math.max(g.limite_finais, g.limite_previas);
    if (favoritar) {
      const [ja] = await tx.consultar<{ foto_id: string }>("select foto_id from favorito where galeria_id = $1 and foto_id = $2", [s.galeriaId, fotoId]);
      if (!ja) {
        if (Number(n) >= teto) return { tipo: "limite", limite: teto };
        await tx.executar("insert into favorito(estudio_id, galeria_id, foto_id) values ($1, $2, $3)", [s.estudioId, s.galeriaId, fotoId]);
        await registrarNaTransacao(tx, s, "favoritou", fotoId);
      }
    } else {
      const r = await tx.consultar<{ foto_id: string }>("delete from favorito where galeria_id = $1 and foto_id = $2 returning foto_id", [s.galeriaId, fotoId]);
      if (r.length > 0) await registrarNaTransacao(tx, s, "desfavoritou", fotoId);
    }
    const escolha = await favoritosEmOrdemDeEscolha(tx, s.galeriaId);
    return { tipo: "ok", favorita: favoritar, total: escolha.length, limite: g.limite_finais, extras: idsDosExtras(escolha, g.limite_finais) };
  });
}

export interface SelecaoApi { enviada: boolean; enviada_em: Date | string | null; total: number | null }

export async function lerSelecaoApi(banco: Banco, s: SessaoCliente): Promise<SelecaoApi | null> {
  return banco.comGaleria(s.estudioId, s.galeriaId, async (tx) => {
    const [g] = await tx.consultar<{ id: string }>("select id from galeria where id = $1 and previas_expira_em > now()", [s.galeriaId]);
    if (!g) return null;
    const [e] = await tx.consultar<{ enviada_em: Date | string; total: number }>("select enviada_em, total from selecao_envio where galeria_id = $1", [s.galeriaId]);
    return e ? { enviada: true, enviada_em: e.enviada_em, total: e.total } : { enviada: false, enviada_em: null, total: null };
  });
}

export type ResultadoSelecao =
  | { tipo: "ok"; enviada_em: Date | string; total: number } | { tipo: "indisponivel" } | { tipo: "ja_enviada" } | { tipo: "sem_favoritos" };

/**
 * Envia a selecao: congela a lista de favoritos (uma vez por galeria; imutavel no banco), com a marca de EXTRA em cada foto alem do pacote.
 * Sob a trava da galeria (0023): le e grava sem corrida com um favorito chegando ao mesmo tempo. Sem favoritos: recusa.
 */
export async function enviarSelecaoApi(banco: Banco, s: SessaoCliente): Promise<ResultadoSelecao> {
  return banco.comGaleria(s.estudioId, s.galeriaId, async (tx): Promise<ResultadoSelecao> => {
    if (!(await travarGaleria(tx))) return { tipo: "indisponivel" };
    const [g] = await tx.consultar<{ limite_finais: number }>("select limite_finais from galeria where id = $1 and previas_expira_em > now()", [s.galeriaId]);
    if (!g) return { tipo: "indisponivel" };
    const [ja] = await tx.consultar<{ enviada_em: Date | string }>("select enviada_em from selecao_envio where galeria_id = $1", [s.galeriaId]);
    if (ja) return { tipo: "ja_enviada" };
    const escolha = await favoritosEmOrdemDeEscolha(tx, s.galeriaId);
    if (escolha.length === 0) return { tipo: "sem_favoritos" };
    const extras = new Set(idsDosExtras(escolha, g.limite_finais));
    const lista = [...escolha].sort((x, y) => x.ordem - y.ordem).map((x) => ({ foto_id: x.foto_id, nome: x.nome, ordem: x.ordem, extra: extras.has(x.foto_id) }));
    const [r] = await tx.consultar<{ enviada_em: Date | string }>(
      `insert into selecao_envio(estudio_id, galeria_id, total, lista_congelada) values ($1, $2, $3, $4::jsonb)
       on conflict do nothing returning enviada_em`, [s.estudioId, s.galeriaId, lista.length, JSON.stringify(lista)]);
    if (!r) return { tipo: "ja_enviada" };
    await registrarNaTransacao(tx, s, "enviou_selecao", null);
    return { tipo: "ok", enviada_em: r.enviada_em, total: lista.length };
  });
}

export type ResultadoEvento = { tipo: "ok" } | { tipo: "indisponivel" } | { tipo: "nao_encontrada" };

/** Registra um evento WEB (viu_galeria, abriu_foto). Canal, aparelho e tipo de aparelho vem da SESSAO. Foto inexistente/de outra galeria: nao_encontrada (F13). */
export async function registrarEventoApi(banco: Banco, s: SessaoCliente, tipo: TipoEventoWeb, fotoId: string | null): Promise<ResultadoEvento> {
  if (fotoId !== null && !FOTO_ID_VALIDO.test(fotoId)) return { tipo: "nao_encontrada" };
  return banco.comGaleria(s.estudioId, s.galeriaId, async (tx): Promise<ResultadoEvento> => {
    const [g] = await tx.consultar<{ id: string }>("select id from galeria where id = $1 and previas_expira_em > now()", [s.galeriaId]);
    if (!g) return { tipo: "indisponivel" };
    if (fotoId !== null) {
      const [f] = await tx.consultar<{ id: string }>("select id from foto where id = $1 and galeria_id = $2", [fotoId, s.galeriaId]);
      if (!f) return { tipo: "nao_encontrada" };
    }
    await registrarNaTransacao(tx, s, tipo, fotoId);
    return { tipo: "ok" };
  });
}
