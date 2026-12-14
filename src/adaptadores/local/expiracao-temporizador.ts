// Temporizador local da expiracao (G13): roda executarExpiracoes de tempos em tempos e REGISTRA o relatorio (uma linha). Fora do nucleo (usa setInterval/console).
// MODO SIMULACAO POR PADRAO: so relata o que apagaria. Modo "real" so com configuracao explicita (variavel EXPIRACAO_MODO igual a real) e, em dados reais,
// so depois de TSK-0036, TSK-0037 e confirmacao do fundador (README).
import type { ArmazenamentoObjetos } from "../../nucleo/armazenamento.ts";
import type { Banco } from "../../nucleo/banco.ts";
import { resumoOrfaos, varrerOrfaos } from "../../nucleo/orfaos.ts";
import { executarExpiracoes, validarOpcoes, type ModoExpiracao, type RelatorioExpiracao } from "../../nucleo/expiracao.ts";

export interface ConfigExpiracao { modo: ModoExpiracao; intervaloMin: number; tamanhoLote: number }
export const CONFIG_EXPIRACAO_PADRAO: ConfigExpiracao = { modo: "simulacao", intervaloMin: 60, tamanhoLote: 50 };

/** Le EXPIRACAO_MODO ("simulacao" por padrao; so o texto exato "real" apaga), EXPIRACAO_INTERVALO_MIN (1 a 1440) e EXPIRACAO_LOTE (1 a 1000). Valor invalido: erro (nunca troca em silencio para "real"). */
export function lerConfigExpiracao(ambiente: Record<string, string | undefined>): ConfigExpiracao {
  const modo = ambiente.EXPIRACAO_MODO === undefined || ambiente.EXPIRACAO_MODO === "" ? "simulacao" : ambiente.EXPIRACAO_MODO;
  if (modo !== "simulacao" && modo !== "real") throw new Error('EXPIRACAO_MODO invalido: use "simulacao" (padrao) ou "real".');
  const inteiro = (v: string | undefined, nome: string, min: number, max: number, padrao: number) => {
    if (v === undefined || v === "") return padrao;
    const n = Number(v);
    if (!/^\d+$/.test(v) || n < min || n > max) throw new Error(`${nome} invalido: use um inteiro de ${min} a ${max}.`);
    return n;
  };
  const cfg = { modo: modo as ModoExpiracao, intervaloMin: inteiro(ambiente.EXPIRACAO_INTERVALO_MIN, "EXPIRACAO_INTERVALO_MIN", 1, 1440, 60), tamanhoLote: inteiro(ambiente.EXPIRACAO_LOTE, "EXPIRACAO_LOTE", 1, 1000, 50) };
  validarOpcoes({ modo: cfg.modo, tamanhoLote: cfg.tamanhoLote });
  return cfg;
}

export function resumoRelatorio(r: RelatorioExpiracao): string {
  const verbo = r.modo === "real" ? "apagou" : "APAGARIA (simulacao, nada foi apagado)";
  return `[expiracao ${r.agora}] modo=${r.modo}: ${verbo} ${r.altaApagada} alta(s) e ${r.previasApagadas} previa(s)/miniatura(s) (${r.bytesLiberados} bytes); `
    + `${r.reservasAbandonadas + r.substituicoesAbandonadas} reserva(s) de envio abandonada(s); ${r.linksCancelados} link(s); ${r.sessoesVencidas} sessao(oes) vencida(s); falhas no armazenamento: ${r.falhasArmazenamento}.`;
}

/** Roda uma vez e registra o resumo. Erro nunca derruba o servidor: e registrado e a proxima rodada tenta de novo. */
export async function rodarExpiracaoUmaVez(banco: Banco, armazenamento: ArmazenamentoObjetos, cfg: ConfigExpiracao, agora: () => Date = () => new Date(), log: (t: string) => void = console.log): Promise<RelatorioExpiracao | null> {
  try {
    const r = await executarExpiracoes(banco, armazenamento, agora(), { modo: cfg.modo, tamanhoLote: cfg.tamanhoLote });
    log(resumoRelatorio(r));
    return r;
  } catch (e) {
    log(`[expiracao] falhou (nada foi perdido; tentara de novo): ${(e as Error).message}`);
    return null;
  }
}

/** Varredura de arquivos orfaos (TSK-0072): no modo do temporizador (simulacao so relata; real apaga o arquivo que sobrou). Erro nunca derruba o servidor. */
export async function rodarVarreduraOrfaosUmaVez(banco: Banco, armazenamento: ArmazenamentoObjetos, cfg: ConfigExpiracao, log: (t: string) => void = console.log): Promise<void> {
  try { log(resumoOrfaos(await varrerOrfaos(banco, armazenamento, { modo: cfg.modo }))); } catch (e) { log(`[orfaos] falhou (tentara de novo): ${(e as Error).message}`); }
}

/** Inicia o temporizador (primeira rodada apos 1 minuto). `unref`: nunca segura o processo aberto. Devolve a funcao que o para. */
export function iniciarTemporizadorExpiracao(banco: Banco, armazenamento: ArmazenamentoObjetos, cfg: ConfigExpiracao, opcoes: { agora?: () => Date; log?: (t: string) => void; primeiraEmMs?: number } = {}): () => void {
  let rodando = false;
  const tick = async () => { if (rodando) return; rodando = true; try { await rodarExpiracaoUmaVez(banco, armazenamento, cfg, opcoes.agora, opcoes.log); await rodarVarreduraOrfaosUmaVez(banco, armazenamento, cfg, opcoes.log); } finally { rodando = false; } };
  const primeira = setTimeout(tick, opcoes.primeiraEmMs ?? 60_000);
  const periodico = setInterval(tick, cfg.intervaloMin * 60_000);
  primeira.unref(); periodico.unref();
  return () => { clearTimeout(primeira); clearInterval(periodico); };
}
