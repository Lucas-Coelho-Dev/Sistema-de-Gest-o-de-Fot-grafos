// Dados de saude da cliente (US-E1-05 item 1). SENSIVEIS: este e o UNICO modulo que le ou grava cliente_saude,
// e so a ficha da cliente os exibe. A auditoria registra apenas os NOMES dos campos alterados, nunca os valores.
import type { Banco } from "./banco.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { idValido } from "./clientes.ts";
import { textoLongo } from "./validacao.ts";

export interface DadosSaude { semanas_gestacao: number | null; data_prevista_parto: string | null; observacoes_saude: string | null }
export type EntradaSaude = Record<string, string | undefined>;
export type ValidacaoSaude = { ok: true; valor: DadosSaude } | { ok: false; erros: Record<string, string> };
export const CAMPOS_SAUDE = ["semanas", "parto", "obs_saude"] as const;

const MSG_DATA = "Data prevista do parto: digite uma data válida no formato dd/mm/aaaa.";
const SEM_SAUDE = (): DadosSaude => ({ semanas_gestacao: null, data_prevista_parto: null, observacoes_saude: null });

/** Semanas (1 a 45), data prevista do parto (entre 1 ano atras e 1 ano a frente) e observacoes. Tudo opcional. */
export function validarSaude(e: EntradaSaude, hoje: Date = new Date()): ValidacaoSaude {
  const erros: Record<string, string> = {};
  let semanas: number | null = null;
  const s = (e.semanas ?? "").trim();
  if (s !== "") {
    if (!/^\d{1,2}$/.test(s) || Number(s) < 1 || Number(s) > 45) erros.semanas = "Semanas de gestação: digite um número inteiro de 1 a 45.";
    else semanas = Number(s);
  }
  let parto: string | null = null;
  const p = (e.parto ?? "").trim();
  if (p !== "") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p) ?? (() => { const b = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(p); return b ? [b[0], b[3], b[2], b[1]] : null; })();
    if (!m) erros.parto = MSG_DATA;
    else {
      const [a, me, di] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const d = new Date(Date.UTC(a, me - 1, di));
      const base = Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate());
      if (d.getUTCFullYear() !== a || d.getUTCMonth() !== me - 1 || d.getUTCDate() !== di) erros.parto = MSG_DATA;
      else if (d.getTime() < base - 366 * 86400000 || d.getTime() > base + 366 * 86400000) erros.parto = "Data prevista do parto: use uma data entre 1 ano atrás e 1 ano à frente.";
      else parto = `${m[1]}-${m[2]}-${m[3]}`;
    }
  }
  const o = textoLongo(e.obs_saude, "Observações de saúde", 1000);
  if (!o.ok) erros.obs_saude = o.erro;
  if (Object.keys(erros).length > 0 || !o.ok) return { ok: false, erros };
  return { ok: true, valor: { semanas_gestacao: semanas, data_prevista_parto: parto, observacoes_saude: o.valor === "" ? null : o.valor } };
}

export async function obterSaude(banco: Banco, estudioId: string, clienteId: string): Promise<DadosSaude> {
  if (!idValido(clienteId)) return SEM_SAUDE();
  return banco.comEstudio(estudioId, async (tx) => {
    const [r] = await tx.consultar<DadosSaude>(
      "select semanas_gestacao, to_char(data_prevista_parto, 'YYYY-MM-DD') as data_prevista_parto, observacoes_saude from cliente_saude where cliente_id = $1", [clienteId]);
    return r ?? SEM_SAUDE();
  });
}

/** Devolve false se a cliente nao existe neste estudio. Audita so os nomes dos campos alterados. */
export async function salvarSaude(banco: Banco, estudioId: string, usuarioId: string, clienteId: string, d: DadosSaude): Promise<boolean> {
  if (!idValido(clienteId)) return false;
  const atual = await obterSaude(banco, estudioId, clienteId);
  const alterados = (["semanas_gestacao", "data_prevista_parto", "observacoes_saude"] as const).filter((k) => atual[k] !== d[k]);
  return banco.comEstudio(estudioId, async (tx) => {
    const c = await tx.consultar("select id from cliente where id = $1", [clienteId]);
    if (c.length === 0) return false;
    if (alterados.length === 0) return true;
    await tx.executar(
      "insert into cliente_saude(cliente_id, semanas_gestacao, data_prevista_parto, observacoes_saude) values ($1, $2, $3::date, $4) on conflict (estudio_id, cliente_id) do update set semanas_gestacao = excluded.semanas_gestacao, data_prevista_parto = excluded.data_prevista_parto, observacoes_saude = excluded.observacoes_saude, atualizado_em = now()",
      [clienteId, d.semanas_gestacao, d.data_prevista_parto, d.observacoes_saude]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "saude_cliente_alterada", entidade: "cliente", entidadeId: clienteId, detalhes: { campos: alterados } });
    return true;
  });
}
