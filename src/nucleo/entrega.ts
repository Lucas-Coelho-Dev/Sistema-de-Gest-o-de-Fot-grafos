// Entrega final em alta, lado da FOTOGRAFA (G12, TSK-0064; plano galeria.md secao 5, ameaca F4; DEC-0025 D3). Somente APIs Web.
//
// Regras: liberacao MANUAL com a confirmacao "pagamento conferido" (nao ha regra financeira: o financeiro fica para o Lote 6, DEC-0025 D4);
// so as fotos MARCADAS como entregues podem ser baixadas (padrao = a selecao enviada pela cliente); prazo "Baixe ate dd/mm" e prorrogacao;
// liberar, marcar e prorrogar vao para a auditoria (quem, quando e a confirmacao). Todo acesso por comEstudio com o estudio da SESSAO.
//
// A PROTECAO DA ALTA NAO MORA AQUI: ela e imposta em duas camadas independentes na leitura da cliente: (1) rota /arquivos e API v1, que
// reconferem sessao, link, galeria publicada, liberacao, prazo e marcacao a cada pedido; (2) politica RLS do papel app_cliente (migracao 0020),
// que devolve 0 linhas da alta antes da liberacao, depois do prazo e para foto nao entregue. Este arquivo so decide QUANDO essas condicoes passam a valer.
import type { Banco, ExecutorSql } from "./banco.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { idValido } from "./clientes.ts";

export const PRAZO_ENTREGA_PADRAO_DIAS = 20; // prototipo design/painel/entregas.html e plano 09 (alta guardada por 20 dias)
export const PRAZO_ENTREGA_MAX_DIAS = 90;
export const PRORROGACAO_MAX_DIAS = 60;
/** Opcoes de prorrogacao oferecidas na tela (prototipo: 7 ou 14 dias). A regra aceita de 1 a PRORROGACAO_MAX_DIAS. */
export const PRORROGACOES_TELA = [7, 14] as const;

export interface FotoEntrega { id: string; ordem: number; nome_exibicao: string; largura: number; altura: number; entregue: boolean; na_selecao: boolean; miniatura_id: string | null; alta_bytes: number | null; substituicao_pendente: boolean }
export interface EstadoEntrega {
  estado: string;
  liberada_em: Date | string | null; liberada_por_nome: string | null; expira_em: Date | string | null; pagamento_conferido: boolean; prorrogacoes: number;
  /** Prazo ja passou? (relogio do banco) */
  encerrada: boolean;
  previas_expira_em: Date | string | null;
  fotos: FotoEntrega[]; downloads: number; selecao_enviada: boolean;
}

export async function estadoEntregaTx(tx: ExecutorSql, galeriaId: string): Promise<EstadoEntrega | null> {
  if (!idValido(galeriaId)) return null;
  const [g] = await tx.consultar<Omit<EstadoEntrega, "fotos" | "downloads" | "selecao_enviada">>(
    `select g.estado, g.entrega_liberada_em as liberada_em, u.nome as liberada_por_nome, g.entrega_expira_em as expira_em,
            g.entrega_pagamento_conferido as pagamento_conferido, g.entrega_prorrogacoes as prorrogacoes,
            coalesce(g.entrega_liberada_em is not null and g.entrega_expira_em <= now(), false) as encerrada, g.previas_expira_em
       from galeria g left join usuario u on u.id = g.entrega_liberada_por where g.id = $1`, [galeriaId]);
  if (!g) return null;
  const fotos = await tx.consultar<FotoEntrega>(
    `select f.id, f.ordem, f.nome_exibicao, f.largura, f.altura, f.entregue,
            exists (select 1 from selecao_envio s, jsonb_array_elements(s.lista_congelada) e where s.galeria_id = f.galeria_id and e->>'foto_id' = f.id) as na_selecao,
            (select o.id from objeto o where o.foto_id = f.id and o.variante = 'miniatura' and o.estado = 'gravado') as miniatura_id,
            (select o.bytes from objeto o where o.foto_id = f.id and o.variante = 'alta' and o.estado = 'gravado' and o.substitui_id is null) as alta_bytes,
            exists (select 1 from objeto o where o.foto_id = f.id and o.substitui_id is not null and o.estado = 'reservado') as substituicao_pendente
       from foto f where f.galeria_id = $1 and f.estado = 'pronta' order by f.ordem, f.id`, [galeriaId]);
  const [d] = await tx.consultar<{ n: number | string }>("select count(*)::int as n from acesso_galeria where galeria_id = $1 and tipo = 'baixou_alta'", [galeriaId]);
  const [s] = await tx.consultar<{ ok: boolean }>("select exists (select 1 from selecao_envio where galeria_id = $1) as ok", [galeriaId]);
  return { ...g, fotos: fotos.map((f) => ({ ...f, alta_bytes: f.alta_bytes === null ? null : Number(f.alta_bytes) })), downloads: Number(d?.n ?? 0), selecao_enviada: s?.ok === true };
}

