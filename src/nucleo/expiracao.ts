// Expiracao e exclusao por prazo (G13, TSK-0065; plano 09 secao 4.7; plano galeria.md secao 11 item 10). Somente APIs Web.
//
// MODO SIMULACAO POR PADRAO: sem pedir explicitamente modo "real", NADA e apagado nem alterado: a funcao so RELATA o que apagaria.
// Exclusao real so com configuracao explicita (modo "real"). Em dados reais ela exige TSK-0036, TSK-0037 e confirmacao do fundador (README).
//
// Seguranca da exclusao (verificacao adversarial):
// - a varredura GLOBAL so DESCOBRE quais estudios tem trabalho (funcoes SECURITY DEFINER minimas); quem apaga e sempre comEstudio(estudio),
//   ou seja, com a RLS daquele estudio, e cada comando confere estudio_id E galeria_id da linha;
// - o caminho do arquivo sai so do banco (id do objeto, UUID validado); nunca de texto digitado;
// - cada exclusao vai para a auditoria (sem usuario: acao automatica); galeria, fotos (linhas) e historico de acessos ficam;
// - a cota volta (devolverUso / liberarReserva) na mesma transacao; execucao repetida e idempotente.
import type { ArmazenamentoObjetos } from "./armazenamento.ts";
import type { Banco, ExecutorSql } from "./banco.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { devolverUso, liberarReserva } from "./cota.ts";
import { excluirComTentativas } from "./orfaos.ts";
import { abandonarFotoTx, HORAS_ENVIO_ABANDONADO } from "./fotos.ts";

export type ModoExpiracao = "simulacao" | "real";
export const TAMANHO_LOTE_PADRAO = 50;
export const MAX_LOTES_PADRAO = 1000;

export interface OpcoesExpiracao {
  /** Padrao "simulacao". So o texto exato "real" apaga de verdade; qualquer outro valor e erro. */
  modo?: ModoExpiracao;
  /** Objetos por lote (cada lote e uma transacao). Padrao 50, de 1 a 1000. */
  tamanhoLote?: number;
  /** Teto de lotes por estudio numa execucao (o resto fica para a proxima). Padrao 1000. */
  maxLotes?: number;
}

export interface ItemGaleria { estudioId: string; galeriaId: string; alta: number; previas: number; bytes: number }
export interface RelatorioExpiracao {
  modo: ModoExpiracao;
  agora: string;
  estudiosComTrabalho: number;
  /** Arquivos de alta (alta vencida) e de previa/miniatura (previas vencidas) apagados (ou que seriam, em simulacao). */
  altaApagada: number;
  previasApagadas: number;
  bytesLiberados: number;
  lotes: number;
  reservasAbandonadas: number;
  substituicoesAbandonadas: number;
  linksCancelados: number;
  sessoesVencidas: number;
  /** Falhas ao apagar o ARQUIVO no armazenamento depois da linha ja marcada (o espaco ja voltou; depois de 3 tentativas o arquivo fica orfao: relatado aqui e achado/apagado por varrerOrfaos, orfaos.ts). */
  falhasArmazenamento: number;
  galerias: ItemGaleria[];
}

export function validarOpcoes(o: OpcoesExpiracao = {}): { modo: ModoExpiracao; tamanhoLote: number; maxLotes: number } {
  const modo = o.modo ?? "simulacao";
  if (modo !== "simulacao" && modo !== "real") throw new RangeError('modo da expiracao: use "simulacao" ou "real"');
  const lote = o.tamanhoLote ?? TAMANHO_LOTE_PADRAO;
  if (!Number.isInteger(lote) || lote < 1 || lote > 1000) throw new RangeError("tamanhoLote: use um inteiro de 1 a 1000");
  const max = o.maxLotes ?? MAX_LOTES_PADRAO;
  if (!Number.isInteger(max) || max < 1 || max > 100000) throw new RangeError("maxLotes: use um inteiro de 1 a 100000");
  return { modo, tamanhoLote: lote, maxLotes: max };
}

interface Candidato { id: string; galeria_id: string; variante: string; bytes: number | string; motivo: "prazo_entrega" | "prazo_previas" }

