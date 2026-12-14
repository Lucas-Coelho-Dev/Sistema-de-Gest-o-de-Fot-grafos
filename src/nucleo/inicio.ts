// Inicio do dia (US-E1-09): ensaios de hoje, dos proximos 7 dias e "Aguardando sinal" alem do prazo configuravel.
// Todo acesso por comEstudio com o estudio da SESSAO. O relogio e injetado (parametro "agora"); dias no horario de America/Sao_Paulo.
import type { Banco } from "./banco.ts";
import { listarEnsaiosPeriodo, somarDias, type EnsaioAgenda } from "./agenda.ts";
import { lerConfig } from "./estudio-config.ts";
import { partesSaoPaulo } from "./fuso.ts";
import { avisosDePrazo, type AvisoPrazo } from "./expiracao.ts";

export interface EsperandoSinal extends EnsaioAgenda { desde: Date | string; dias: number }
export interface DadosInicio { hoje: string; ensaiosHoje: EnsaioAgenda[]; proximos: EnsaioAgenda[]; esperandoSinal: EsperandoSinal[]; prazoSinalDias: number; avisosPrazo: AvisoPrazo[] }

const INATIVOS = ["cancelado", "faltou"];
const DIA_MS = 86400000;

export async function dadosInicio(banco: Banco, estudioId: string, agora: Date): Promise<DadosInicio> {
  const hoje = partesSaoPaulo(agora).data;
  const config = await lerConfig(banco, estudioId);
  const ativos = (l: EnsaioAgenda[]) => l.filter((e) => !INATIVOS.includes(e.status));
  const ensaiosHoje = ativos(await listarEnsaiosPeriodo(banco, estudioId, hoje, somarDias(hoje, 1)));
  const proximos = ativos(await listarEnsaiosPeriodo(banco, estudioId, somarDias(hoje, 1), somarDias(hoje, 8)));
  const limite = new Date(agora.getTime() - config.prazo_sinal_dias * DIA_MS).toISOString();
  const linhas = await banco.comEstudio(estudioId, (tx) => tx.consultar<Omit<EsperandoSinal, "dias">>(
    `select * from (
       select e.id, c.nome as cliente_nome, e.tipo, e.inicio, e.fim, e.duracao_min, e.local_tipo, e.endereco, e.status,
              (select max(h.criado_em) from ensaio_status_historico h where h.ensaio_id = e.id and h.status = 'aguardando_sinal') as desde
         from ensaio e join cliente c on c.id = e.cliente_id
        where e.status = 'aguardando_sinal') x
      where x.desde <= $1::timestamptz order by x.desde, x.id limit 50`, [limite]));
  const esperandoSinal = linhas.map((l) => ({ ...l, dias: Math.floor((agora.getTime() - new Date(l.desde).getTime()) / DIA_MS) }));
  const avisosPrazo = await avisosDePrazo(banco, estudioId, agora);
  return { hoje, ensaiosHoje, proximos, esperandoSinal, prazoSinalDias: config.prazo_sinal_dias, avisosPrazo };
}