export async function estadoEntrega(banco: Banco, estudioId: string, galeriaId: string): Promise<EstadoEntrega | null> {
  if (!idValido(galeriaId)) return null;
  return banco.comEstudio(estudioId, (tx) => estadoEntregaTx(tx, galeriaId));
}

// ---------------------------------------------------------------------------------------------------------------------
export type ResultadoMarcar = { tipo: "ok"; entregues: number; adicionadas: number; removidas: number } | { tipo: "nao_encontrada" } | { tipo: "encerrada" };

/** Marca (ou desmarca) as fotos entregues. `ids` = lista exata das fotos que devem ficar marcadas (ids de outra galeria/estudio nao casam com nada). */
export async function marcarEntrega(banco: Banco, estudioId: string, usuarioId: string, galeriaId: string, origem: "manual" | "selecao", ids: string[]): Promise<ResultadoMarcar> {
  if (!idValido(galeriaId)) return { tipo: "nao_encontrada" };
  const validos = ids.filter((i) => typeof i === "string" && idValido(i)).slice(0, 2000);
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoMarcar> => {
    const [g] = await tx.consultar<{ estado: string }>("select estado from galeria where id = $1", [galeriaId]);
    if (!g) return { tipo: "nao_encontrada" };
    if (g.estado === "encerrada") return { tipo: "encerrada" };
    if (origem === "selecao") {
      // sem selecao enviada nao ha o que aplicar: nada e desmarcado
      const [{ ok }] = await tx.consultar<{ ok: boolean }>("select exists (select 1 from selecao_envio where galeria_id = $1) as ok", [galeriaId]);
      if (!ok) {
        const [{ n }] = await tx.consultar<{ n: number }>("select count(*)::int as n from foto where galeria_id = $1 and estado = 'pronta' and entregue", [galeriaId]);
        return { tipo: "ok", entregues: n, adicionadas: 0, removidas: 0 };
      }
    }
    const alvo = origem === "selecao"
      ? (await tx.consultar<{ id: string }>("select f.id from foto f where f.galeria_id = $1 and f.estado = 'pronta' and exists (select 1 from selecao_envio s, jsonb_array_elements(s.lista_congelada) e where s.galeria_id = f.galeria_id and e->>'foto_id' = f.id)", [galeriaId])).map((x) => x.id)
      : validos;
    const mudou = await tx.consultar<{ id: string; entregue: boolean }>(
      `update foto set entregue = (id = any($2::text[])) where galeria_id = $1 and estado = 'pronta' and entregue is distinct from (id = any($2::text[])) returning id, entregue`, [galeriaId, alvo]);
    const [{ n }] = await tx.consultar<{ n: number }>("select count(*)::int as n from foto where galeria_id = $1 and estado = 'pronta' and entregue", [galeriaId]);
    const adicionadas = mudou.filter((m) => m.entregue).length;
    const removidas = mudou.length - adicionadas;
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "entrega_marcada", entidade: "galeria", entidadeId: galeriaId, detalhes: { origem, entregues: n, adicionadas, removidas } });
    return { tipo: "ok", entregues: n, adicionadas, removidas };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
export type ResultadoLiberar =
  | { tipo: "ok"; expiraEm: Date | string; fotos: number; porPadrao: boolean }
  | { tipo: "nao_encontrada" } | { tipo: "sem_confirmacao" } | { tipo: "dias_invalidos" } | { tipo: "nao_publicada"; estado: string } | { tipo: "ja_liberada" }
  | { tipo: "sem_fotos" } | { tipo: "alta_ausente"; faltam: number };

export function diasValidos(v: unknown, max: number): number | null {
  const n = typeof v === "string" && /^\d{1,3}$/.test(v.trim()) ? Number(v.trim()) : typeof v === "number" ? v : NaN;
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}

/**
 * Libera a entrega em alta. Exige a confirmacao "pagamento conferido" (sem ela, nada muda), galeria publicada (a cliente so entra por galeria
 * publicada) e pelo menos uma foto marcada. Se NENHUMA foto estiver marcada e a cliente enviou a selecao, a selecao vira a marcacao (padrao).
 * Auditoria: quem, quando e a confirmacao. O fim das previas sempre fica pelo menos 1 dia depois do fim da entrega.
 */