/** Objetos gravados vencidos do estudio: alta com entrega_expira_em vencido; previa/miniatura com previas_expira_em vencido. Estudio e galeria conferidos na consulta. */
async function candidatos(tx: ExecutorSql, estudioId: string, agora: string, limite: number): Promise<Candidato[]> {
  return tx.consultar<Candidato>(
    `select o.id, o.galeria_id, o.variante, o.bytes,
            case when o.variante = 'alta' then 'prazo_entrega' else 'prazo_previas' end as motivo
       from objeto o join galeria g on g.estudio_id = o.estudio_id and g.id = o.galeria_id
      where o.estudio_id = $1 and o.estado = 'gravado'
        and ((o.variante = 'alta' and g.entrega_expira_em is not null and g.entrega_expira_em <= $2::timestamptz)
          or (o.variante <> 'alta' and g.previas_expira_em is not null and g.previas_expira_em <= $2::timestamptz))
      order by o.criado_em, o.id limit $3`, [estudioId, agora, limite]);
}

const somar = (r: RelatorioExpiracao, itens: Candidato[]) => {
  for (const c of itens) {
    const b = Number(c.bytes ?? 0);
    r.bytesLiberados += b;
    let g = r.galerias.find((x) => x.galeriaId === c.galeria_id);
    if (!g) { g = { estudioId: "", galeriaId: c.galeria_id, alta: 0, previas: 0, bytes: 0 }; r.galerias.push(g); }
    g.bytes += b;
    if (c.variante === "alta") { r.altaApagada++; g.alta++; } else { r.previasApagadas++; g.previas++; }
  }
};

/**
 * Executa as expiracoes de `agora` (relogio injetavel). Em simulacao so relata. Em modo real, por estudio e em lotes: apaga os arquivos vencidos
 * (alta e previas), devolve a cota, cancela os links e derruba as sessoes das galerias com previas vencidas, remove reservas de envio abandonadas
 * (mais de 2 h) e varre as sessoes da cliente vencidas. Galeria e historico de acessos sao mantidos.
 */
