// Cota de armazenamento por estudio (G04, TSK-0056; plano 09 secao 4.6; plano galeria.md secao 11 item 6). Somente APIs Web.
// - PARAMETROS (cota base, excedente, avisos, limite por arquivo) so mudam pelo COMANDO DE ADMINISTRACAO (definirParametrosCota,
//   acesso privilegiado). O papel app_rls so tem UPDATE nas colunas de uso (usado_bytes, reservado_bytes): grant por coluna da 0015.
// - RESERVA ANTES DO ENVIO: reservarCota soma o tamanho declarado em reservado_bytes com UMA instrucao condicional
//   (so atualiza se usado + reservado + pedido <= base + excedente); envios simultaneos nunca passam do limite.
// - Ao gravar: confirmarUso troca reservado por usado (tamanho REAL contado pelo fluxo). Falha/desistencia: liberarReserva.
import type { AcessoPrivilegiado, Banco, ExecutorSql } from "./banco.ts";
import type { ArmazenamentoObjetos } from "./armazenamento.ts";

export const PADRAO_COTA_BASE_BYTES = 10 * 1024 ** 3;
export const PADRAO_EXCEDENTE_BYTES = 1024 ** 3;
export const PADRAO_LIMITE_ARQUIVO_BYTES = 60 * 1024 ** 2;

export interface Cota {
  base: number;
  excedente: number;
  aviso1: number;
  aviso2: number;
  usado: number;
  reservado: number;
  limiteArquivo: number;
}
interface LinhaCota {
  cota_base_bytes: number | string; excedente_bytes: number | string; aviso_1_pct: number; aviso_2_pct: number;
  usado_bytes: number | string; reservado_bytes: number | string; limite_arquivo_bytes: number | string;
}
const n = (v: number | string) => Number(v);

export async function lerCota(tx: ExecutorSql): Promise<Cota | null> {
  const [l] = await tx.consultar<LinhaCota>("select cota_base_bytes, excedente_bytes, aviso_1_pct, aviso_2_pct, usado_bytes, reservado_bytes, limite_arquivo_bytes from cota_estudio");
  if (!l) return null;
  return { base: n(l.cota_base_bytes), excedente: n(l.excedente_bytes), aviso1: l.aviso_1_pct, aviso2: l.aviso_2_pct, usado: n(l.usado_bytes), reservado: n(l.reservado_bytes), limiteArquivo: n(l.limite_arquivo_bytes) };
}

export type NivelCota = "ok" | "aviso1" | "aviso2" | "cheia";
export interface SituacaoCota { limite: number; ocupado: number; livre: number; porcento: number; nivel: NivelCota; mensagem: string }