export async function liberarEntrega(banco: Banco, estudioId: string, usuarioId: string, galeriaId: string, o: { pagamentoConferido: boolean; dias: number }): Promise<ResultadoLiberar> {
  if (!idValido(galeriaId)) return { tipo: "nao_encontrada" };
  if (o.pagamentoConferido !== true) return { tipo: "sem_confirmacao" };
  if (!Number.isInteger(o.dias) || o.dias < 1 || o.dias > PRAZO_ENTREGA_MAX_DIAS) return { tipo: "dias_invalidos" };
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoLiberar> => {
    const [g] = await tx.consultar<{ estado: string; liberada: boolean }>("select estado, entrega_liberada_em is not null as liberada from galeria where id = $1", [galeriaId]);
    if (!g) return { tipo: "nao_encontrada" };
    if (g.estado !== "publicada") return { tipo: "nao_publicada", estado: g.estado };
    if (g.liberada) return { tipo: "ja_liberada" };
    let porPadrao = false;
    let [{ n }] = await tx.consultar<{ n: number }>("select count(*)::int as n from foto where galeria_id = $1 and estado = 'pronta' and entregue", [galeriaId]);
    if (n === 0) {
      const r = await tx.consultar<{ id: string }>(
        `update foto f set entregue = true where f.galeria_id = $1 and f.estado = 'pronta'
           and exists (select 1 from selecao_envio s, jsonb_array_elements(s.lista_congelada) e where s.galeria_id = f.galeria_id and e->>'foto_id' = f.id) returning f.id`, [galeriaId]);
      n = r.length;
      porPadrao = n > 0;
    }
    if (n === 0) return { tipo: "sem_fotos" };
    const [{ faltam }] = await tx.consultar<{ faltam: number }>(
      `select count(*)::int as faltam from foto f where f.galeria_id = $1 and f.estado = 'pronta' and f.entregue
          and not exists (select 1 from objeto o where o.foto_id = f.id and o.variante = 'alta' and o.estado = 'gravado')`, [galeriaId]);
    if (faltam > 0) return { tipo: "alta_ausente", faltam };
    const [r] = await tx.consultar<{ entrega_expira_em: Date | string }>(
      `update galeria set entrega_liberada_em = now(), entrega_liberada_por = $2, entrega_pagamento_conferido = true,
              entrega_expira_em = now() + make_interval(days => $3::int),
              previas_expira_em = greatest(previas_expira_em, now() + make_interval(days => $3::int) + interval '1 day'), atualizado_em = now()
        where id = $1 and entrega_liberada_em is null returning entrega_expira_em`, [galeriaId, usuarioId, o.dias]);
    if (!r) return { tipo: "ja_liberada" };
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "entrega_liberada", entidade: "galeria", entidadeId: galeriaId,
      detalhes: { pagamento_conferido: true, dias: o.dias, fotos: n, marcadas_pela_selecao: porPadrao, expira_em: new Date(r.entrega_expira_em).toISOString() } });
    return { tipo: "ok", expiraEm: r.entrega_expira_em, fotos: n, porPadrao };
  });
}

export type ResultadoProrrogar =
  | { tipo: "ok"; de: Date | string; para: Date | string }
  | { tipo: "nao_encontrada" } | { tipo: "dias_invalidos" } | { tipo: "nao_liberada" } | { tipo: "alta_apagada" };

/**
 * Prorroga o prazo de download (ou reabre, se acabou e o arquivo ainda nao foi apagado): novo fim = o maior entre o fim atual e agora, mais os dias.
 * Se a alta ja foi apagada por prazo (G13), nao ha o que reabrir. Registra de quando para quando, quem e quando.
 */
export async function prorrogarEntrega(banco: Banco, estudioId: string, usuarioId: string, galeriaId: string, dias: number): Promise<ResultadoProrrogar> {
  if (!idValido(galeriaId)) return { tipo: "nao_encontrada" };
  if (!Number.isInteger(dias) || dias < 1 || dias > PRORROGACAO_MAX_DIAS) return { tipo: "dias_invalidos" };
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoProrrogar> => {
    const [g] = await tx.consultar<{ estado: string; expira_em: Date | string | null; liberada: boolean }>("select estado, entrega_expira_em as expira_em, entrega_liberada_em is not null as liberada from galeria where id = $1", [galeriaId]);
    if (!g) return { tipo: "nao_encontrada" };
    if (!g.liberada || g.estado === "encerrada") return { tipo: "nao_liberada" };
    const [{ n }] = await tx.consultar<{ n: number }>(
      `select count(*)::int as n from foto f where f.galeria_id = $1 and f.estado = 'pronta' and f.entregue
          and exists (select 1 from objeto o where o.foto_id = f.id and o.variante = 'alta' and o.estado = 'gravado')`, [galeriaId]);
    if (n === 0) return { tipo: "alta_apagada" };
    const [r] = await tx.consultar<{ entrega_expira_em: Date | string }>(
      `update galeria set entrega_expira_em = greatest(entrega_expira_em, now()) + make_interval(days => $2::int),
              previas_expira_em = greatest(previas_expira_em, greatest(entrega_expira_em, now()) + make_interval(days => $2::int) + interval '1 day'),
              entrega_prorrogacoes = entrega_prorrogacoes + 1, atualizado_em = now()
        where id = $1 and entrega_liberada_em is not null returning entrega_expira_em`, [galeriaId, dias]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "entrega_prorrogada", entidade: "galeria", entidadeId: galeriaId,
      detalhes: { dias, de: g.expira_em ? new Date(g.expira_em).toISOString() : null, para: new Date(r.entrega_expira_em).toISOString() } });
    return { tipo: "ok", de: g.expira_em!, para: r.entrega_expira_em };
  });
}