export async function executarExpiracoes(banco: Banco, armazenamento: ArmazenamentoObjetos, agora: Date, opcoes: OpcoesExpiracao = {}): Promise<RelatorioExpiracao> {
  const { modo, tamanhoLote, maxLotes } = validarOpcoes(opcoes);
  if (!(agora instanceof Date) || Number.isNaN(agora.getTime())) throw new TypeError("agora: informe uma data valida");
  const iso = agora.toISOString();
  const real = modo === "real";
  const rel: RelatorioExpiracao = {
    modo, agora: iso, estudiosComTrabalho: 0, altaApagada: 0, previasApagadas: 0, bytesLiberados: 0, lotes: 0, reservasAbandonadas: 0, substituicoesAbandonadas: 0,
    linksCancelados: 0, sessoesVencidas: 0, falhasArmazenamento: 0, galerias: [],
  };
  const estudios = await banco.semEstudio((tx) => tx.consultar<{ estudio_id: string }>("select estudio_id from expiracao_estudios_pendentes($1::timestamptz, $2::int)", [iso, HORAS_ENVIO_ABANDONADO]));
  rel.estudiosComTrabalho = estudios.length;
  const apagarArquivos = async (ids: string[]) => { for (const id of ids) { if (!(await excluirComTentativas(armazenamento, id))) rel.falhasArmazenamento++; } };

  for (const { estudio_id: estudioId } of estudios) {
    // ---- 1) arquivos vencidos (alta e previas) ----
    if (!real) {
      const todos = await banco.comEstudio(estudioId, (tx) => candidatos(tx, estudioId, iso, 100000));
      const antes = rel.galerias.length;
      somar(rel, todos);
      for (const g of rel.galerias.slice(antes)) g.estudioId = estudioId;
      rel.lotes += Math.ceil(todos.length / tamanhoLote);
    } else {
      for (let n = 0; n < maxLotes; n++) {
        const apagar: string[] = [];
        const feitos = await banco.comEstudio(estudioId, async (tx) => {
          const lote = await candidatos(tx, estudioId, iso, tamanhoLote);
          const efetivos: Candidato[] = [];
          for (const c of lote) {
            // estudio_id E galeria_id da LINHA conferidos no proprio comando; so apaga o que ainda esta 'gravado' (idempotente)
            const [u] = await tx.consultar<{ bytes: number | string }>(
              "update objeto set estado = 'excluido' where id = $1 and estudio_id = $2 and galeria_id = $3 and estado = 'gravado' returning bytes", [c.id, estudioId, c.galeria_id]);
            if (!u) continue;
            await devolverUso(tx, Number(u.bytes ?? 0));
            await registrarAuditoria(tx, { estudioId, usuarioId: null, acao: "expiracao_objeto_excluido", entidade: "galeria", entidadeId: c.galeria_id,
              detalhes: { objeto: c.id, variante: c.variante, bytes: Number(u.bytes ?? 0), motivo: c.motivo } });
            efetivos.push({ ...c, bytes: Number(u.bytes ?? 0) });
            apagar.push(c.id);
          }
          // fotos sem nenhum arquivo restante ficam 'excluida' (a linha e o historico continuam)
          for (const gid of new Set(efetivos.map((e) => e.galeria_id))) {
            await tx.executar(
              `update foto set estado = 'excluida', entregue = false where estudio_id = $1 and galeria_id = $2 and estado = 'pronta'
                 and not exists (select 1 from objeto o where o.foto_id = foto.id and o.estado <> 'excluido')`, [estudioId, gid]);
          }
          return { lote: lote.length, efetivos };
        });
        await apagarArquivos(apagar);
        const antes = rel.galerias.length;
        somar(rel, feitos.efetivos);
        for (const g of rel.galerias.slice(antes)) g.estudioId = estudioId;
        if (feitos.efetivos.length > 0) rel.lotes++;
        if (feitos.lote < tamanhoLote) break;
      }
    }

    // ---- 2) links e sessoes das galerias com previas vencidas: vencem junto ----
    const ativos = await banco.comEstudio(estudioId, async (tx) => {
      if (!real) {
        const [r] = await tx.consultar<{ n: number }>(
          `select count(*)::int as n from galeria_link l join galeria g on g.estudio_id = l.estudio_id and g.id = l.galeria_id
            where l.estudio_id = $1 and l.revogado_em is null and g.previas_expira_em is not null and g.previas_expira_em <= $2::timestamptz`, [estudioId, iso]);
        return r.n;
      }
      const rev = await tx.consultar<{ id: string; galeria_id: string }>(
        `update galeria_link l set revogado_em = $2::timestamptz from galeria g
          where l.estudio_id = $1 and g.estudio_id = l.estudio_id and g.id = l.galeria_id and l.revogado_em is null
            and g.previas_expira_em is not null and g.previas_expira_em <= $2::timestamptz returning l.id, l.galeria_id`, [estudioId, iso]);
      for (const gid of new Set(rev.map((x) => x.galeria_id))) {
        await tx.executar("delete from sessao_cliente where estudio_id = $1 and galeria_id = $2", [estudioId, gid]);
        await registrarAuditoria(tx, { estudioId, usuarioId: null, acao: "expiracao_link_cancelado", entidade: "galeria", entidadeId: gid, detalhes: { motivo: "prazo_previas", links: rev.filter((x) => x.galeria_id === gid).length } });
      }
      return rev.length;
    });
    rel.linksCancelados += ativos;

    // ---- 3) reservas de envio abandonadas (mais de 2 h): devolve a reserva da cota ----
    const ab = await banco.comEstudio(estudioId, async (tx) => {
      const fotos = await tx.consultar<{ id: string; galeria_id: string }>(
        "select id, galeria_id from foto where estudio_id = $1 and estado = 'enviando' and criado_em < $2::timestamptz - make_interval(hours => $3::int) order by criado_em limit $4", [estudioId, iso, HORAS_ENVIO_ABANDONADO, 100000]);
      const subst = await tx.consultar<{ id: string; galeria_id: string; bytes_reservados: number | string }>(
        "select id, galeria_id, bytes_reservados from objeto where estudio_id = $1 and substitui_id is not null and estado = 'reservado' and criado_em < $2::timestamptz - make_interval(hours => $3::int)", [estudioId, iso, HORAS_ENVIO_ABANDONADO]);
      if (!real) return { fotos: fotos.length, subst: subst.length, apagar: [] as string[] };
      const apagar: string[] = [];
      for (const f of fotos) {
        apagar.push(...(await abandonarFotoTx(tx, f.id)));
        await registrarAuditoria(tx, { estudioId, usuarioId: null, acao: "expiracao_envio_abandonado", entidade: "galeria", entidadeId: f.galeria_id, detalhes: { foto: f.id } });
      }
      for (const o of subst) {
        const [u] = await tx.consultar<{ id: string }>("update objeto set estado = 'excluido' where id = $1 and estudio_id = $2 and galeria_id = $3 and estado = 'reservado' returning id", [o.id, estudioId, o.galeria_id]);
        if (!u) continue;
        await liberarReserva(tx, Number(o.bytes_reservados));
        apagar.push(o.id);
        await registrarAuditoria(tx, { estudioId, usuarioId: null, acao: "expiracao_envio_abandonado", entidade: "galeria", entidadeId: o.galeria_id, detalhes: { substituicao_de_foto: true } });
      }
      return { fotos: fotos.length, subst: subst.length, apagar };
    });
    rel.reservasAbandonadas += ab.fotos;
    rel.substituicoesAbandonadas += ab.subst;
    await apagarArquivos(ab.apagar);
  }

  // ---- 4) sessoes da cliente vencidas (varredura global, so apaga o que ja venceu) ----
  for (let n = 0; n < maxLotes; n++) {
    const apagadas = await banco.semEstudio(async (tx) => (await tx.consultar<{ n: number }>(
      "select sessao_cliente_varrer_vencidas($1::timestamptz, $2::int, $3::boolean) as n", [iso, real ? tamanhoLote : 100000, !real]))[0].n);
    rel.sessoesVencidas += apagadas;
    if (!real || apagadas < tamanhoLote) break;
  }
  return rel;
}

