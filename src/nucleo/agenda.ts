// Agenda (US-E1-08): consultas por dia, semana e mes e remarcacao com historico.
// Todo acesso por comEstudio com o estudio da SESSAO. Dias sao "aaaa-mm-dd" no horario de America/Sao_Paulo.
import type { Banco } from "./banco.ts";
import { registrarAuditoria } from "./auditoria.ts";
import { idValido } from "./clientes.ts";
import { calcularAvisos, haAvisos, type Avisos } from "./ensaios.ts";
import { instanteSaoPaulo, partesSaoPaulo } from "./fuso.ts";

export type Visao = "dia" | "semana" | "mes";
export const VISOES: readonly Visao[] = ["dia", "semana", "mes"];

/** Dia civil valido "aaaa-mm-dd" (ano 2020-2100) ou null. */
export function diaValido(s: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(a, mes - 1, d));
  if (t.getUTCFullYear() !== a || t.getUTCMonth() !== mes - 1 || t.getUTCDate() !== d) return null;
  return a >= 2020 && a <= 2100 ? (s as string) : null;
}
const aIso = (t: Date) => t.toISOString().slice(0, 10);
const paraUtc = (dia: string) => new Date(`${dia}T00:00:00Z`);
export const somarDias = (dia: string, n: number) => aIso(new Date(paraUtc(dia).getTime() + n * 86400000));
/** 0 = domingo ... 6 = sabado. */
export const diaDaSemana = (dia: string) => paraUtc(dia).getUTCDay();
/** Segunda-feira da semana do dia (a semana vai de segunda a domingo). */
export const inicioSemana = (dia: string) => somarDias(dia, -((diaDaSemana(dia) + 6) % 7));
export const primeiroDoMes = (dia: string) => `${dia.slice(0, 7)}-01`;
export function somarMeses(dia: string, n: number): string {
  const t = paraUtc(primeiroDoMes(dia));
  return aIso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + n, 1)));
}
export const diasDoMes = (dia: string) => Math.round((paraUtc(somarMeses(dia, 1)).getTime() - paraUtc(primeiroDoMes(dia)).getTime()) / 86400000);
export const diaDoInstante = (i: Date | string) => partesSaoPaulo(new Date(i)).data;
const inicioDoDia = (dia: string): Date => instanteSaoPaulo(dia, "00:00") ?? new Date(paraUtc(dia).getTime() + 3 * 3600000);

/** Intervalo [de, ate) em dias para a visao: dia, segunda a domingo, ou o mes inteiro. */
export function periodoDaVisao(visao: Visao, dia: string): { de: string; ate: string } {
  if (visao === "dia") return { de: dia, ate: somarDias(dia, 1) };
  if (visao === "semana") { const de = inicioSemana(dia); return { de, ate: somarDias(de, 7) }; }
  return { de: primeiroDoMes(dia), ate: somarMeses(dia, 1) };
}

export interface EnsaioAgenda {
  id: string; cliente_nome: string; tipo: string; inicio: Date | string; fim: Date | string; duracao_min: number;
  local_tipo: "estudio" | "externo"; endereco: string | null; status: string;
}

/** Ensaios do estudio que comecam em [de, ate) (dias), em ordem de horario. */
export async function listarEnsaiosPeriodo(banco: Banco, estudioId: string, de: string, ate: string): Promise<EnsaioAgenda[]> {
  const i = inicioDoDia(de).toISOString();
  const f = inicioDoDia(ate).toISOString();
  return banco.comEstudio(estudioId, (tx) => tx.consultar<EnsaioAgenda>(
    `select e.id, c.nome as cliente_nome, e.tipo, e.inicio, e.fim, e.duracao_min, e.local_tipo, e.endereco, e.status
       from ensaio e join cliente c on c.id = e.cliente_id
      where e.inicio >= $1::timestamptz and e.inicio < $2::timestamptz order by e.inicio, e.id`, [i, f]));
}

export interface Remarcacao { de_inicio: Date | string; para_inicio: Date | string; criado_em: Date | string; quem: string }

export async function listarRemarcacoes(banco: Banco, estudioId: string, ensaioId: string): Promise<Remarcacao[]> {
  if (!idValido(ensaioId)) return [];
  return banco.comEstudio(estudioId, (tx) => tx.consultar<Remarcacao>(
    "select r.de_inicio, r.para_inicio, r.criado_em, u.nome as quem from ensaio_remarcacao r join usuario u on u.id = r.registrado_por where r.ensaio_id = $1 order by r.id desc", [ensaioId]));
}

export type ResultadoRemarcacao = { tipo: "ok" } | { tipo: "igual" } | { tipo: "nao_encontrado" } | { tipo: "avisos"; avisos: Avisos };

/**
 * Muda data e hora de inicio mantendo a duracao. Registra "de ... para ..." no historico (so insercao) e na auditoria.
 * Conflito e intervalo curto sao reavaliados como no agendamento (ignorando o proprio ensaio); so grava com confirmouAvisos.
 * Ensaio cancelado/faltou nao ocupa horario: remarcar nao gera aviso (o aviso vem se ele for reativado).
 */
export async function remarcarEnsaio(banco: Banco, estudioId: string, usuarioId: string, id: string, novoInicio: Date, confirmouAvisos: boolean): Promise<ResultadoRemarcacao> {
  if (!idValido(id)) return { tipo: "nao_encontrado" };
  return banco.comEstudio(estudioId, async (tx): Promise<ResultadoRemarcacao> => {
    const [e] = await tx.consultar<{ inicio: Date | string; fim: Date | string; duracao_min: number; local_tipo: "estudio" | "externo"; status: string }>(
      "select inicio, fim, duracao_min, local_tipo, status from ensaio where id = $1", [id]);
    if (!e) return { tipo: "nao_encontrado" };
    const antes = new Date(e.inicio);
    if (antes.getTime() === novoInicio.getTime()) return { tipo: "igual" };
    const novoFim = new Date(novoInicio.getTime() + e.duracao_min * 60000);
    const detalhes: Record<string, unknown> = { de_inicio: antes.toISOString(), para_inicio: novoInicio.toISOString() };
    if (!["cancelado", "faltou"].includes(e.status)) {
      const avisos = await calcularAvisos(tx, novoInicio, novoFim, e.local_tipo, id);
      if (haAvisos(avisos)) {
        if (!confirmouAvisos) return { tipo: "avisos", avisos };
        detalhes.confirmou_conflito = avisos.conflitos.length > 0;
        detalhes.confirmou_intervalo_curto = avisos.intervalos.length > 0;
      }
    }
    await tx.executar("update ensaio set inicio = $2::timestamptz, fim = $3::timestamptz, atualizado_em = now() where id = $1", [id, novoInicio.toISOString(), novoFim.toISOString()]);
    await tx.executar("insert into ensaio_remarcacao(ensaio_id, de_inicio, de_fim, para_inicio, para_fim, registrado_por) values ($1, $2::timestamptz, $3::timestamptz, $4::timestamptz, $5::timestamptz, $6)",
      [id, antes.toISOString(), new Date(e.fim).toISOString(), novoInicio.toISOString(), novoFim.toISOString(), usuarioId]);
    await registrarAuditoria(tx, { estudioId, usuarioId, acao: "ensaio_remarcado", entidade: "ensaio", entidadeId: id, detalhes });
    return { tipo: "ok" };
  });
}
