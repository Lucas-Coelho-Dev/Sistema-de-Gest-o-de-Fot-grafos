// Registro de acoes importantes (US-E1-11). Somente insercao. Somente APIs Web.
import type { Banco, ExecutorSql } from "./banco.ts";

/** Grava dentro da transacao do estudio. O estudio e o da SESSAO (nunca de formulario); detalhes sem dados pessoais. */
export async function registrarAuditoria(
  tx: ExecutorSql,
  o: { estudioId: string; usuarioId: string | null; acao: string; entidade: string; entidadeId: string; detalhes?: Record<string, unknown> },
): Promise<void> {
  await tx.executar(
    "insert into auditoria(estudio_id, usuario_id, acao, entidade, entidade_id, detalhes) values ($1, $2, $3, $4, $5, $6::jsonb)",
    [o.estudioId, o.usuarioId, o.acao, o.entidade, o.entidadeId, JSON.stringify(o.detalhes ?? {})],
  );
}

export const POR_PAGINA_AUDITORIA = 50;
export interface EventoAuditoria {
  id: string; acao: string; entidade: string | null; entidade_id: string | null; detalhes: Record<string, unknown> | null;
  criado_em: Date | string; usuario_nome: string | null;
}

/** Eventos do estudio da SESSAO, do mais recente para o mais antigo (somente leitura). Devolve uma pagina e se ha mais. */
export async function listarAuditoria(banco: Banco, estudioId: string, pagina: number): Promise<{ eventos: EventoAuditoria[]; temMais: boolean }> {
  const p = Number.isInteger(pagina) && pagina >= 1 && pagina <= 10000 ? pagina : 1;
  const linhas = await banco.comEstudio(estudioId, (tx) => tx.consultar<EventoAuditoria>(
    `select a.id::text as id, a.acao, a.entidade, a.entidade_id, a.detalhes, a.criado_em, u.nome as usuario_nome
       from auditoria a left join usuario u on u.id = a.usuario_id
      order by a.criado_em desc, a.id desc limit $1 offset $2`, [POR_PAGINA_AUDITORIA + 1, (p - 1) * POR_PAGINA_AUDITORIA]));
  return { eventos: linhas.slice(0, POR_PAGINA_AUDITORIA), temMais: linhas.length > POR_PAGINA_AUDITORIA };
}