// ---------------------------------------------------------------------------------------------------------------------
// Avisos de 7 e 2 dias no Inicio da fotografa
// ---------------------------------------------------------------------------------------------------------------------
export interface AvisoPrazo { galeriaId: string; titulo: string; clienteNome: string; tipo: "alta" | "previas"; expiraEm: Date | string; dias: number; urgente: boolean }
export const DIAS_AVISO = 7;
export const DIAS_AVISO_URGENTE = 2;

/** Arquivos que vao sair do ar em ate 7 dias (urgente: ate 2 dias). So galerias com arquivo ainda guardado. Estudio da SESSAO. */
export async function avisosDePrazo(banco: Banco, estudioId: string, agora: Date): Promise<AvisoPrazo[]> {
  const iso = agora.toISOString();
  const linhas = await banco.comEstudio(estudioId, (tx) => tx.consultar<{ id: string; titulo: string; cliente_nome: string; tipo: "alta" | "previas"; expira_em: Date | string; dias: number | string }>(
    `select * from (
       select g.id, g.titulo, c.nome as cliente_nome, 'alta' as tipo, g.entrega_expira_em as expira_em,
              ceil(extract(epoch from (g.entrega_expira_em - $1::timestamptz)) / 86400.0)::int as dias
         from galeria g join cliente c on c.id = g.cliente_id
        where g.estado <> 'encerrada' and g.entrega_expira_em is not null and g.entrega_expira_em > $1::timestamptz and g.entrega_expira_em <= $1::timestamptz + make_interval(days => $2::int)
          and exists (select 1 from objeto o where o.galeria_id = g.id and o.variante = 'alta' and o.estado = 'gravado')
       union all
       select g.id, g.titulo, c.nome, 'previas', g.previas_expira_em,
              ceil(extract(epoch from (g.previas_expira_em - $1::timestamptz)) / 86400.0)::int
         from galeria g join cliente c on c.id = g.cliente_id
        where g.estado <> 'encerrada' and g.previas_expira_em is not null and g.previas_expira_em > $1::timestamptz and g.previas_expira_em <= $1::timestamptz + make_interval(days => $2::int)
          and exists (select 1 from objeto o where o.galeria_id = g.id and o.variante <> 'alta' and o.estado = 'gravado')
     ) x order by x.expira_em, x.id limit 50`, [iso, DIAS_AVISO]));
  return linhas.map((l) => ({ galeriaId: l.id, titulo: l.titulo, clienteNome: l.cliente_nome, tipo: l.tipo, expiraEm: l.expira_em, dias: Number(l.dias), urgente: Number(l.dias) <= DIAS_AVISO_URGENTE }));
}