export function formatarBytes(b: number): string {
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(1).replace(".", ",")} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1).replace(".", ",")} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} bytes`;
}

/** Ocupacao = usado + reservado sobre base + excedente. Avisos em aviso1 (80%) e aviso2 (95%); "cheia" em 100%. */
export function situacaoCota(c: Cota): SituacaoCota {
  const limite = c.base + c.excedente;
  const ocupado = c.usado + c.reservado;
  const porcento = limite > 0 ? (ocupado / limite) * 100 : 100;
  const livre = Math.max(0, limite - ocupado);
  let nivel: NivelCota = "ok";
  if (ocupado >= limite) nivel = "cheia";
  else if (porcento >= c.aviso2) nivel = "aviso2";
  else if (porcento >= c.aviso1) nivel = "aviso1";
  const arred = Math.min(100, Math.floor(porcento));
  const mensagem = {
    ok: `Espaço usado: ${formatarBytes(ocupado)} de ${formatarBytes(limite)} (${arred}%).`,
    aviso1: `Atenção: o espaço está em ${arred}% (${formatarBytes(ocupado)} de ${formatarBytes(limite)}). Apague galerias antigas ou peça mais espaço antes que acabe.`,
    aviso2: `Quase cheio: o espaço está em ${arred}% (${formatarBytes(ocupado)} de ${formatarBytes(limite)}). Novos envios podem ser recusados em breve.`,
    cheia: "O espaço de armazenamento do estúdio está cheio (100%). Não é possível enviar novas fotos nem criar galerias até liberar espaço. As fotos já enviadas continuam disponíveis.",
  }[nivel];
  return { limite, ocupado, livre, porcento, nivel, mensagem };
}

export type ResultadoReserva = { ok: true } | { ok: false; motivo: "cota_cheia" | "sem_cota" | "arquivo_grande"; mensagem: string };

/** Reserva `bytes` na cota, de forma atomica. Nao cabe: nada e alterado e a recusa explica o motivo. */
export async function reservarCota(tx: ExecutorSql, bytes: number): Promise<ResultadoReserva> {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) return { ok: false, motivo: "arquivo_grande", mensagem: "Tamanho de arquivo inválido." };
  const linhas = await tx.consultar<{ usado_bytes: number | string }>(
    `update cota_estudio set reservado_bytes = reservado_bytes + $1, atualizado_em = now()
      where usado_bytes + reservado_bytes + $1 <= cota_base_bytes + excedente_bytes returning usado_bytes`, [bytes]);
  if (linhas.length === 1) return { ok: true };
  const c = await lerCota(tx);
  if (!c) return { ok: false, motivo: "sem_cota", mensagem: "O estúdio não tem cota de armazenamento configurada. Fale com o administrador." };
  const s = situacaoCota(c);
  return { ok: false, motivo: "cota_cheia", mensagem: s.nivel === "cheia" ? s.mensagem : `Não há espaço suficiente para estas fotos (livre: ${formatarBytes(s.livre)}). As fotos já enviadas continuam disponíveis. Apague galerias antigas ou peça mais espaço.` };
}

/** Desiste de uma reserva (envio falhou ou foi cancelado). */
export async function liberarReserva(tx: ExecutorSql, bytes: number): Promise<void> {
  await tx.executar("update cota_estudio set reservado_bytes = greatest(0, reservado_bytes - $1), atualizado_em = now()", [bytes]);
}

/** Envio concluido: troca a reserva pelo tamanho real (nunca maior que a reserva: o armazenamento corta o excesso). */
export async function confirmarUso(tx: ExecutorSql, reservado: number, real: number): Promise<void> {
  await tx.executar("update cota_estudio set reservado_bytes = greatest(0, reservado_bytes - $1), usado_bytes = usado_bytes + $2, atualizado_em = now()", [reservado, real]);
}

/** Objeto apagado: devolve o espaco usado. */
export async function devolverUso(tx: ExecutorSql, bytes: number): Promise<void> {
  await tx.executar("update cota_estudio set usado_bytes = greatest(0, usado_bytes - $1), atualizado_em = now()", [bytes]);
}

export interface ParametrosCota { baseBytes?: number; excedenteBytes?: number; aviso1Pct?: number; aviso2Pct?: number; limiteArquivoBytes?: number }

/**
 * COMANDO DE ADMINISTRACAO: unico caminho que altera parametros da cota. Exige acesso privilegiado (o mesmo das migracoes e de
 * criarEstudio), que nenhuma rota da aplicacao possui. Valores invalidos lancam erro e nada e gravado.
 */
export async function definirParametrosCota(acesso: AcessoPrivilegiado, estudioId: string, p: ParametrosCota): Promise<void> {
  const inteiro = (v: number | undefined, nome: string, min: number, max: number) => {
    if (v === undefined) return null;
    if (!Number.isSafeInteger(v) || v < min || v > max) throw new RangeError(`${nome} fora do intervalo (${min} a ${max})`);
    return v;
  };
  const base = inteiro(p.baseBytes, "baseBytes", 0, 2 ** 50);
  const exc = inteiro(p.excedenteBytes, "excedenteBytes", 0, 2 ** 50);
  const a1 = inteiro(p.aviso1Pct, "aviso1Pct", 1, 99);
  const a2 = inteiro(p.aviso2Pct, "aviso2Pct", 2, 100);
  const arq = inteiro(p.limiteArquivoBytes, "limiteArquivoBytes", 1048576, 1073741824);
  const linhas = await acesso.transacaoPrivilegiada((tx) => tx.consultar<{ estudio_id: string }>(
    `update cota_estudio set cota_base_bytes = coalesce($2::bigint, cota_base_bytes), excedente_bytes = coalesce($3::bigint, excedente_bytes),
       aviso_1_pct = coalesce($4::int, aviso_1_pct), aviso_2_pct = coalesce($5::int, aviso_2_pct),
       limite_arquivo_bytes = coalesce($6::bigint, limite_arquivo_bytes), atualizado_em = now()
      where estudio_id = $1 returning estudio_id`, [estudioId, base, exc, a1, a2, arq]));
  if (linhas.length !== 1) throw new Error("estudio sem cota");
}

export interface ConferenciaCota {
  bancoBytes: number; pastaBytes: number; usadoCota: number; objetos: number; ausentesNaPasta: number;
  /** |banco - pasta| / max(banco, pasta), em %. 0 se ambos zeros. */
  diferencaPct: number;
}

/** Conferencia: soma dos bytes dos objetos gravados no banco x tamanho real de cada um no armazenamento (e x usado_bytes da cota). */
export async function conferirCota(banco: Banco, estudioId: string, armazenamento: ArmazenamentoObjetos): Promise<ConferenciaCota> {
  const { objetos, usado } = await banco.comEstudio(estudioId, async (tx) => ({
    objetos: await tx.consultar<{ id: string; bytes: number | string }>("select id, bytes from objeto where estado = 'gravado'"),
    usado: (await lerCota(tx))?.usado ?? 0,
  }));
  let bancoBytes = 0; let pastaBytes = 0; let ausentes = 0;
  for (const o of objetos) {
    bancoBytes += n(o.bytes);
    const real = await armazenamento.tamanhoReal(o.id);
    if (real === null) ausentes++; else pastaBytes += real;
  }
  const maior = Math.max(bancoBytes, pastaBytes);
  return { bancoBytes, pastaBytes, usadoCota: usado, objetos: objetos.length, ausentesNaPasta: ausentes, diferencaPct: maior === 0 ? 0 : (Math.abs(bancoBytes - pastaBytes) / maior) * 100 };
}
